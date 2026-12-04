import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { corsHeadersFor, readJsonBody, sendJson } from '../http/response.js';
import { getAuthUser } from '../auth/jwt.js';
import { extractTextFromPdfBase64 } from '../pdf-parser.js';
import { mergeProfileWithPortalGateway, parseCvWithGateway } from '../llm-gateway.js';
import { buildDefaultPreferences } from '../db/defaults.js';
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

function sanitizeProfilePatch(existing, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return existing;
  const next = { ...existing };
  if ('fullName' in patch && patch.fullName) next.fullName = String(patch.fullName).trim().slice(0, 140);
  if ('headline' in patch && patch.headline) next.headline = String(patch.headline).trim().slice(0, 160);
  if ('phone' in patch && patch.phone) next.phone = String(patch.phone).trim().slice(0, 40);
  if ('location' in patch && patch.location) next.location = String(patch.location).trim().slice(0, 120);
  if ('district' in patch && patch.district) next.district = String(patch.district).trim().slice(0, 120);
  if ('driverLicense' in patch && patch.driverLicense) {
    next.driverLicense = String(patch.driverLicense).trim().slice(0, 40);
  }
  if ('education' in patch && patch.education) next.education = String(patch.education).trim().slice(0, 420);
  if ('recentExperience' in patch && patch.recentExperience) next.recentExperience = String(patch.recentExperience).trim().slice(0, 650);
  if ('yearsExperience' in patch && patch.yearsExperience !== null && patch.yearsExperience !== undefined) {
    const val = sanitizeOptionalNumber(patch.yearsExperience, { min: 0, max: 70 });
    if (val !== null) next.yearsExperience = val;
  }
  for (const [key, limit] of [['skills', 35], ['certifications', 20], ['keyFacts', 10], ['languages', 8]]) {
    const list = sanitizeStringArray(patch[key], { maxItems: limit });
    if (list && list.length) {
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

export async function handleProfileRoutes({ req, res, pathname, repo, config, realtime, cvLimiter }) {
  if (req.method === 'POST' && pathname === '/api/profile/cv') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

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

    const prev = await repo.getProfile(user.id);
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
      structured: profile,
      preferences
    });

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
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `inline; filename="${encodeURIComponent(fileName)}"`,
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

    const saved = await repo.upsertProfile(user.id, {
      fileName: existing.fileName,
      extractionMethod: existing.extractionMethod,
      rawText: existing.rawText,
      pdfBase64: existing.pdfBase64 || '',
      structured: sanitizeProfilePatch(existing.structured, body.profile),
      preferences: sanitizePrefsPatch(existing.preferences, body.preferences)
    });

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
      structured: {},
      preferences: buildDefaultPreferences(config)
    };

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
      structured: nextStructured,
      preferences: nextPrefs
    });

    realtime?.emitSync(user.id, 'profile');
    sendJson(req, res, 200, {
      profile: saved.structured,
      preferences: saved.preferences,
      syncNote,
      usage
    }, config);
    return true;
  }

  return false;
}
