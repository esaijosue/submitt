import { ALLOWED_LLM_PROVIDERS, MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';

const MODEL_RATES_USD_PER_1M = {
  'google/gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'google/gemini-3.5-flash': { input: 1.50, output: 9.00 },
  'google/gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
  'google/gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
  'google/gemini-2.5-flash': { input: 0.30, output: 2.50 },
  'openai/gpt-4o-mini': { input: 0.15, output: 0.60 },
  'deepseek/deepseek-v4.1-flash': { input: 0.09, output: 0.20 },
  'deepseek/deepseek-v4.1-flash:floor': { input: 0.05, output: 0.18 },
  'anthropic/claude-3-5-haiku': { input: 0.80, output: 4.00 },
  'gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'gemini-3.5-flash': { input: 1.50, output: 9.00 },
  'gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
  'gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
  'gemini-2.5-flash': { input: 0.30, output: 2.50 },
  'claude-haiku-4-5-20251001': { input: 0.80, output: 4.00 },
  'claude-3-5-haiku-latest': { input: 0.80, output: 4.00 },
  'gpt-4o-mini': { input: 0.15, output: 0.60 },
  'deepseek-chat': { input: 0.14, output: 0.28 },
  'local_heuristic': { input: 0, output: 0 }
};

export function estimateCostUsd(model, inputTokens, outputTokens, cachedTokens = 0) {
  const rate = MODEL_RATES_USD_PER_1M[model] || { input: 0.15, output: 0.60 };
  const safeInput = Math.max(0, Number(inputTokens || 0));
  const safeCached = Math.max(0, Math.min(safeInput, Number(cachedTokens || 0)));
  const uncachedInput = Math.max(0, safeInput - safeCached);
  const cacheRate = /^gemini-(?:[3-9]|2\.5)|^google\/gemini-(?:[3-9]|2\.5)/i.test(String(model || '')) ? rate.input * 0.1 : rate.input;
  const cost =
    (uncachedInput / 1_000_000) * rate.input +
    (safeCached / 1_000_000) * cacheRate +
    (Math.max(0, Number(outputTokens || 0)) / 1_000_000) * rate.output;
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
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // Fall through to 422
      }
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
      if (!res.ok) {
        if (attempt === 1 && (res.status === 429 || res.status >= 500)) {
          await new Promise((r) => setTimeout(r, res.status === 429 ? 900 : 500));
          continue;
        }
        let errMessage = '';
        if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403) {
          try {
            const errJson = raw ? JSON.parse(raw) : {};
            errMessage = String(errJson.error?.message || '').slice(0, 160);
          } catch {
            errMessage = '';
          }
        }
        throw httpError.unprocessable(errMessage || MESSAGES.llm.providerHttpError(label, res.status));
      }
      let data = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        throw httpError.unprocessable(MESSAGES.llm.providerInvalidResponse(label, res.status));
      }
      return data;
    } catch (err) {
      lastErr = err;
      const isTransientNet = err?.name === 'TypeError'
        || err?.name === 'TimeoutError'
        || /fetch failed|ECONNRESET|ETIMEDOUT|TimeoutError/i.test(String(err?.message || ''));
      if (attempt === 1 && isTransientNet) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function cleanApiKey(raw) {
  return String(raw || '').trim().replace(/^["']|["']$/g, '').trim();
}

function resolveApiKey(provider, config) {
  if (config?.apiKeys?.[provider]) return cleanApiKey(config.apiKeys[provider]);
  const envMap = {
    openrouter: 'OPENROUTER_API_KEY',
    gemini: 'GEMINI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    openai: 'OPENAI_API_KEY',
    openai_compatible: 'CUSTOM_LLM_API_KEY'
  };
  const keyName = envMap[provider];
  return keyName ? cleanApiKey(process.env[keyName] || '') : '';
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

    const text = String(data.choices?.[0]?.message?.content || '').trim();
    if (!text) {
      throw httpError.unprocessable(MESSAGES.llm.invalidJsonResponse);
    }
    return {
      parsed: safeJsonParse(text),
      inputTokens: data.usage?.prompt_tokens || estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.completion_tokens || estimateTokens(text),
      providerCost: typeof data.usage?.cost === 'number' ? data.usage.cost : null
    };
  },

  async gemini({ model, llmConfig, systemPrompt, staticUserPrompt = '', userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 700, timeoutMs, apiKey }) {
    if (!apiKey) throw httpError.badRequest(MESSAGES.llm.missingApiKey('GEMINI_API_KEY'));
    const parts = [];
    if (staticUserPrompt) {
      parts.push({ text: staticUserPrompt });
    }
    if (userPrompt) {
      parts.push({ text: userPrompt });
    }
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
    const text = candidateParts.filter((p) => !p?.thought).map((p) => p?.text || '').join('').trim();
    if (!text) {
      throw httpError.unprocessable(MESSAGES.llm.invalidJsonResponse);
    }
    const metaUsage = data.usageMetadata || {};
    const cachedTokens = Number(metaUsage.cachedContentTokenCount || 0);
    const outTokens = (metaUsage.candidatesTokenCount || 0) + (metaUsage.thoughtsTokenCount || 0);
    return {
      parsed: safeJsonParse(text),
      inputTokens: metaUsage.promptTokenCount || estimateTokens(`${systemPrompt}${staticUserPrompt}${userPrompt}` + (imageBase64 ? 1100 : 0)),
      cachedTokens,
      outputTokens: outTokens || estimateTokens(text)
    };
  },

  async anthropic({ model, llmConfig, systemPrompt, userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 2048, timeoutMs, apiKey }) {
    if (!apiKey) throw httpError.badRequest(MESSAGES.llm.missingApiKey('ANTHROPIC_API_KEY'));
    const content = [];
    if (pdfBase64) {
      content.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 }
      });
    }
    if (imageBase64) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: imageMimeType, data: imageBase64 }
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
        max_tokens: maxOutputTokens,
        temperature: llmConfig.temperature ?? 0.2,
        system: systemPrompt,
        messages: [{ role: 'user', content }]
      },
      'Anthropic',
      timeoutMs
    );

    const text = (data.content?.map((c) => c.text || '').join('') || '').trim();
    if (!text) {
      throw httpError.unprocessable(MESSAGES.llm.invalidJsonResponse);
    }
    return {
      parsed: safeJsonParse(text),
      inputTokens: data.usage?.input_tokens || estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.output_tokens || estimateTokens(text)
    };
  },

  async openaiCompatible({ provider, model, llmConfig, systemPrompt, userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 700, timeoutMs, runtimeConfig, apiKey }) {
    if (pdfBase64) {
      throw httpError.unprocessable(MESSAGES.llm.multimodalUnsupported(provider));
    }
    const isCustom = provider === 'openai_compatible';
    const resolvedKey = apiKey || (isCustom ? 'local' : '');
    const rawBaseUrl = (
      isCustom
        ? (llmConfig.baseUrl || runtimeConfig?.llmDefaults?.baseUrl || process.env.CUSTOM_LLM_BASE_URL || '')
        : 'https://api.openai.com/v1'
    ).replace(/\/$/, '');

    if (!resolvedKey && !isCustom) throw httpError.badRequest(MESSAGES.llm.missingApiKey('OPENAI_API_KEY'));
    if (isCustom && !rawBaseUrl) throw httpError.badRequest(MESSAGES.llm.missingCustomBaseUrl);

    let parsedBase;
    try {
      parsedBase = new URL(rawBaseUrl);
    } catch {
      throw httpError.badRequest(MESSAGES.admin.invalidBaseUrl);
    }
    if (!['https:', 'http:'].includes(parsedBase.protocol) || parsedBase.hostname === '169.254.169.254') {
      throw httpError.badRequest(MESSAGES.admin.invalidBaseUrl);
    }
    const baseUrl = rawBaseUrl;

    const userContent = imageBase64
      ? [
          { type: 'text', text: userPrompt },
          { type: 'image_url', image_url: { url: `data:${imageMimeType};base64,${imageBase64}` } }
        ]
      : userPrompt;

    const data = await postJsonWithTimeout(
      `${baseUrl}/chat/completions`,
      { Authorization: `Bearer ${resolvedKey}` },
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
      'OpenAI-compatible',
      timeoutMs
    );

    const text = String(data.choices?.[0]?.message?.content || '').trim();
    if (!text) {
      throw httpError.unprocessable(MESSAGES.llm.invalidJsonResponse);
    }
    return {
      parsed: safeJsonParse(text),
      inputTokens: data.usage?.prompt_tokens || estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.completion_tokens || estimateTokens(text)
    };
  }
};

export function assertValidProvider(provider, runtimeConfig) {
  const isProd = runtimeConfig ? runtimeConfig.isProd : process.env.NODE_ENV === 'production';
  if (!ALLOWED_LLM_PROVIDERS.includes(provider)) {
    throw httpError.badRequest(MESSAGES.llm.unsupportedProvider(provider));
  }
  if (provider === 'local_heuristic' && isProd) {
    throw httpError.badRequest(MESSAGES.llm.heuristicDisabledProd);
  }
}

export function mapFallbackTarget(provider, model) {
  const safeModel = String(model || '');
  if (!safeModel) return null;
  if (provider === 'gemini') {
    const orModel = safeModel.includes('/') ? safeModel : `google/${safeModel}`;
    return { provider: 'openrouter', model: orModel };
  }
  if (provider === 'openrouter' && safeModel.startsWith('google/')) {
    return { provider: 'gemini', model: safeModel.slice('google/'.length) };
  }
  return null;
}

export async function callProvider({ llmConfig = {}, systemPrompt, staticUserPrompt = '', userPrompt, pdfBase64, imageBase64, imageMimeType = 'image/jpeg', maxOutputTokens = 700, runtimeConfig }) {
  const cfg = llmConfig || {};
  const provider = cfg.provider || 'openrouter';
  const model = cfg.model || 'google/gemini-2.5-flash-lite';
  assertValidProvider(provider, runtimeConfig);

  const runSingle = async (targetProvider, targetModel) => {
    const handler = targetProvider === 'openai' || targetProvider === 'openai_compatible'
      ? PROVIDER_HANDLERS.openaiCompatible
      : PROVIDER_HANDLERS[targetProvider];
    const combinedPrompt = staticUserPrompt ? `${staticUserPrompt}\n${userPrompt || ''}`.trim() : userPrompt;

    const out = await handler({
      provider: targetProvider,
      model: targetModel,
      llmConfig: cfg,
      systemPrompt,
      staticUserPrompt: targetProvider === 'gemini' ? staticUserPrompt : '',
      userPrompt: targetProvider === 'gemini' ? userPrompt : combinedPrompt,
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
    console.error('[LLM] Fallo proveedor primario:', provider, model, primaryErr?.message || primaryErr);
    const fallback = mapFallbackTarget(provider, model);
    if (!fallback || !resolveApiKey(fallback.provider, runtimeConfig)) {
      throw primaryErr;
    }
    try {
      return await runSingle(fallback.provider, fallback.model);
    } catch (fallbackErr) {
      console.error('[LLM] Fallo respaldo:', fallback.provider, fallback.model, fallbackErr?.message || fallbackErr);
      throw primaryErr;
    }
  }
}
