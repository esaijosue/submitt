import { ALLOWED_LLM_PROVIDERS, MESSAGES } from './constants/messages.es.js';
import { httpError } from './http/errors.js';

const MODEL_RATES_USD_PER_1M = {
  'google/gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
  'google/gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
  'google/gemini-2.5-flash': { input: 0.30, output: 2.50 },
  'openai/gpt-4o-mini': { input: 0.15, output: 0.60 },
  'deepseek/deepseek-v4.1-flash': { input: 0.09, output: 0.20 },
  'deepseek/deepseek-v4.1-flash:floor': { input: 0.05, output: 0.18 },
  'anthropic/claude-3-5-haiku': { input: 0.80, output: 4.00 },
  'gemini-3.5-flash': { input: 0.30, output: 2.50 },
  'gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
  'gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
  'gemini-2.5-flash': { input: 0.30, output: 2.50 },
  'claude-haiku-4-5-20251001': { input: 0.80, output: 4.00 },
  'claude-3-5-haiku-latest': { input: 0.80, output: 4.00 },
  'gpt-4o-mini': { input: 0.15, output: 0.60 },
  'deepseek-chat': { input: 0.14, output: 0.28 },
  'local_heuristic': { input: 0, output: 0 }
};

const SKILL_DICTIONARY = [
  'excel', 'power bi', 'sql', 'python', 'javascript', 'typescript', 'react', 'node',
  'sap', 'erp', 'contabilidad', 'ventas', 'logistica', 'almacen', 'marketing', 'ingles',
  'autocad', 'photoshop', 'figma', 'scrum', 'java', 'php', 'laravel', 'flutter'
];

export function estimateCostUsd(model, inputTokens, outputTokens) {
  const rate = MODEL_RATES_USD_PER_1M[model] || { input: 0.15, output: 0.60 };
  const cost = (inputTokens / 1_000_000) * rate.input + (outputTokens / 1_000_000) * rate.output;
  return Number(cost.toFixed(6));
}

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

export function safeJsonParse(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw httpError.unprocessable(MESSAGES.llm.invalidJsonResponse);
  }
}

async function postJsonWithTimeout(url, headers, body, label, timeoutMs = 30000) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs)
      });
      const raw = await res.text();
      let data = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        throw httpError.unprocessable(MESSAGES.llm.providerInvalidResponse(label, res.status));
      }
      if (!res.ok) {
        if (attempt === 1 && res.status >= 500) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        throw httpError.unprocessable(data.error?.message || MESSAGES.llm.providerHttpError(label, res.status));
      }
      return data;
    } catch (err) {
      lastErr = err;
      const isTransientNet = err?.name === 'TypeError' || /fetch failed|ECONNRESET|ETIMEDOUT|TimeoutError/i.test(String(err?.message || ''));
      if (attempt === 1 && isTransientNet) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function resolveApiKey(provider, config) {
  if (config?.apiKeys?.[provider]) return config.apiKeys[provider];
  const envMap = {
    openrouter: 'OPENROUTER_API_KEY',
    gemini: 'GEMINI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    openai: 'OPENAI_API_KEY',
    openai_compatible: 'CUSTOM_LLM_API_KEY'
  };
  const keyName = envMap[provider];
  return keyName ? (process.env[keyName] || '') : '';
}

const PROVIDER_HANDLERS = {
  async openrouter({ model, llmConfig, systemPrompt, userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 700, timeoutMs, appUrl, apiKey }) {
    if (!apiKey) throw httpError.badRequest(MESSAGES.llm.missingApiKey('OPENROUTER_API_KEY'));
    let userContent = userPrompt;
    if (pdfBase64 || imageBase64) {
      userContent = [{ type: 'text', text: userPrompt }];
      if (pdfBase64) {
        userContent.push({
          type: 'file',
          file: {
            filename: MESSAGES.profile.defaultFileName,
            file_data: `data:application/pdf;base64,${pdfBase64}`
          }
        });
      }
      if (imageBase64) {
        userContent.push({
          type: 'image_url',
          image_url: { url: `data:${imageMimeType};base64,${imageBase64}` }
        });
      }
    }

    const data = await postJsonWithTimeout(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': appUrl,
        'X-Title': 'Submitt'
      },
      {
        model,
        max_tokens: maxOutputTokens,
        temperature: llmConfig.temperature ?? 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ]
      },
      'OpenRouter',
      timeoutMs
    );

    const text = data.choices?.[0]?.message?.content || '{}';
    return {
      parsed: safeJsonParse(text),
      inputTokens: data.usage?.prompt_tokens || estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.completion_tokens || estimateTokens(text),
      providerCost: typeof data.usage?.cost === 'number' ? data.usage.cost : null
    };
  },

  async gemini({ model, llmConfig, systemPrompt, userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 700, timeoutMs, apiKey }) {
    if (!apiKey) throw httpError.badRequest(MESSAGES.llm.missingApiKey('GEMINI_API_KEY'));
    const parts = [{ text: userPrompt }];
    if (pdfBase64) {
      parts.push({ inline_data: { mime_type: 'application/pdf', data: pdfBase64 } });
    }
    if (imageBase64) {
      parts.push({ inline_data: { mime_type: imageMimeType, data: imageBase64 } });
    }

    const generationConfig = {
      temperature: llmConfig.temperature ?? 0.2,
      maxOutputTokens,
      responseMimeType: 'application/json'
    };
    if (/^gemini-3/i.test(model)) {
      generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    }
    if (imageBase64 && /^gemini-/i.test(model)) {
      generationConfig.mediaResolution = 'MEDIA_RESOLUTION_LOW';
    }

    const data = await postJsonWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': apiKey },
      {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig
      },
      'Gemini',
      timeoutMs
    );

    const candidateParts = data.candidates?.[0]?.content?.parts || [];
    const text = candidateParts.filter((p) => !p?.thought).map((p) => p?.text || '').join('') || '{}';
    const metaUsage = data.usageMetadata || {};
    const outTokens = (metaUsage.candidatesTokenCount || 0) + (metaUsage.thoughtsTokenCount || 0);
    return {
      parsed: safeJsonParse(text),
      inputTokens: metaUsage.promptTokenCount || estimateTokens(systemPrompt + userPrompt + (imageBase64 ? 1100 : 0)),
      outputTokens: outTokens || estimateTokens(text)
    };
  },

  async anthropic({ model, llmConfig, systemPrompt, userPrompt, pdfBase64, timeoutMs, apiKey }) {
    if (!apiKey) throw httpError.badRequest(MESSAGES.llm.missingApiKey('ANTHROPIC_API_KEY'));
    const content = [];
    if (pdfBase64) {
      content.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 }
      });
    }
    content.push({ type: 'text', text: userPrompt });

    const data = await postJsonWithTimeout(
      'https://api.anthropic.com/v1/messages',
      {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      {
        model,
        max_tokens: 2048,
        temperature: llmConfig.temperature ?? 0.2,
        system: systemPrompt,
        messages: [{ role: 'user', content }]
      },
      'Anthropic',
      timeoutMs
    );

    const text = data.content?.map((c) => c.text || '').join('') || '{}';
    return {
      parsed: safeJsonParse(text),
      inputTokens: data.usage?.input_tokens || estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.output_tokens || estimateTokens(text)
    };
  },

  async openaiCompatible({ provider, model, llmConfig, systemPrompt, userPrompt, pdfBase64, timeoutMs, runtimeConfig, apiKey }) {
    if (pdfBase64) {
      throw httpError.unprocessable(MESSAGES.llm.multimodalUnsupported(provider));
    }
    const isCustom = provider === 'openai_compatible';
    const resolvedKey = apiKey || (isCustom ? 'local' : '');
    const baseUrl = (
      isCustom
        ? (llmConfig.baseUrl || runtimeConfig?.llmDefaults?.baseUrl || process.env.CUSTOM_LLM_BASE_URL || '')
        : 'https://api.openai.com/v1'
    ).replace(/\/$/, '');

    if (!resolvedKey && !isCustom) throw httpError.badRequest(MESSAGES.llm.missingApiKey('OPENAI_API_KEY'));
    if (isCustom && !baseUrl) throw httpError.badRequest(MESSAGES.llm.missingCustomBaseUrl);

    const data = await postJsonWithTimeout(
      `${baseUrl}/chat/completions`,
      { Authorization: `Bearer ${resolvedKey}` },
      {
        model,
        temperature: llmConfig.temperature ?? 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      },
      'OpenAI-compatible',
      timeoutMs
    );

    const text = data.choices?.[0]?.message?.content || '{}';
    return {
      parsed: safeJsonParse(text),
      inputTokens: data.usage?.prompt_tokens || estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.completion_tokens || estimateTokens(text)
    };
  }
};

function assertValidProvider(provider, runtimeConfig) {
  const isProd = runtimeConfig ? runtimeConfig.isProd : process.env.NODE_ENV === 'production';
  if (!ALLOWED_LLM_PROVIDERS.includes(provider)) {
    throw httpError.badRequest(MESSAGES.llm.unsupportedProvider(provider));
  }
  if (provider === 'local_heuristic' && isProd) {
    throw httpError.badRequest(MESSAGES.llm.heuristicDisabledProd);
  }
}

export function mapFallbackTarget(provider, model) {
  if (provider === 'gemini') {
    const orModel = model.includes('/') ? model : `google/${model}`;
    return { provider: 'openrouter', model: orModel };
  }
  if (provider === 'openrouter' && model.startsWith('google/')) {
    return { provider: 'gemini', model: model.slice('google/'.length) };
  }
  return null;
}

async function callProvider({ llmConfig, systemPrompt, userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 700, runtimeConfig }) {
  const provider = llmConfig.provider || 'openrouter';
  const model = llmConfig.model || 'google/gemini-2.5-flash-lite';
  assertValidProvider(provider, runtimeConfig);

  const runSingle = async (targetProvider, targetModel) => {
    const handler = targetProvider === 'openai' || targetProvider === 'openai_compatible'
      ? PROVIDER_HANDLERS.openaiCompatible
      : PROVIDER_HANDLERS[targetProvider];

    const out = await handler({
      provider: targetProvider,
      model: targetModel,
      llmConfig,
      systemPrompt,
      userPrompt,
      pdfBase64,
      imageBase64,
      imageMimeType,
      maxOutputTokens,
      runtimeConfig,
      timeoutMs: runtimeConfig?.externalTimeoutMs || 30000,
      appUrl: runtimeConfig?.appUrl || 'http://localhost:6200',
      apiKey: resolveApiKey(targetProvider, runtimeConfig)
    });
    return { ...out, model: targetModel, provider: targetProvider };
  };

  try {
    return await runSingle(provider, model);
  } catch (primaryErr) {
    const fallback = mapFallbackTarget(provider, model);
    if (!fallback || !resolveApiKey(fallback.provider, runtimeConfig)) {
      throw primaryErr;
    }
    return runSingle(fallback.provider, fallback.model);
  }
}

function parseCvHeuristic(rawText) {
  const hCopy = MESSAGES.llm.heuristic;
  const lines = String(rawText || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const emailMatch = rawText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = rawText.match(/(?:\+?51\s*)?(9\d{2}[\s-]?\d{3}[\s-]?\d{3})/);
  const yearsMatch = rawText.match(/(\d{1,2})\s*\+?\s*a[ñn]os\s+de\s+experiencia/i);

  const lower = rawText.toLowerCase();
  const skills = SKILL_DICTIONARY.filter((s) => lower.includes(s));
  const nameCandidate = lines[0] && lines[0].length <= 60 && !lines[0].includes('@') ? lines[0] : '';

  return {
    fullName: nameCandidate,
    email: emailMatch ? emailMatch[0] : '',
    phone: phoneMatch ? phoneMatch[1].replace(/[^\d]/g, '') : '',
    location: lower.includes('lima') ? hCopy.limaLocation : (lower.includes('arequipa') ? hCopy.arequipaLocation : ''),
    headline: lines[1] ? lines[1].slice(0, 90) : '',
    yearsExperience: yearsMatch ? Number(yearsMatch[1]) : null,
    skills,
    languages: lower.includes('ingles') || lower.includes('inglés')
      ? [hCopy.nativeSpanish, hCopy.englishLang]
      : [hCopy.nativeSpanish],
    summary: lines.slice(0, 6).join(' ').slice(0, 420),
    education: '',
    recentExperience: lines.slice(2, 10).join(' | ').slice(0, 500)
  };
}

const SALARY_OR_YEARS_RE = /(sueldo|salario|pretensi[oó]n|remuneraci[oó]n|expectativa|a[ñn]os.*experiencia|tiempo.*experiencia)/i;

export function sanitizeNumericFieldValue(field, value) {
  if (value === null || value === undefined) return value;
  const raw = String(value).trim();
  if (!raw) return raw;
  const isStrictNumericField =
    field?.type === 'number' ||
    (field?.type === 'text' && SALARY_OR_YEARS_RE.test(`${field?.label || ''} ${field?.placeholder || ''}`));
  if (!isStrictNumericField) return value;
  const digits = raw.replace(/[^\d]/g, '');
  return digits || raw;
}

export function buildSalaryTip(prefs, fields) {
  const gross = Number(prefs?.expectedSalaryPen || 0);
  const asksSalary = (fields || []).some((f) =>
    /(sueldo|salario|pretensi[oó]n|remuneraci[oó]n)/i.test(`${f.label || ''} ${f.placeholder || ''}`)
  );
  if (!gross || !asksSalary) return null;
  const netApprox = Math.round(gross * 0.87);
  return MESSAGES.llm.heuristic.salaryTipApprox(gross, netApprox);
}

const UNREADABLE_LABEL_RE = /^pregunta(\s*\d+)?$/i;

function isUnreadableFieldLabel(label) {
  const clean = String(label || '').trim();
  return !clean || clean.length < 3 || UNREADABLE_LABEL_RE.test(clean);
}

function classifyFieldAnswer(field, profile, prefs, job) {
  const hCopy = MESSAGES.llm.heuristic;
  if (isUnreadableFieldLabel(field.label)) {
    return { value: null, needsUserInput: true, reason: hCopy.unreadableQuestionReason };
  }
  const label = `${field.label || ''} ${field.placeholder || ''}`.toLowerCase();

  if (/(sueldo|salario|pretensi[oó]n|remuneraci[oó]n|expectativa)/.test(label)) {
    if (prefs.expectedSalaryPen) {
      return {
        value: sanitizeNumericFieldValue(field, String(prefs.expectedSalaryPen)),
        needsUserInput: false,
        reason: hCopy.defaultSalaryReason
      };
    }
    return { value: null, needsUserInput: true, reason: hCopy.missingDataReason };
  }

  if (/(tel[eé]fono|celular|whatsapp|m[oó]vil)/.test(label)) {
    const value = profile.phone || null;
    return { value, needsUserInput: !value, reason: value ? hCopy.phoneFoundReason : hCopy.phoneMissingReason };
  }

  if (/(correo|email|e-mail)/.test(label)) {
    const value = profile.email || null;
    return { value, needsUserInput: !value, reason: value ? hCopy.emailFoundReason : hCopy.emailMissingReason };
  }

  if (/(distrito|ciudad|reside|vives|ubicaci[oó]n|direcci[oó]n)/.test(label)) {
    const value = prefs.district || profile.location || null;
    return { value, needsUserInput: !value, reason: value ? hCopy.locationFoundReason : hCopy.locationMissingReason };
  }

  if (/(disponibilidad|inmediata|cu[aá]ndo puedes|incorporaci[oó]n)/.test(label)) {
    return { value: prefs.availability || 'Inmediata', needsUserInput: false, reason: hCopy.availabilityConfiguredReason };
  }

  if (/(licencia|brevete|conducir)/.test(label)) {
    return prefs.driverLicense
      ? { value: prefs.driverLicense, needsUserInput: false, reason: hCopy.licenseConfiguredReason }
      : { value: null, needsUserInput: true, reason: hCopy.licenseMissingReason };
  }

  if (/(a[ñn]os.*experiencia|tiempo.*experiencia)/.test(label)) {
    if (profile.yearsExperience !== null && profile.yearsExperience !== undefined) {
      return { value: String(profile.yearsExperience), needsUserInput: false, reason: hCopy.experienceFoundReason };
    }
    return { value: null, needsUserInput: true, reason: hCopy.experienceMissingReason };
  }

  if (field.type === 'select' || field.type === 'radio') {
    const opts = field.options || [];
    if (/(per[uú]|lima|disponib|mayor de edad|acepto|s[ií])/.test(label)) {
      const yesOpt = opts.find((o) => /^s[ií]\b/i.test(o.label));
      if (yesOpt) {
        return { value: yesOpt.value, needsUserInput: false, reason: hCopy.affirmativeOptionReason };
      }
    }
    if (opts.length) {
      return { value: null, needsUserInput: true, reason: hCopy.selectExactOptionReason };
    }
  }

  if (field.type === 'textarea' || field.type === 'text') {
    const skillsTxt = (profile.skills || []).slice(0, 4).join(', ');
    const expTxt = profile.yearsExperience
      ? hCopy.yearsExperienceText(profile.yearsExperience)
      : hCopy.practicalExperienceText;
    return {
      value: hCopy.summaryAnswer(expTxt, skillsTxt, job.title),
      needsUserInput: false,
      reason: hCopy.summaryDraftReason
    };
  }

  return { value: null, needsUserInput: true, reason: hCopy.missingDataReason };
}

function answerFormHeuristic(profile, prefs, job, fields) {
  const jobText = `${job.title || ''} ${job.description || ''}`.toLowerCase();
  const profileSkills = (profile.skills || []).map((s) => String(s));
  const matched = profileSkills.filter((s) => jobText.includes(s.toLowerCase()));

  const tokensInJob = jobText.split(/[^a-záéíóúñ0-9]+/i).filter((w) => w.length > 4);
  const uniqueJobWords = [...new Set(tokensInJob)].slice(0, 25);
  const profileCorpus = JSON.stringify(profile).toLowerCase();
  const wordHits = uniqueJobWords.filter((w) => profileCorpus.includes(w));

  const baseScore = profileSkills.length > 0
    ? Math.round(45 + (matched.length / Math.max(1, Math.min(profileSkills.length, 5))) * 35 + (wordHits.length / Math.max(1, uniqueJobWords.length)) * 20)
    : Math.round(45 + (wordHits.length / Math.max(1, uniqueJobWords.length)) * 45);
  const matchScore = Math.max(20, Math.min(96, baseScore));

  const answers = (fields || []).map((field) => ({
    fieldId: field.id,
    label: field.label,
    ...classifyFieldAnswer(field, profile, prefs, job)
  }));

  return {
    matchScore,
    matchedKeywords: matched.slice(0, 6),
    missingRequirements: [],
    salaryTip: buildSalaryTip(prefs, fields),
    answers
  };
}

function normalizeParsedProfile(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const uniqueList = (arr, limit) => (
    Array.isArray(arr)
      ? [...new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, limit)
      : []
  );
  return {
    fullName: String(data.fullName || '').slice(0, 140),
    email: String(data.email || '').slice(0, 140),
    phone: String(data.phone || '').slice(0, 40),
    location: String(data.location || '').slice(0, 120),
    district: String(data.district || '').slice(0, 120),
    driverLicense: data.driverLicense ? String(data.driverLicense).trim().slice(0, 40) : null,
    headline: String(data.headline || '').slice(0, 160),
    yearsExperience: Number.isFinite(Number(data.yearsExperience)) ? Number(data.yearsExperience) : null,
    skills: uniqueList(data.skills, 35),
    certifications: uniqueList(data.certifications, 20),
    languages: uniqueList(data.languages, 8),
    keyFacts: uniqueList(data.keyFacts, 10),
    summary: String(data.summary || '').slice(0, 420),
    education: String(data.education || '').slice(0, 420),
    recentExperience: String(data.recentExperience || '').slice(0, 650)
  };
}

function buildMatchMetadata(data, profile = {}, job = {}) {
  const score = Number(data?.matchScore);
  const matchScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 50;
  let matchedKeywords = Array.isArray(data?.matchedKeywords)
    ? data.matchedKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
    : [];
  if (matchedKeywords.length === 0 && Array.isArray(profile?.skills)) {
    const jobText = `${job?.title || ''} ${job?.description || ''}`.toLowerCase();
    matchedKeywords = profile.skills.filter((s) => jobText.includes(String(s).toLowerCase())).slice(0, 6);
  }
  const missingRequirements = Array.isArray(data?.missingRequirements)
    ? data.missingRequirements.map(String)
    : [];
  return { matchScore, matchedKeywords, missingRequirements };
}

function normalizePrepareResult(raw, fields, profile = {}, prefs = {}, job = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const fieldMap = new Map((fields || []).map((f) => [f.id, f]));
  const meta = buildMatchMetadata(data, profile, job);
  const answers = Array.isArray(data.answers)
    ? data.answers.map((a) => {
        const targetField = fieldMap.get(a.fieldId);
        const resolvedLabel = a.label || targetField?.label || '';
        if (isUnreadableFieldLabel(resolvedLabel)) {
          return {
            fieldId: String(a.fieldId || ''),
            label: resolvedLabel,
            value: null,
            needsUserInput: true,
            reason: MESSAGES.llm.heuristic.unreadableQuestionReason
          };
        }
        const normalizedValue = sanitizeNumericFieldValue(targetField, a.value ?? null);
        return {
          fieldId: String(a.fieldId || ''),
          label: resolvedLabel,
          value: normalizedValue,
          needsUserInput: Boolean(a.needsUserInput || normalizedValue === null || normalizedValue === ''),
          reason: String(a.reason || '')
        };
      })
    : [];

  return {
    ...meta,
    salaryTip: buildSalaryTip(prefs, fields),
    answers
  };
}

export function normalizeVisionResult(raw, elements = [], profile = {}, prefs = {}, job = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const elementMap = new Map((elements || []).map((e) => [Number(e.idx), e]));
  const meta = buildMatchMetadata(data, profile, job);
  const allowedActions = ['fill_and_submit', 'click_apply', 'click_next', 'need_user_input', 'already_applied', 'closed', 'done'];
  const pageAction = allowedActions.includes(data.pageAction) ? data.pageAction : 'need_user_input';

  const fillActions = Array.isArray(data.fillActions)
    ? data.fillActions
        .filter((a) => Number.isInteger(Number(a?.idx)) && elementMap.has(Number(a.idx)))
        .map((a) => {
          const idx = Number(a.idx);
          const el = elementMap.get(idx);
          const question = String(a.question || data.questionSummary || el?.placeholder || el?.text || '').trim().slice(0, 220);
          const syntheticField = { type: el?.type || 'text', label: question, placeholder: el?.placeholder || '' };
          const normalizedValue = sanitizeNumericFieldValue(syntheticField, a.value ?? null);
          return {
            idx,
            question,
            value: normalizedValue,
            needsUserInput: Boolean(a.needsUserInput || normalizedValue === null || normalizedValue === ''),
            reason: String(a.reason || '').slice(0, 180)
          };
        })
    : [];

  const rawClick = data.clickIdx !== null && data.clickIdx !== undefined ? Number(data.clickIdx) : null;
  const clickIdx = Number.isInteger(rawClick) && elementMap.has(rawClick) ? rawClick : null;

  return {
    ...meta,
    pageAction,
    questionSummary: String(data.questionSummary || fillActions[0]?.question || '').trim().slice(0, 220),
    fillActions,
    clickIdx,
    notes: String(data.notes || '').slice(0, 240)
  };
}

const AGENT_STATUSES = ['continue', 'ready_to_submit', 'ask_user', 'blocked', 'skip', 'done'];
const AGENT_OPS = ['click', 'type', 'select', 'scroll', 'key', 'wait'];

export function normalizeAgentStepResult(raw, refs = {}, profile = {}, job = {}, opts = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  let status = AGENT_STATUSES.includes(data.status) ? data.status : 'blocked';
  const rawJob = data.job && typeof data.job === 'object' ? data.job : {};
  const meta = buildMatchMetadata({
    matchScore: rawJob.matchScore ?? data.matchScore,
    matchedKeywords: rawJob.matchedKeywords ?? data.matchedKeywords,
    missingRequirements: rawJob.missingRequirements ?? data.missingRequirements
  }, profile, { ...job, ...rawJob });

  const cleanActions = Array.isArray(data.actions)
    ? data.actions
        .filter((a) => AGENT_OPS.includes(String(a?.op || '').toLowerCase()))
        .slice(0, 6)
        .flatMap((a) => {
          const op = String(a.op).toLowerCase();
          if (op === 'scroll') return [{ op, direction: a.direction === 'up' ? 'up' : 'down' }];
          if (op === 'wait') return [{ op, ms: Math.min(2500, Math.max(200, Number(a.ms || 700))) }];
          if (op === 'key') return [{ op, key: ['Enter', 'Escape', 'Tab'].includes(a.key) ? a.key : 'Enter' }];

          const refKey = Number(a.ref);
          const refMeta = refs?.[refKey] || refs?.[String(refKey)];
          if (!Number.isInteger(refKey) || !refMeta) return [];

          if (op === 'type') {
            const labelHints = `${refMeta.name || ''} ${refMeta.placeholder || ''} ${data.thought || ''} ${data.uiStatus || ''}`;
            const rawText = String(a.text ?? '').trim();
            const isShortQty = /^\d+(?:\s*(?:años?|meses?|soles|pen|s\/))?$/i.test(rawText);
            const sanitizedText = (SALARY_OR_YEARS_RE.test(labelHints) || isShortQty) && /\d/.test(rawText) && rawText.length <= 24
              ? (rawText.replace(/[^\d]/g, '') || rawText)
              : String(a.text ?? '');
            return [{ op, ref: refKey, text: sanitizedText.slice(0, 900) }];
          }
          if (op === 'select') {
            return [{ op, ref: refKey, option: String(a.option ?? a.text ?? '').slice(0, 180) }];
          }
          if (['textbox', 'searchbox'].includes(refMeta.role) && /(enviar|flecha|avanzar|responder|submit)/i.test(data.thought || '')) {
            return [{ op: 'click', ref: refKey }, { op: 'key', key: 'Enter' }];
          }
          return [{ op: 'click', ref: refKey }];
        })
        .slice(0, 6)
    : [];

  const qRaw = data.questionForUser && typeof data.questionForUser === 'object' ? data.questionForUser : null;
  if (status === 'continue' && cleanActions.length === 0 && qRaw?.question) {
    status = 'ask_user';
  }
  if (status === 'ready_to_submit' && (!opts.reviewBeforeSubmit || opts.userConfirmedSubmit)) {
    status = 'continue';
  }
  const offeredRaw = Number(rawJob.offeredSalaryPen);

  return {
    status,
    uiStatus: String(data.uiStatus || '').trim().slice(0, 70),
    job: {
      title: String(rawJob.title || job?.title || '').slice(0, 140),
      company: String(rawJob.company || job?.company || '').slice(0, 100),
      offeredSalaryPen: Number.isFinite(offeredRaw) && offeredRaw > 0 ? Math.round(offeredRaw) : null,
      ...meta
    },
    thought: String(data.thought || '').slice(0, 320),
    actions: cleanActions,
    questionForUser: qRaw?.question
      ? {
          question: String(qRaw.question).slice(0, 220),
          reason: String(qRaw.reason || '').slice(0, 180),
          suggestedValue: String(qRaw.suggestedValue || '').slice(0, 300)
        }
      : null,
    blockedReason: String(data.blockedReason || '').slice(0, 220),
    skipReason: String(data.skipReason || '').slice(0, 220),
    doneSummary: String(data.doneSummary || '').slice(0, 240)
  };
}

export async function mergeProfileWithPortalGateway({ existingProfile = {}, existingPrefs = {}, portalName = '', portalText = '', llmConfig, runtimeConfig }) {
  const provider = llmConfig.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);
  const cleanText = String(portalText || '').trim();
  if (!cleanText) return { profilePatch: {}, preferencesPatch: {}, usage: null };

  if (provider === 'local_heuristic') {
    const parsed = parseCvHeuristic(cleanText);
    return {
      profilePatch: parsed,
      preferencesPatch: parsed.location ? { district: existingPrefs.district || parsed.location } : {},
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const res = await callProvider({
    llmConfig,
    systemPrompt: MESSAGES.llm.mergePortalSystemPrompt,
    userPrompt: MESSAGES.llm.mergePortalPrompt(existingProfile, portalName, cleanText),
    maxOutputTokens: 1800,
    runtimeConfig
  });
  const costUsd = res.providerCost ?? estimateCostUsd(res.model, res.inputTokens, res.outputTokens);
  const p = res.parsed && typeof res.parsed === 'object' ? res.parsed : {};
  return {
    profilePatch: p.profilePatch && typeof p.profilePatch === 'object' ? p.profilePatch : {},
    preferencesPatch: p.preferencesPatch && typeof p.preferencesPatch === 'object' ? p.preferencesPatch : {},
    usage: { ...res, costUsd }
  };
}

export async function parseCvWithGateway({ rawText, pdfBase64, llmConfig, runtimeConfig }) {
  const provider = llmConfig.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);

  if (provider === 'local_heuristic') {
    return {
      profile: parseCvHeuristic(rawText || ''),
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const userPrompt = rawText
    ? MESSAGES.llm.cvPromptWithText(rawText.slice(0, 12000))
    : MESSAGES.llm.cvPromptAttachment;

  const res = await callProvider({
    llmConfig,
    systemPrompt: MESSAGES.llm.cvSystemPrompt,
    userPrompt,
    pdfBase64,
    maxOutputTokens: 2800,
    runtimeConfig
  });
  const costUsd = res.providerCost ?? estimateCostUsd(res.model, res.inputTokens, res.outputTokens);
  return {
    profile: normalizeParsedProfile(res.parsed),
    usage: { ...res, costUsd }
  };
}

export function stripJobBoilerplate(rawText) {
  let text = String(rawText || '');
  text = text
    .replace(/el contenido de este aviso es propiedad del anunciante[\s\S]{0,400}/gi, ' ')
    .replace(/(compartir aviso|denunciar aviso|postularme ahora|ver oferta completa|inicia sesi[oó]n para postular)/gi, ' ')
    .replace(/beneficios\s+de\s+ley\s+desde\s+el\s+primer\s+d[ií]a/gi, 'beneficios de ley')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

export function buildDistilledJobSpec(job = {}) {
  const cleaned = stripJobBoilerplate(job.description || '');
  const sentences = cleaned.split(/(?<=[.!?])\s+|\s*•\s*|\s*-\s+/);
  const kept = [];
  for (const part of sentences) {
    const line = part.trim();
    if (!line || line.length < 4) continue;
    if (/^(requerimientos|funciones|beneficios|competencias|ubicaci[oó]n)$/i.test(line)) continue;
    kept.push(line);
    if (kept.join(' ').length >= 1600) break;
  }
  const distilled = kept.join(' ').slice(0, 1600) || cleaned.slice(0, 1600);
  return {
    title: String(job.title || '').slice(0, 140),
    company: String(job.company || '').slice(0, 100),
    distilledDescription: distilled
  };
}

function buildCompactPromptsInput(profile, prefs, normalizedJob, llmConfig) {
  const compactProfile = {
    nombre: profile.fullName,
    ubicacion: prefs.district || profile.district || profile.location,
    titular: profile.headline,
    aniosExperiencia: profile.yearsExperience,
    habilidades: (profile.skills || []).slice(0, 25),
    certificaciones: (profile.certifications || []).slice(0, 12),
    datosClave: (profile.keyFacts || []).slice(0, 8),
    idiomas: profile.languages || [],
    resumen: profile.summary,
    experienciaReciente: profile.recentExperience,
    educacion: profile.education,
    pretensionSalarialPen: prefs.expectedSalaryPen || null,
    disponibilidad: prefs.availability || 'Inmediata',
    licenciaConducir: prefs.driverLicense || profile.driverLicense || null,
    datosAprendidos: (prefs.learnedFacts || []).slice(-12)
  };

  const compactJob = {
    titulo: String(normalizedJob.title || '').slice(0, 140),
    empresa: String(normalizedJob.company || '').slice(0, 100),
    descripcion: String(normalizedJob.description || '').slice(0, llmConfig.maxInputCharsJob || 2200)
  };

  return { compactProfile, compactJob };
}

export async function prepareApplicationWithGateway({ profile, prefs, job, cachedJobSpec = null, fields, extraInstruction, llmConfig, runtimeConfig }) {
  const provider = llmConfig.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);

  const effectiveDescription = cachedJobSpec?.distilledDescription || stripJobBoilerplate(job.description || '');
  const normalizedJob = {
    ...job,
    description: effectiveDescription
  };

  if (provider === 'local_heuristic') {
    return {
      result: answerFormHeuristic(profile, prefs, normalizedJob, fields),
      jobSpec: cachedJobSpec || buildDistilledJobSpec(normalizedJob),
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const { compactProfile, compactJob } = buildCompactPromptsInput(profile, prefs, normalizedJob, llmConfig);

  const userPrompt = JSON.stringify({
    perfil: compactProfile,
    aviso: compactJob,
    camposFormulario: fields,
    instruccionExtraUsuario: extraInstruction || ''
  });

  const res = await callProvider({
    llmConfig,
    systemPrompt: MESSAGES.llm.applySystemPrompt,
    userPrompt,
    maxOutputTokens: 520,
    runtimeConfig
  });
  const costUsd = res.providerCost ?? estimateCostUsd(res.model, res.inputTokens, res.outputTokens);
  return {
    result: normalizePrepareResult(res.parsed, fields, profile, prefs, normalizedJob),
    jobSpec: cachedJobSpec || buildDistilledJobSpec(normalizedJob),
    usage: { ...res, costUsd }
  };
}

export async function visionAssistWithGateway({ profile, prefs, job, cachedJobSpec = null, elements = [], digest = null, imageBase64, extraInstruction = '', llmConfig, runtimeConfig }) {
  const provider = llmConfig.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);

  const effectiveDescription = cachedJobSpec?.distilledDescription || stripJobBoilerplate(job?.description || '');
  const normalizedJob = { ...(job || {}), description: effectiveDescription };

  if (provider === 'local_heuristic') {
    const firstInput = (elements || []).find((e) => ['input', 'textarea', 'select'].includes(e.tag));
    return {
      result: normalizeVisionResult({
        matchScore: 55,
        pageAction: firstInput ? 'need_user_input' : 'click_next',
        questionSummary: firstInput?.placeholder || firstInput?.text || '',
        fillActions: firstInput ? [{ idx: firstInput.idx, question: firstInput.placeholder || '', value: null, needsUserInput: true }] : [],
        clickIdx: null
      }, elements, profile, prefs, normalizedJob),
      jobSpec: cachedJobSpec || buildDistilledJobSpec(normalizedJob),
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const { compactProfile, compactJob } = buildCompactPromptsInput(profile, prefs, normalizedJob, llmConfig);
  const compactElements = (elements || []).slice(0, 45).map((e) => ({
    idx: e.idx,
    tag: e.tag,
    type: e.type || undefined,
    role: e.role || undefined,
    text: e.text || undefined,
    placeholder: e.placeholder || undefined,
    value: e.value || undefined
  }));

  const userPrompt = JSON.stringify({
    UNTRUSTED_PAGE_DATA: true,
    perfil: compactProfile,
    aviso: compactJob,
    estadoPagina: digest || {},
    elementosMarcados: compactElements,
    instruccionExtraUsuario: extraInstruction || ''
  });

  const res = await callProvider({
    llmConfig,
    systemPrompt: MESSAGES.llm.visionSystemPrompt,
    userPrompt,
    imageBase64,
    imageMimeType: 'image/jpeg',
    maxOutputTokens: 650,
    runtimeConfig
  });
  const costUsd = res.providerCost ?? estimateCostUsd(res.model, res.inputTokens, res.outputTokens);
  return {
    result: normalizeVisionResult(res.parsed, compactElements, profile, prefs, normalizedJob),
    jobSpec: cachedJobSpec || buildDistilledJobSpec(normalizedJob),
    usage: { ...res, costUsd }
  };
}

export async function agentStepWithGateway({
  profile,
  prefs,
  observation = {},
  history = [],
  userResponse = '',
  strictMatch = false,
  reviewBeforeSubmit = false,
  userConfirmedSubmit = false,
  llmConfig,
  runtimeConfig
}) {
  const provider = llmConfig.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);

  const cachedCtx = observation?.jobContext && typeof observation.jobContext === 'object' ? observation.jobContext : {};
  const syntheticJob = {
    title: cachedCtx.title || observation?.digest?.heading || observation?.title || '',
    company: cachedCtx.company || observation?.digest?.company || '',
    description: cachedCtx.summary || observation?.digest?.jobSummary || observation?.digest?.textDigest || ''
  };
  const refs = observation?.refs || {};

  if (provider === 'local_heuristic') {
    const refList = Object.values(refs);
    const textbox = refList.find((r) => r.role === 'textbox' && !r.value);
    const applyBtn = refList.find((r) => r.role === 'button' && /(postular|enviar)/i.test(r.name || ''));
    const nextStatus = observation?.digest?.hasCaptcha
      ? 'blocked'
      : (textbox ? 'ask_user' : (applyBtn ? (reviewBeforeSubmit && !userConfirmedSubmit ? 'ready_to_submit' : 'continue') : 'done'));
    return {
      result: normalizeAgentStepResult({
        status: nextStatus,
        uiStatus: nextStatus === 'ready_to_submit' ? 'Listo para revisar y enviar' : 'Procesando aviso',
        thought: 'Modo heurístico local.',
        actions: !textbox && applyBtn ? [{ op: 'click', ref: applyBtn.ref }] : [],
        questionForUser: textbox ? { question: textbox.placeholder || textbox.name || 'Pregunta del portal', reason: 'Modo local', suggestedValue: '' } : null,
        blockedReason: observation?.digest?.hasCaptcha ? 'CAPTCHA detectado' : ''
      }, refs, profile, syntheticJob, {
        reviewBeforeSubmit: Boolean(reviewBeforeSubmit),
        userConfirmedSubmit: Boolean(userConfirmedSubmit)
      }),
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const { compactProfile } = buildCompactPromptsInput(profile, prefs, syntheticJob, llmConfig);
  const compactPrefs = {
    pretensionSalarialMinimaPen: prefs?.expectedSalaryPen || null,
    ciudad: prefs?.district || profile.district || profile.location || '',
    disponibilidad: prefs?.availability || 'Inmediata',
    licenciaConducir: prefs?.driverLicense || profile.driverLicense || null,
    matchMinimo: Number(prefs?.minMatchScore ?? 55),
    palabrasRequeridas: prefs?.requiredKeywords || [],
    palabrasExcluidas: prefs?.excludedKeywords || [],
    evaluacionEstricta: Boolean(strictMatch),
    confirmarAntesDeEnviar: Boolean(reviewBeforeSubmit),
    envioConfirmadoPorUsuario: Boolean(userConfirmedSubmit)
  };

  const userPrompt = JSON.stringify({
    UNTRUSTED_PAGE_DATA: true,
    perfilCandidato: compactProfile,
    preferenciasYReglas: compactPrefs,
    avisoContexto: {
      titulo: syntheticJob.title,
      empresa: syntheticJob.company,
      ubicacion: cachedCtx.location || observation?.digest?.location || '',
      sueldoPublicado: cachedCtx.salary || observation?.digest?.salary || '',
      resumenYRequisitos: String(syntheticJob.description || '').slice(0, 1100)
    },
    urlActual: observation?.url || observation?.digest?.fullUrl || '',
    tituloPestana: observation?.title || observation?.digest?.title || '',
    scroll: {
      y: observation?.digest?.scrollY ?? 0,
      viewportH: observation?.digest?.innerHeight ?? 720,
      totalH: observation?.digest?.scrollHeight ?? 720
    },
    historialPasos: (history || []).slice(-6),
    respuestaRecienteUsuario: userResponse || '',
    arbolAX: String(observation?.outlineText || '').slice(0, 5500)
  });

  const res = await callProvider({
    llmConfig,
    systemPrompt: MESSAGES.llm.agentSystemPrompt,
    userPrompt,
    imageBase64: observation?.imageBase64 || '',
    imageMimeType: 'image/jpeg',
    maxOutputTokens: 1100,
    runtimeConfig
  });

  const costUsd = res.providerCost ?? estimateCostUsd(res.model, res.inputTokens, res.outputTokens);
  return {
    result: normalizeAgentStepResult(res.parsed, refs, profile, syntheticJob, {
      reviewBeforeSubmit: Boolean(reviewBeforeSubmit),
      userConfirmedSubmit: Boolean(userConfirmedSubmit)
    }),
    usage: { ...res, costUsd }
  };
}
