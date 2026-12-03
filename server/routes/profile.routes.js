import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { corsHeadersFor, readJsonBody, sendJson } from '../http/response.js';
import { getAuthUser } from '../auth/jwt.js';
import { extractTextFromPdfBase64 } from '../pdf-parser.js';
import { parseCvWithGateway } from '../llm-gateway.js';
import { buildDefaultPreferences } from '../db/defaults.js';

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
  if ('fullName' in patch) next.fullName = String(patch.fullName || '').trim().slice(0, 140);
  if ('headline' in patch) next.headline = String(patch.headline || '').trim().slice(0, 160);
  if ('location' in patch) next.location = String(patch.location || '').trim().slice(0, 120);
  if ('yearsExperience' in patch) {
    next.yearsExperience = sanitizeOptionalNumber(patch.yearsExperience, { min: 0, max: 70 });
  }
  const skills = sanitizeStringArray(patch.skills);
  if (skills !== undefined) next.skills = skills;
  return next;
}

function sanitizePrefsPatch(existing, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return existing;
  const next = { ...existing };
  if ('expectedSalaryPen' in patch) {
    next.expectedSalaryPen = sanitizeOptionalNumber(patch.expectedSalaryPen, { min: 0, max: 500_000 });
  }
  if ('district' in patch) next.district = String(patch.district || '').trim().slice(0, 120);
  if ('availability' in patch) next.availability = String(patch.availability || 'Inmediata').trim().slice(0, 80);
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
  return next;
}

export async function handleProfileRoutes({ req, res, pathname, repo, config, cvLimiter }) {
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
    const preferences = prev?.preferences || buildDefaultPreferences(config);
    if (!preferences.district && profile.location) {
      preferences.district = profile.location;
    }

    const saved = await repo.upsertProfile(user.id, {
      fileName,
      extractionMethod,
      rawText: rawText.slice(0, 12000),
      pdfBase64: pdfOut.cleanBase64 || prev?.pdfBase64 || '',
      structured: profile,
      preferences
    });

    sendJson(req, res, 200, {
      profile: saved.structured,
      preferences: saved.preferences,
      hasPdf: Boolean(saved.pdfBase64),
      extractionMethod,
      usage
    }, config);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/profile/cv/file') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const profileEntry = await repo.getProfile(user.id);
    if (!profileEntry?.pdfBase64) {
      throw httpError.notFound(MESSAGES.profile.pdfNotFound);
    }

    const pdfBuffer = Buffer.from(profileEntry.pdfBase64, 'base64');
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${encodeURIComponent(profileEntry.fileName || MESSAGES.profile.defaultFileName)}"`,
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

    sendJson(req, res, 200, {
      profile: saved.structured,
      preferences: saved.preferences
    }, config);
    return true;
  }

  return false;
}
