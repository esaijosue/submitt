import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MESSAGES } from './constants/messages.es.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

let envLoaded = false;

export function loadEnvFile(envPath = path.join(__dirname, '.env')) {
  if (envLoaded || !fs.existsSync(envPath)) {
    envLoaded = true;
    return;
  }
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
  envLoaded = true;
}

function parsePositiveNumber(rawValue, fallback) {
  const parsed = Number(rawValue);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseCsvList(rawValue) {
  return String(rawValue || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCorsOrigins(appUrl, extraOriginsRaw) {
  const origins = new Set();
  try {
    const u = new URL(appUrl);
    origins.add(u.origin);
    if (u.hostname === 'localhost') {
      origins.add(`${u.protocol}//127.0.0.1${u.port ? `:${u.port}` : ''}`);
    } else if (u.hostname === '127.0.0.1') {
      origins.add(`${u.protocol}//localhost${u.port ? `:${u.port}` : ''}`);
    }
  } catch {
    origins.add('http://localhost:6200');
  }

  for (const extra of parseCsvList(extraOriginsRaw)) {
    origins.add(extra);
  }
  return [...origins];
}

export function getRuntimeConfig() {
  loadEnvFile();

  const port = parsePositiveNumber(process.env.PORT, 6200);
  const appUrl = (process.env.APP_URL || `http://localhost:${port}`).replace(/\/$/, '');
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24)) {
    throw new Error(MESSAGES.server.jwtSecretRequired);
  }

  return {
    port,
    appUrl,
    isProd,
    enableAgentTrace: process.env.DEBUG_AGENT_TRACE === '1',
    pgPoolMax: parsePositiveNumber(process.env.PG_POOL_MAX, 20),
    trustProxy: process.env.TRUST_PROXY === '1',
    allowedExtensionIds: parseCsvList(process.env.ALLOWED_EXTENSION_IDS),
    databaseUrl: process.env.DATABASE_URL || '',
    dataDir: process.env.SUBMITT_DATA_DIR || path.join(__dirname, 'data'),
    jwtSecret: process.env.JWT_SECRET || DEV_EPHEMERAL_SECRET,
    tokenTtlMs: 7 * 24 * 60 * 60 * 1000,
    usdToPen: parsePositiveNumber(process.env.USD_TO_PEN, 3.75),
    corsOrigins: buildCorsOrigins(appUrl, process.env.CORS_ORIGINS),
    maxJsonBodyBytes: 8 * 1024 * 1024,
    maxPdfBytes: 5 * 1024 * 1024,
    externalTimeoutMs: parsePositiveNumber(process.env.EXTERNAL_TIMEOUT_MS, 30000),
    pdftotextPath: process.env.PDFTOTEXT_PATH || '',
    mercadopago: {
      publicKey: String(process.env.MP_PUBLIC_KEY || '').trim(),
      accessToken: String(process.env.MP_ACCESS_TOKEN || '').trim(),
      webhookSecret: String(process.env.MP_WEBHOOK_SECRET || '').trim()
    },
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || ''
    },
    gaMeasurementId: String(process.env.GA_MEASUREMENT_ID || '').trim(),
    email: {
      provider: String(process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase(),
      resendApiKey: String(process.env.RESEND_API_KEY || '').trim(),
      publicOrigin: String(process.env.EMAIL_PUBLIC_ORIGIN || '').trim(),
      fromDefault: String(process.env.EMAIL_FROM_DEFAULT || process.env.SMTP_FROM || '').trim(),
      fromMarketing: String(process.env.EMAIL_FROM_MARKETING || '').trim(),
      fromTransactional: String(process.env.EMAIL_FROM_TRANSACTIONAL || '').trim(),
      replyTo: String(process.env.EMAIL_REPLY_TO || process.env.EMAIL_FROM_CONTACT || 'hola@submittcv.com').trim(),
      smtp: {
        host: String(process.env.SMTP_HOST || '').trim(),
        port: parsePositiveNumber(process.env.SMTP_PORT, 587),
        user: String(process.env.SMTP_USER || '').trim(),
        pass: String(process.env.SMTP_PASSWORD || process.env.SMTP_PASS || ''),
        allowInsecureTls: process.env.SMTP_ALLOW_INSECURE_TLS === 'true' && !isProd
      }
    },
    marketing: {
      cronSecret: String(process.env.CRON_SECRET || '').trim(),
      schedulerIntervalMs: Number.isFinite(Number(process.env.MARKETING_SCHEDULER_INTERVAL_MS))
        ? Math.max(0, Math.trunc(Number(process.env.MARKETING_SCHEDULER_INTERVAL_MS)))
        : 0
    },
    adminBootstrap: {
      email: process.env.ADMIN_EMAIL ? process.env.ADMIN_EMAIL.trim().toLowerCase() : '',
      password: process.env.ADMIN_PASSWORD || ''
    },
    llmDefaults: {
      provider: process.env.LLM_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'openrouter'),
      model: process.env.LLM_MODEL || (process.env.GEMINI_API_KEY ? 'gemini-3.5-flash' : 'google/gemini-2.5-flash-lite'),
      baseUrl: process.env.CUSTOM_LLM_BASE_URL || '',
      maxInputCharsJob: parsePositiveNumber(process.env.LLM_MAX_INPUT_CHARS_JOB, 3500),
      temperature: 0.2
    },
    apiKeys: {
      openrouter: process.env.OPENROUTER_API_KEY || '',
      gemini: process.env.GEMINI_API_KEY || '',
      anthropic: process.env.ANTHROPIC_API_KEY || '',
      openai: process.env.OPENAI_API_KEY || '',
      openai_compatible: process.env.CUSTOM_LLM_API_KEY || ''
    },
    rateLimits: {
      authPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_AUTH_PER_MIN, 30),
      registerDailyPerIp: parsePositiveNumber(process.env.RATE_LIMIT_REGISTER_DAILY_IP, 3),
      cvUploadPerHour: parsePositiveNumber(process.env.RATE_LIMIT_CV_PER_HOUR, 6),
      applyPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_APPLY_PER_MIN, 25),
      checkoutPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_CHECKOUT_PER_MIN, 15),
      telemetryPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_TELEMETRY_PER_MIN, 40)
    },
    defaultPreferences: {
      expectedSalaryPen: null,
      requirePublishedSalary: false,
      district: '',
      availability: 'Inmediata',
      driverLicense: null,
      excludedKeywords: ['prácticas', 'practicante', 'ad honorem', 'trainee', 'training'],
      requiredKeywords: [],
      minMatchScore: 55
    }
  };
}
