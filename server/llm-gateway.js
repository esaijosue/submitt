import { MESSAGES } from './constants/messages.es.js';
import {
  assertValidProvider,
  callProvider,
  estimateCostUsd,
  mapFallbackTarget,
  safeJsonParse
} from './llm/providers.js';
import {
  buildCompactPromptsInput,
  buildDistilledJobSpec,
  stripJobBoilerplate
} from './llm/prompts.js';
import {
  answerFormHeuristic,
  buildSalaryTip,
  normalizeAgentStepResult,
  normalizeParsedProfile,
  normalizePrepareResult,
  normalizeVisionResult,
  parseCvHeuristic,
  sanitizeNumericFieldValue
} from './llm/heuristics.js';

export function clipOutlineHeadTail(text, maxChars = 5500) {
  const src = String(text || '');
  if (src.length <= maxChars) return src;
  const lines = src.split('\n');
  const headBudget = Math.floor(maxChars * 0.78);
  const tailBudget = Math.max(180, maxChars - headBudget - 48);
  const head = [];
  let headLen = 0;
  for (const line of lines) {
    if (headLen + line.length + 1 > headBudget) break;
    head.push(line);
    headLen += line.length + 1;
  }
  const tail = [];
  let tailLen = 0;
  for (let i = lines.length - 1; i >= head.length; i--) {
    const line = lines[i];
    if (tailLen + line.length + 1 > tailBudget) break;
    tail.unshift(line);
    tailLen += line.length + 1;
  }
  const omitted = Math.max(0, lines.length - head.length - tail.length);
  if (omitted === 0) return src.slice(0, maxChars);
  return [...head, `... (${omitted} líneas intermedias omitidas) ...`, ...tail].join('\n').slice(0, maxChars);
}

export {
  buildDistilledJobSpec,
  buildSalaryTip,
  estimateCostUsd,
  mapFallbackTarget,
  normalizeAgentStepResult,
  normalizeVisionResult,
  safeJsonParse,
  sanitizeNumericFieldValue,
  stripJobBoilerplate
};

export async function mergeProfileWithPortalGateway({ existingProfile = {}, existingPrefs = {}, portalName = '', portalText = '', llmConfig = {}, runtimeConfig }) {
  const cfg = llmConfig || {};
  const provider = cfg.provider || 'openrouter';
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
    llmConfig: cfg,
    systemPrompt: MESSAGES.llm.mergePortalSystemPrompt,
    userPrompt: JSON.stringify({
      UNTRUSTED_PAGE_DATA: true,
      ...(JSON.parse(MESSAGES.llm.mergePortalPrompt(existingProfile, portalName, cleanText)))
    }),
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

export async function parseCvWithGateway({ rawText, pdfBase64, llmConfig = {}, runtimeConfig }) {
  const cfg = llmConfig || {};
  const provider = cfg.provider || 'openrouter';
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
    llmConfig: cfg,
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

export async function prepareApplicationWithGateway({ profile = {}, prefs = {}, job = {}, cachedJobSpec = null, fields = [], extraInstruction = '', llmConfig = {}, runtimeConfig }) {
  const cfg = llmConfig || {};
  const provider = cfg.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);

  const effectiveDescription = cachedJobSpec?.distilledDescription || stripJobBoilerplate(job?.description || '');
  const normalizedJob = {
    ...(job || {}),
    description: effectiveDescription
  };

  if (provider === 'local_heuristic') {
    return {
      result: answerFormHeuristic(profile, prefs, normalizedJob, fields),
      jobSpec: cachedJobSpec || buildDistilledJobSpec(normalizedJob),
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const { compactProfile, compactJob } = buildCompactPromptsInput(profile, prefs, normalizedJob, cfg);
  const compactFields = (Array.isArray(fields) ? fields : []).slice(0, 35).map((f) => ({
    id: String(f?.id || '').slice(0, 80),
    type: String(f?.type || 'text').slice(0, 30),
    label: String(f?.label || '').slice(0, 220),
    placeholder: String(f?.placeholder || '').slice(0, 120),
    ...(Array.isArray(f?.options) ? { options: f.options.slice(0, 25) } : {})
  }));

  const userPrompt = JSON.stringify({
    UNTRUSTED_PAGE_DATA: true,
    perfil: compactProfile,
    aviso: compactJob,
    camposFormulario: compactFields,
    instruccionExtraUsuario: String(extraInstruction || '').slice(0, 400)
  });

  const res = await callProvider({
    llmConfig: cfg,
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

export async function visionAssistWithGateway({ profile = {}, prefs = {}, job = {}, cachedJobSpec = null, elements = [], digest = null, imageBase64, extraInstruction = '', llmConfig = {}, runtimeConfig }) {
  const cfg = llmConfig || {};
  const provider = cfg.provider || 'openrouter';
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

  const { compactProfile, compactJob } = buildCompactPromptsInput(profile, prefs, normalizedJob, cfg);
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
    llmConfig: cfg,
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
  profile = {},
  prefs = {},
  observation = {},
  history = [],
  userResponse = '',
  strictMatch = false,
  reviewBeforeSubmit = false,
  userConfirmedSubmit = false,
  llmConfig = {},
  runtimeConfig
}) {
  const cfg = llmConfig || {};
  const provider = cfg.provider || 'openrouter';
  assertValidProvider(provider, runtimeConfig);

  const cachedCtx = observation?.jobContext && typeof observation.jobContext === 'object' ? observation.jobContext : {};
  const syntheticJob = {
    title: cachedCtx.title || observation?.digest?.heading || observation?.title || '',
    company: cachedCtx.company || observation?.digest?.company || '',
    description: cachedCtx.summary || observation?.digest?.jobSummary || observation?.digest?.textDigest || ''
  };
  const refs = observation?.refs || {};

  if (provider === 'local_heuristic') {
    const hCopy = MESSAGES.llm.heuristic;
    const refList = Object.values(refs);
    const textbox = refList.find((r) => r.role === 'textbox' && !r.value);
    const applyBtn = refList.find((r) => r.role === 'button' && /(postular|enviar)/i.test(r.name || ''));
    const nextStatus = observation?.digest?.hasCaptcha
      ? 'blocked'
      : (textbox ? 'ask_user' : (applyBtn ? (reviewBeforeSubmit && !userConfirmedSubmit ? 'ready_to_submit' : 'continue') : 'done'));
    return {
      result: normalizeAgentStepResult({
        status: nextStatus,
        uiStatus: nextStatus === 'ready_to_submit' ? hCopy.agentReadyToSubmitStatus : hCopy.agentProcessingStatus,
        thought: hCopy.agentLocalThought,
        actions: !textbox && applyBtn ? [{ op: 'click', ref: applyBtn.ref }] : [],
        questionForUser: textbox
          ? { question: textbox.placeholder || textbox.name || hCopy.agentQuestionFallback, reason: hCopy.agentLocalReason, suggestedValue: '' }
          : null,
        blockedReason: observation?.digest?.hasCaptcha ? hCopy.agentCaptchaBlocked : ''
      }, refs, profile, syntheticJob, {
        reviewBeforeSubmit: Boolean(reviewBeforeSubmit),
        userConfirmedSubmit: Boolean(userConfirmedSubmit)
      }),
      usage: { provider: 'local_heuristic', model: 'local_heuristic', inputTokens: 0, outputTokens: 0, costUsd: 0 }
    };
  }

  const isFirstStep = !Array.isArray(history) || history.length === 0;
  const compactHistory = (Array.isArray(history) ? history : []).slice(-5).map((h) => {
    if (!h || typeof h !== 'object') return h;
    const { thought: _omittedThought, ...rest } = h;
    return rest;
  });

  const { compactProfile } = buildCompactPromptsInput(profile, prefs, syntheticJob, cfg);
  const { datosAprendidos, ...staticProfile } = compactProfile;
  const staticUserPrompt = JSON.stringify({
    UNTRUSTED_PAGE_DATA: true,
    perfilCandidato: staticProfile,
    preferenciasYReglas: {
      pretensionSalarialMinimaPen: prefs?.expectedSalaryPen || null,
      ciudad: prefs?.district || profile.district || profile.location || '',
      disponibilidad: prefs?.availability || MESSAGES.profile.defaultAvailability,
      licenciaConducir: prefs?.driverLicense || profile.driverLicense || null,
      matchMinimo: Number(prefs?.minMatchScore ?? 55),
      palabrasRequeridas: prefs?.requiredKeywords || [],
      palabrasExcluidas: prefs?.excludedKeywords || [],
      evaluacionEstricta: Boolean(strictMatch),
      confirmarAntesDeEnviar: Boolean(reviewBeforeSubmit)
    },
    avisoContexto: {
      titulo: syntheticJob.title,
      empresa: syntheticJob.company,
      ubicacion: cachedCtx.location || observation?.digest?.location || '',
      salarioPublicado: cachedCtx.salary || observation?.digest?.salary || '',
      resumenYRequisitos: String(syntheticJob.description || '').slice(0, isFirstStep ? 1100 : 420)
    }
  });

  const userPrompt = JSON.stringify({
    paso: (Array.isArray(history) ? history.length : 0) + 1,
    datosAprendidos,
    envioConfirmadoPorUsuario: Boolean(userConfirmedSubmit),
    urlActual: observation?.url || observation?.digest?.fullUrl || '',
    tituloPestana: observation?.title || observation?.digest?.title || '',
    scroll: {
      y: observation?.digest?.scrollY ?? 0,
      viewportH: observation?.digest?.innerHeight ?? 720,
      totalH: observation?.digest?.scrollHeight ?? 720
    },
    historialPasos: compactHistory,
    respuestaRecienteUsuario: userResponse || '',
    arbolAX: clipOutlineHeadTail(observation?.outlineText || '', 5500)
  });

  const res = await callProvider({
    llmConfig: cfg,
    systemPrompt: MESSAGES.llm.agentSystemPrompt,
    staticUserPrompt,
    userPrompt,
    imageBase64: observation?.imageBase64 || '',
    imageMimeType: 'image/jpeg',
    maxOutputTokens: 1100,
    runtimeConfig
  });

  const costUsd = res.providerCost ?? estimateCostUsd(res.model, res.inputTokens, res.outputTokens, res.cachedTokens || 0);
  return {
    result: normalizeAgentStepResult(res.parsed, refs, profile, syntheticJob, {
      reviewBeforeSubmit: Boolean(reviewBeforeSubmit),
      userConfirmedSubmit: Boolean(userConfirmedSubmit)
    }),
    usage: { ...res, costUsd }
  };
}
