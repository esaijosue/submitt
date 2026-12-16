import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { corsHeadersFor, readJsonBody, sendJson } from '../http/response.js';
import { getAuthUser } from '../auth/jwt.js';
import { extractTextFromPdfBase64 } from '../pdf-parser.js';
import { buildCleanAtsCvPdfBuffer, evaluateCvAts } from '../cv-ats.js';
import { mergeProfileWithPortalGateway, parseCvWithGateway } from '../llm-gateway.js';
import { getClientIp } from '../http/rate-limit.js';
import { buildCvFingerprint, buildDefaultPreferences, normalizePhoneTail } from '../db/defaults.js';
import { canonicalizeEmail, isDisposableEmail } from '../auth/email-guard.js';
import { isEmailConfigured, sendEmail } from '../email/mailer.js';
import { resolveEmailPublicOrigin } from '../marketing/origin.js';
import { buildUnsubscribeUrls } from '../marketing/engine.js';
import { renderCustomBroadcastEmail } from '../marketing/templates.js';
import { hasUserCvPdf, readUserCvPdf, saveUserCvPdf } from '../storage/cv-storage.js';

function sanitizeStringArray(raw, { lowercase = false, maxItems = 60 } = {}) {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .map((s) => (lowercase ? s.toLowerCase() : s))
    .slice(0, maxItems);
}

function sanitizeOptionalNumber(raw, { min = 0, max = 1_000_000 } = {}) {
  if (raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  return Math.max(min, Math.min(max, num));
}

function sanitizeProfilePatch(existing, patch, { replaceAll = false } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return existing;
  const next = { ...existing };
  const textFields = [
    ['fullName', 140],
    ['headline', 160],
    ['email', 140],
    ['phone', 40],
    ['location', 120],
    ['district', 120],
    ['driverLicense', 40],
    ['education', 420],
    ['recentExperience', 650]
  ];
  for (const [field, maxLen] of textFields) {
    if (!(field in patch)) continue;
    const cleaned = String(patch[field] || '').trim().slice(0, maxLen);
    if (cleaned || replaceAll) {
      next[field] = cleaned;
    }
  }
  if ('yearsExperience' in patch) {
    if (patch.yearsExperience === null || patch.yearsExperience === '') {
      if (replaceAll) next.yearsExperience = null;
    } else if (patch.yearsExperience !== undefined) {
      const val = sanitizeOptionalNumber(patch.yearsExperience, { min: 0, max: 70 });
      if (val !== null) next.yearsExperience = val;
    }
  }
  for (const [key, limit] of [['skills', 35], ['certifications', 20], ['keyFacts', 10], ['languages', 8]]) {
    const list = sanitizeStringArray(patch[key], { maxItems: limit });
    if (list === undefined) continue;
    if (replaceAll) {
      next[key] = [...new Set(list)].slice(0, limit);
    } else if (list.length) {
      next[key] = [...new Set([...(existing[key] || []), ...list])].slice(0, limit);
    }
  }
  return next;
}

function sanitizePrefsPatch(existing, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return existing;
  const next = { ...existing };
  if ('expectedSalaryPen' in patch) {
    next.expectedSalaryPen = sanitizeOptionalNumber(patch.expectedSalaryPen, { min: 0, max: 500_000 });
  }
  if ('requirePublishedSalary' in patch) {
    next.requirePublishedSalary = Boolean(patch.requirePublishedSalary);
  }
  if ('district' in patch) next.district = String(patch.district || '').trim().slice(0, 120);
  if ('availability' in patch) next.availability = String(patch.availability || MESSAGES.profile.defaultAvailability).trim().slice(0, 80);
  if ('driverLicense' in patch) {
    next.driverLicense = patch.driverLicense ? String(patch.driverLicense).trim().slice(0, 40) : null;
  }
  if ('minMatchScore' in patch) {
    const score = sanitizeOptionalNumber(patch.minMatchScore, { min: 0, max: 100 });
    next.minMatchScore = score ?? existing.minMatchScore ?? 55;
  }
  const excluded = sanitizeStringArray(patch.excludedKeywords, { lowercase: true, maxItems: 40 });
  if (excluded !== undefined) next.excludedKeywords = excluded;
  const required = sanitizeStringArray(patch.requiredKeywords, { lowercase: true, maxItems: 40 });
  if (required !== undefined) next.requiredKeywords = required;
  const learnedFacts = sanitizeStringArray(patch.learnedFacts, { maxItems: 15 });
  if (learnedFacts !== undefined) next.learnedFacts = learnedFacts;
  return next;
}

export async function handleProfileRoutes({ req, res, pathname, repo, config, realtime, cvLimiter, authLimiter }) {
  if (req.method === 'POST' && pathname === '/api/profile/cv') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    if (user.creditsBalance <= 0 && user.role !== 'admin') {
      throw httpError.paymentRequired(MESSAGES.profile.cvRequiresCredits);
    }

    cvLimiter.consume(`cv:${user.id}`);

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    if (!body.pdfBase64) {
      throw httpError.badRequest(MESSAGES.profile.pdfOnlyMissing);
    }

    const fileName = String(body.fileName || MESSAGES.profile.defaultFileName).slice(0, 200);
    if (!/\.pdf$/i.test(fileName)) {
      throw httpError.badRequest(MESSAGES.profile.pdfOnlyExtension);
    }

    let pdfOut;
    try {
      pdfOut = await extractTextFromPdfBase64(body.pdfBase64, {
        maxBytes: config.maxPdfBytes,
        pdftotextPath: config.pdftotextPath
      });
    } catch (err) {
      throw httpError.badRequest(err.message);
    }

    const rawText = pdfOut.text;
    const extractionMethod = pdfOut.method;
    const pdfBase64ForFallback = pdfOut.needsMultimodal ? pdfOut.cleanBase64 : null;

    if (!rawText && !pdfBase64ForFallback) {
      throw httpError.badRequest(MESSAGES.profile.pdfUnreadable);
    }

    const prev = await repo.getProfile(user.id);
    const cvFingerprint = buildCvFingerprint(rawText);
    const canAuditTrial = user.planId === 'free' && user.creditsBalance > 0 && user.role !== 'admin' && !prev?.structured;
    if (canAuditTrial && cvFingerprint) {
      const isDupCv = await repo.hasDuplicateTrialProfile({ excludeUserId: user.id, cvFingerprint, phoneTail: '' });
      if (isDupCv) {
        await repo.adjustUserCredits(user.id, -user.creditsBalance, { planId: 'free' });
        throw httpError.paymentRequired(MESSAGES.profile.duplicateFreeTrialBlocked);
      }
    }

    const settings = await repo.getSettings();
    if (pdfBase64ForFallback && settings.llm.provider === 'local_heuristic') {
      throw httpError.unprocessable(MESSAGES.profile.scannedPdfHeuristicDisabled);
    }

    const { profile, usage } = await parseCvWithGateway({
      rawText,
      pdfBase64: pdfBase64ForFallback,
      llmConfig: settings.llm,
      runtimeConfig: config
    });

    if (!profile.phone && prev?.structured?.phone) {
      profile.phone = prev.structured.phone;
    }
    if (!profile.email) {
      profile.email = prev?.structured?.email || user.email || '';
    }
    const preferences = { ...(prev?.preferences || buildDefaultPreferences(config)) };
    if (!preferences.district && (profile.district || profile.location)) {
      preferences.district = profile.district || profile.location;
    }
    if (!preferences.driverLicense && profile.driverLicense) {
      preferences.driverLicense = profile.driverLicense;
    }

    let storedOnDisk = false;
    if (pdfOut.cleanBase64) {
      storedOnDisk = await saveUserCvPdf(config.dataDir, user.id, pdfOut.cleanBase64);
    }

    const saved = await repo.upsertProfile(user.id, {
      fileName,
      extractionMethod,
      rawText: rawText.slice(0, 12000),
      pdfBase64: storedOnDisk ? '' : (pdfOut.cleanBase64 || prev?.pdfBase64 || ''),
      cvFingerprint,
      structured: profile,
      preferences
    });

    const phoneTail = normalizePhoneTail(profile.phone);
    if (canAuditTrial && phoneTail) {
      const isDupPhone = await repo.hasDuplicateTrialProfile({ excludeUserId: user.id, cvFingerprint: '', phoneTail });
      if (isDupPhone) {
        await repo.adjustUserCredits(user.id, -user.creditsBalance, { planId: 'free' });
        throw httpError.paymentRequired(MESSAGES.profile.duplicateFreeTrialBlocked);
      }
    }

    const hasPdf = storedOnDisk || await hasUserCvPdf(config.dataDir, user.id, saved.pdfBase64);

    realtime?.emitSync(user.id, 'profile');
    sendJson(req, res, 200, {
      profile: saved.structured,
      preferences: saved.preferences,
      hasPdf,
      extractionMethod,
      usage
    }, config);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/profile/cv/file') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const profileEntry = await repo.getProfile(user.id);
    const pdfBuffer = await readUserCvPdf(config.dataDir, user.id, profileEntry?.pdfBase64 || '');
    if (!pdfBuffer) {
      throw httpError.notFound(MESSAGES.profile.pdfNotFound);
    }

    const fileName = profileEntry?.fileName || MESSAGES.profile.defaultFileName;
    const asciiName = fileName.replace(/[^A-Za-z0-9._-]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Content-Length': pdfBuffer.length,
      ...corsHeadersFor(req, config)
    });
    res.end(pdfBuffer);
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/profile') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const existing = (await repo.getProfile(user.id)) || {
      fileName: MESSAGES.profile.manualFileName,
      extractionMethod: 'text',
      rawText: '',
      pdfBase64: '',
      structured: {},
      preferences: buildDefaultPreferences(config)
    };

    const nextStructured = sanitizeProfilePatch(existing.structured || {}, body.profile, { replaceAll: true });
    const saved = await repo.upsertProfile(user.id, {
      fileName: existing.fileName,
      extractionMethod: existing.extractionMethod,
      rawText: existing.rawText,
      pdfBase64: existing.pdfBase64 || '',
      structured: nextStructured,
      preferences: sanitizePrefsPatch(existing.preferences, body.preferences)
    });

    const editPhoneTail = normalizePhoneTail(nextStructured.phone);
    if (user.planId === 'free' && user.creditsBalance > 0 && user.role !== 'admin' && !existing.structured?.phone && editPhoneTail) {
      const isDupPhone = await repo.hasDuplicateTrialProfile({ excludeUserId: user.id, cvFingerprint: '', phoneTail: editPhoneTail });
      if (isDupPhone) {
        await repo.adjustUserCredits(user.id, -user.creditsBalance, { planId: 'free' });
        throw httpError.paymentRequired(MESSAGES.profile.duplicateFreeTrialBlocked);
      }
    }

    realtime?.emitSync(user.id, 'profile');
    sendJson(req, res, 200, {
      profile: saved.structured,
      preferences: saved.preferences
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/profile/merge-portal') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    if (user.creditsBalance <= 0 && user.role !== 'admin') {
      throw httpError.paymentRequired(MESSAGES.profile.cvRequiresCredits);
    }

    cvLimiter.consume(`merge:${user.id}`);

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const portalText = String(body.portalText || '').trim();
    const portalName = String(body.portalName || MESSAGES.profile.portalDefaultName).trim().slice(0, 60);
    if (portalText.length < 25) {
      throw httpError.badRequest(MESSAGES.profile.insufficientPortalText);
    }

    const existing = (await repo.getProfile(user.id)) || {
      fileName: MESSAGES.profile.manualFileName,
      extractionMethod: 'portal_sync',
      rawText: '',
      pdfBase64: '',
      cvFingerprint: '',
      structured: {},
      preferences: buildDefaultPreferences(config)
    };

    const portalFingerprint = buildCvFingerprint(portalText);
    const canAuditTrial = user.planId === 'free' && user.creditsBalance > 0 && user.role !== 'admin';
    if (canAuditTrial && !existing.structured?.fullName && portalFingerprint) {
      const isDupPortal = await repo.hasDuplicateTrialProfile({ excludeUserId: user.id, cvFingerprint: portalFingerprint, phoneTail: '' });
      if (isDupPortal) {
        await repo.adjustUserCredits(user.id, -user.creditsBalance, { planId: 'free' });
        throw httpError.paymentRequired(MESSAGES.profile.duplicateFreeTrialBlocked);
      }
    }

    const settings = await repo.getSettings();
    const { profilePatch, preferencesPatch, usage } = await mergeProfileWithPortalGateway({
      existingProfile: existing.structured || {},
      existingPrefs: existing.preferences || {},
      portalName,
      portalText,
      llmConfig: settings.llm,
      runtimeConfig: config
    });

    const prevPrefs = existing.preferences || buildDefaultPreferences(config);
    const nextStructured = sanitizeProfilePatch(existing.structured || {}, profilePatch);
    const prefUpdate = {
      ...(preferencesPatch.district && !prevPrefs.district ? { district: preferencesPatch.district } : {}),
      ...(preferencesPatch.driverLicense && !prevPrefs.driverLicense ? { driverLicense: preferencesPatch.driverLicense } : {}),
      ...(preferencesPatch.expectedSalaryPen && !prevPrefs.expectedSalaryPen ? { expectedSalaryPen: preferencesPatch.expectedSalaryPen } : {})
    };
    const nextPrefs = sanitizePrefsPatch(prevPrefs, prefUpdate);

    const keptNotes = [];
    if (preferencesPatch.expectedSalaryPen && prevPrefs.expectedSalaryPen && Number(preferencesPatch.expectedSalaryPen) !== Number(prevPrefs.expectedSalaryPen)) {
      keptNotes.push(MESSAGES.profile.keptSalaryNote(prevPrefs.expectedSalaryPen, preferencesPatch.expectedSalaryPen));
    }
    if (preferencesPatch.district && prevPrefs.district && preferencesPatch.district.toLowerCase() !== prevPrefs.district.toLowerCase()) {
      keptNotes.push(MESSAGES.profile.keptCityNote(prevPrefs.district, preferencesPatch.district));
    }
    const syncNote = keptNotes.length
      ? MESSAGES.profile.syncNoteKept(keptNotes)
      : '';

    const saved = await repo.upsertProfile(user.id, {
      fileName: existing.fileName || `${portalName}-perfil`,
      extractionMethod: existing.extractionMethod || 'portal_sync',
      rawText: existing.rawText || portalText.slice(0, 8000),
      pdfBase64: existing.pdfBase64 || '',
      cvFingerprint: existing.cvFingerprint || portalFingerprint,
      structured: nextStructured,
      preferences: nextPrefs
    });

    const mergedPhoneTail = normalizePhoneTail(nextStructured.phone);
    if (canAuditTrial && !existing.structured?.phone && mergedPhoneTail) {
      const isDupPhone = await repo.hasDuplicateTrialProfile({ excludeUserId: user.id, cvFingerprint: '', phoneTail: mergedPhoneTail });
      if (isDupPhone) {
        await repo.adjustUserCredits(user.id, -user.creditsBalance, { planId: 'free' });
        throw httpError.paymentRequired(MESSAGES.profile.duplicateFreeTrialBlocked);
      }
    }

    realtime?.emitSync(user.id, 'profile');
    sendJson(req, res, 200, {
      profile: saved.structured,
      preferences: saved.preferences,
      syncNote,
      usage
    }, config);
    return true;
  }

  if (req.method === 'PATCH' && pathname === '/api/profile/marketing') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    if (typeof body.marketingOptIn !== 'boolean') {
      throw httpError.badRequest(MESSAGES.marketing.missingFields);
    }

    const updated = await repo.setUserMarketingOptIn(user.id, body.marketingOptIn);
    realtime?.emitSync(user.id, 'profile');
    sendJson(req, res, 200, {
      ok: true,
      marketingOptIn: updated ? updated.marketingOptIn !== false : body.marketingOptIn
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/public/evaluate-cv') {
    cvLimiter?.consume(`pub-eval:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    if (!body.pdfBase64) {
      throw httpError.badRequest(MESSAGES.profile.pdfOnlyMissing);
    }
    const fileName = String(body.fileName || MESSAGES.profile.defaultFileName).slice(0, 200);
    if (!/\.pdf$/i.test(fileName)) {
      throw httpError.badRequest(MESSAGES.profile.pdfOnlyExtension);
    }
    let pdfOut;
    try {
      pdfOut = await extractTextFromPdfBase64(body.pdfBase64, {
        maxBytes: config.maxPdfBytes,
        pdftotextPath: config.pdftotextPath
      });
    } catch (err) {
      throw httpError.badRequest(err.message);
    }

    // Evaluador público estrictamente local (S/ 0 tokens de IA en tráfico anónimo)
    const evaluation = await evaluateCvAts({
      rawText: pdfOut.text,
      rawLayoutText: pdfOut.rawLayoutText || '',
      pageCount: pdfOut.pageCount || 1,
      multiColumnLines: pdfOut.multiColumnLines || 0,
      needsMultimodal: pdfOut.needsMultimodal,
      targetRole: String(body.targetRole || '').trim().slice(0, 120),
      targetCountry: ['PE', 'MX', 'CO'].includes(String(body.targetCountry || '').toUpperCase())
        ? String(body.targetCountry).toUpperCase()
        : 'PE',
      jobOfferText: String(body.jobDescription || '').trim().slice(0, 6000),
      llmConfig: { provider: 'local_heuristic' },
      runtimeConfig: config
    });
    sendJson(req, res, 200, { ok: true, evaluation }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/public/evaluate-cv/lead') {
    authLimiter?.consume(`pub-eval-lead:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || isDisposableEmail(email)) {
      throw httpError.badRequest(MESSAGES.profile.invalidLeadEmail);
    }

    const targetRole = String(body.targetRole || '').trim().slice(0, 120);
    const targetCountry = ['PE', 'MX', 'CO'].includes(String(body.targetCountry || '').toUpperCase())
      ? String(body.targetCountry).toUpperCase()
      : 'PE';
    const score = Number.isFinite(Number(body.score)) ? Math.max(0, Math.min(100, Math.round(Number(body.score)))) : 0;
    const summary = String(body.summary || '').trim().slice(0, 500);
    const issues = Array.isArray(body.issues) ? body.issues.map((x) => String(x || '').slice(0, 220)).filter(Boolean).slice(0, 5) : [];
    const missingKeywords = Array.isArray(body.missingKeywords)
      ? body.missingKeywords.map((x) => String(x || '').slice(0, 80)).filter(Boolean).slice(0, 8)
      : [];

    const lead = await repo.upsertCvEvalLead({
      email,
      canonicalEmail: canonicalizeEmail(email),
      targetRole,
      targetCountry,
      score,
      summary,
      issues,
      missingKeywords
    });

    let emailSent = false;
    if (isEmailConfigured(config) && lead.marketingOptIn !== false) {
      const origin = resolveEmailPublicOrigin(config);
      const { pageUrl, oneClickApiUrl } = buildUnsubscribeUrls(lead.unsubscribeToken, origin);
      const issuesBlock = issues.length ? issues.map((i) => `- ${i}`).join('\n') : '- Revisa palabras clave y logros cuantificables en tu CV.';
      const roleTxt = targetRole ? ` para ${targetRole}` : '';
      const rendered = renderCustomBroadcastEmail({
        subject: `Tu diagnóstico ATS (${score}/100) y enlace de Submitt para PC`,
        preheader: 'Guarda este correo para abrir Submitt desde Google Chrome en tu computadora.',
        headline: `Resultado ATS${roleTxt}: ${score}/100`,
        bodyText: `${summary || 'Revisamos tu PDF contra filtros automáticos.'}\n\nPuntos detectados:\n${issuesBlock}\n\nCuando abras tu computadora con Google Chrome, entra al enlace de abajo para reclamar tus 10 postulaciones gratis o activar tu CV reordenado en PDF con el Pack Acelerador.`,
        highlightBox: missingKeywords.length ? `Palabras clave sugeridas: ${missingKeywords.join(', ')}` : 'Pack Acelerador (S/ 79): 250 postulaciones por 60 días + PDF formato ATS limpio.',
        ctaLabel: 'Abrir Submitt en Chrome (PC)',
        ctaPathOrUrl: '/?utm_source=eval_lead_email',
        psNote: 'Si postulas esta semana intensivamente, revisa el Pack Acelerador en /cuenta?tab=billing&plan=accelerator_250.',
        fullName: email.split('@')[0],
        email,
        planId: 'free',
        creditsBalance: 10,
        dailyLimit: 10,
        unsubscribeUrl: pageUrl,
        baseUrl: origin
      });
      void sendEmail({
        config,
        channel: 'MARKETING',
        to: email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        headers: {
          'List-Unsubscribe': `<${oneClickApiUrl}>, <${pageUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
        }
      }).catch(() => {});
      emailSent = true;
    }

    sendJson(req, res, 201, { ok: true, leadId: lead.id, emailSent }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/profile/ats-cv') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    if (user.planId !== 'accelerator_250' && user.role !== 'admin') {
      throw httpError.paymentRequired(MESSAGES.profile.atsRequiresAccelerator);
    }
    const body = await readJsonBody(req, config.maxJsonBodyBytes).catch(() => ({}));
    const entry = await repo.getProfile(user.id);
    const profile = entry?.structured || { fullName: user.fullName || user.email, email: user.email };
    const prefs = entry?.preferences || buildDefaultPreferences(config);
    const targetRole = String(body?.targetRole || '').trim().slice(0, 120);
    const pdfBuffer = buildCleanAtsCvPdfBuffer({ profile, prefs, targetRole });

    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'attachment; filename="cv-ats-submitt.pdf"',
      'Content-Length': pdfBuffer.length,
      ...corsHeadersFor(req, config)
    });
    res.end(pdfBuffer);
    return true;
  }

  return false;
}
