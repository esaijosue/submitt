import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'submitt-test-'));
process.env.SUBMITT_DATA_DIR = tmpDataDir;
process.env.NODE_ENV = 'development';
process.env.LLM_PROVIDER = 'local_heuristic';
process.env.LLM_MODEL = 'local_heuristic';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
process.env.GA_MEASUREMENT_ID = '';
process.env.MP_PUBLIC_KEY = '';
process.env.MP_ACCESS_TOKEN = '';
process.env.MP_WEBHOOK_SECRET = '';
process.env.EMAIL_PROVIDER = 'disabled';
process.env.CRON_SECRET = 'cron-test-secret-123456';
delete process.env.DATABASE_URL;

const { createAppServer } = await import('../server/server.js');
const { timingSafeEqualHex, signEmailVerifyToken, verifyEmailVerifyToken } = await import('../server/auth/jwt.js');
const { signOAuthState, verifyOAuthState } = await import('../server/auth/google-oauth.js');
const { makePasswordHash, verifyPassword } = await import('../server/auth/password.js');
const { canonicalizeEmail, isDisposableEmail } = await import('../server/auth/email-guard.js');
const { buildCompactPromptsInput } = await import('../server/llm/prompts.js');
const { buildPrepareCacheKey, normalizeOfferUrl } = await import('../server/routes/apply.routes.js');
const { estimateCostUsd } = await import('../server/llm/providers.js');
const { safeJsonParse, sanitizeNumericFieldValue, buildSalaryTip, mapFallbackTarget, stripJobBoilerplate, normalizeVisionResult, normalizeAgentStepResult } = await import('../server/llm-gateway.js');
const { parseCvHeuristic, parseIntegerDigitsPreservingDecimals } = await import('../server/llm/heuristics.js');
const { DEFAULT_PORTAL_VERSION, mergePortalConfigDefaults, resolveExpiredCycle } = await import('../server/db/defaults.js');
const { buildCleanAtsCvPdfBuffer } = await import('../server/cv-ats.js');
const { extractTextFromPdfBase64 } = await import('../server/pdf-parser.js');
const { getClientIp } = await import('../server/http/rate-limit.js');
const { escapeHtml, extractMaxOfferedSalaryPen, evaluateJobLocalFilters, normalizePortalSearchUrl } = await import('../extension/shared/dom-utils.js');
const { computeStepCooldownMs, evaluateSafetyGate, pruneSkippedMap } = await import('../extension/shared/anti-ban.js');
const { runAgentJobLoop } = await import('../extension/shared/agent-core.js');
const { classifyUserLifecycleState, LIFECYCLE_SEQUENCES } = await import('../server/marketing/sequences.js');
const { renderLifecycleTemplate, renderCustomBroadcastEmail } = await import('../server/marketing/templates.js');
const { resolveEmailPublicOrigin } = await import('../server/marketing/origin.js');
const { createOpenTrackingUrl, createClickTrackingUrl, verifyTrackingToken } = await import('../server/marketing/tracking.js');
const { resolveFromAddress, sendEmail, setEmailTransportOverride, stripCrlf } = await import('../server/email/mailer.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'vendor' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      out.push(full);
    }
  }
  return out;
}

// 1. Validar manifest.json, iconos y scope seguro de web_accessible_resources
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.short_name, 'Submitt');
assert.ok(manifest.name.startsWith('Submitt'));
assert.ok(manifest.description.length <= 132, 'La descripción no debe superar 132 caracteres para Chrome Web Store');
assert.ok(manifest.permissions.includes('sidePanel'));
assert.ok(manifest.permissions.includes('alarms'));
for (const size of ['16', '32', '48', '128']) {
  assert.ok(fs.existsSync(path.join(ROOT, 'extension', manifest.icons[size])), `Falta icono ${size}`);
}
const warMatches = manifest.web_accessible_resources?.[0]?.matches || [];
assert.ok(!warMatches.includes('<all_urls>'), 'web_accessible_resources no debe exponer <all_urls>');
assert.ok(manifest.host_permissions.includes('https://submittcv.com/*'));
assert.ok(!manifest.host_permissions.some((u) => u.includes('localhost') || u.includes('127.0.0.1')));

// 2. Validar sintaxis JS de todos los archivos del proyecto automáticamente
const allJsFiles = [
  ...collectJsFiles(path.join(ROOT, 'server')),
  ...collectJsFiles(path.join(ROOT, 'web')),
  ...collectJsFiles(path.join(ROOT, 'extension')),
  ...collectJsFiles(path.join(ROOT, 'tests'))
];
for (const filePath of allJsFiles) {
  execFileSync(process.execPath, ['--check', filePath]);
}
console.log(`✓ Sintaxis JS (${allJsFiles.length} archivos) y Manifest V3 validados`);

// 3. Pruebas unitarias de utilidades críticas
assert.equal(timingSafeEqualHex('abcd', 'ab'), false);
assert.equal(timingSafeEqualHex('abcd', 'abcd'), true);

const pwHash = await makePasswordHash('clave1234');
assert.equal(await verifyPassword('clave1234', pwHash), true);
assert.equal(await verifyPassword('otra', pwHash), false);
assert.equal(await verifyPassword('clave1234', 'scrypt:malformed'), false);

assert.equal(escapeHtml(`"a'b<c>&`), '&quot;a&#39;b&lt;c&gt;&amp;');
assert.equal(sanitizeNumericFieldValue({ type: 'text', label: 'Pretensión salarial' }, 'S/ 4,500'), '4500');
assert.equal(sanitizeNumericFieldValue({ type: 'text', label: 'Pretensión salarial' }, 'S/ 4,500.00'), '4500');
assert.equal(sanitizeNumericFieldValue({ type: 'text', label: 'Años de experiencia' }, '7 años'), '7');
assert.equal(sanitizeNumericFieldValue({ type: 'textarea', label: 'Sobre ti' }, '7 años'), '7 años');
assert.throws(() => safeJsonParse('prefix {malformed json} suffix'), (err) => err?.status === 422);
assert.ok(buildSalaryTip({ expectedSalaryPen: 4000 }, [{ label: 'Sueldo pretendido' }])?.includes('3480'));
assert.deepEqual(mapFallbackTarget('gemini', 'gemini-2.5-flash-lite'), {
  provider: 'openrouter',
  model: 'google/gemini-2.5-flash-lite'
});
assert.deepEqual(mapFallbackTarget('openrouter', 'google/gemini-2.5-flash-lite'), {
  provider: 'gemini',
  model: 'gemini-2.5-flash-lite'
});
assert.equal(
  stripJobBoilerplate('Buscamos ingeniero HSE. El contenido de este aviso es propiedad del anunciante. Todos los derechos.'),
  'Buscamos ingeniero HSE.'
);
assert.equal(extractMaxOfferedSalaryPen('Planilla S/. 1.130,00 mensual'), 1130);
assert.equal(extractMaxOfferedSalaryPen('Salario S/ 2,200 - S/ 3,800 más bonos'), 3800);
assert.equal(extractMaxOfferedSalaryPen('S/ 4,500 a 5,500 mensual'), 5500);
assert.equal(extractMaxOfferedSalaryPen('Remuneración 4800 soles'), 4800);
assert.equal(extractMaxOfferedSalaryPen('Salario acorde al mercado'), null);
assert.deepEqual(
  evaluateJobLocalFilters('Supervisor SSOMA · S/. 1.130,00', { expectedSalaryPen: 3500, excludedKeywords: ['trainee'] }),
  { skip: true, reason: 'low_salary', offeredPen: 1130, targetSalary: 3500 }
);
assert.equal(
  evaluateJobLocalFilters('Asesor Trainee HSE', { excludedKeywords: ['practicante', 'trainee'] }).reason,
  'excluded'
);
assert.equal(
  evaluateJobLocalFilters('Ejecutivo de Ventas', { requiredKeywords: ['hse', 'ssoma'] }).reason,
  'missing_required'
);
assert.equal(
  evaluateJobLocalFilters('Ingeniero HSE · S/ 3,200', { expectedSalaryPen: 3500, requiredKeywords: ['hse'] }).reason,
  'low_salary'
);
assert.equal(
  evaluateJobLocalFilters('Ingeniero HSE · S/ 4,500 a 5,500', { expectedSalaryPen: 5000, requiredKeywords: ['hse'] }).skip,
  false
);
assert.equal(
  evaluateJobLocalFilters('Supervisor HSE · Salario a convenir', { expectedSalaryPen: 5000 }, { checkMissingSalary: true }).reason,
  'missing_salary'
);
const promptBundle = buildCompactPromptsInput(
  { fullName: 'Ana Pérez', email: 'ana@prueba.pe', phone: '999888777', skills: ['sap'] },
  { expectedSalaryPen: 4500 },
  { title: 'Supervisor HSE', company: 'Andes', description: 'Experiencia HSE' }
);
assert.equal(promptBundle.compactProfile.telefono, '999888777');
assert.equal(promptBundle.compactProfile.correo, 'ana@prueba.pe');

const upgradedPortals = mergePortalConfigDefaults({
  computrabajo: { portal: 'computrabajo', label: 'Computrabajo', enabled: false, version: 1, selectors: { jobCards: 'legacy' } }
});
assert.equal(upgradedPortals.changed, true);
assert.equal(upgradedPortals.merged.computrabajo.version, DEFAULT_PORTAL_VERSION);
assert.equal(upgradedPortals.merged.computrabajo.enabled, false);
assert.ok(upgradedPortals.merged.computrabajo.selectors.applyButton.includes('[data-apply-ac]'));
assert.ok(upgradedPortals.merged.bumeran.selectors.submitButton.includes('#form-preguntas'));

const keyA = buildPrepareCacheKey({
  userId: 'u1',
  jobUrl: 'https://x.test/1',
  fields: [{ id: 'f1', label: 'Sueldo' }],
  extraInstruction: '',
  profileUpdatedAt: '2026-01-01T00:00:00Z',
  preferences: { expectedSalaryPen: 3000 }
});
const keyB = buildPrepareCacheKey({
  userId: 'u1',
  jobUrl: 'https://x.test/1',
  fields: [{ id: 'f1', label: 'Sueldo' }],
  extraInstruction: '',
  profileUpdatedAt: '2026-01-01T00:00:00Z',
  preferences: { expectedSalaryPen: 4500 }
});
assert.notEqual(keyA, keyB, 'cacheKey debe invalidar cuando cambian preferencias');

// Proxy client IP header precedence (ignores spoofable cf-connecting-ip) & Piloto Automático URL sanitizer
assert.equal(
  getClientIp({ headers: { 'cf-connecting-ip': '190.12.1.5', 'x-real-ip': '200.48.10.2', 'x-forwarded-for': '10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } }, { trustProxy: true }),
  '200.48.10.2'
);
assert.equal(
  getClientIp({ headers: { 'cf-connecting-ip': '190.12.1.5', 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } }, { trustProxy: true }),
  '198.51.100.9'
);
assert.equal(
  getClientIp({ headers: { 'cf-connecting-ip': '190.12.1.5' }, socket: { remoteAddress: '127.0.0.1' } }, { trustProxy: true }),
  '127.0.0.1'
);

const verifyTpl = renderLifecycleTemplate('tx_verify_email', {
  fullName: 'Ana',
  email: 'ana@correo.pe',
  verifyUrl: 'https://submittcv.com/cuenta?verify_token=tok123'
});
assert.ok(verifyTpl.html.includes('verify_token=tok123'));
const parsedCtSearch = normalizePortalSearchUrl('https://pe.computrabajo.com/trabajo-de-hse?sal=2#77DA1234');
assert.equal(parsedCtSearch.portal, 'computrabajo');
assert.equal(parsedCtSearch.url, 'https://pe.computrabajo.com/trabajo-de-hse?sal=2');
assert.equal(normalizePortalSearchUrl('https://evil.example.com/jobs'), null);

const oauthState = signOAuthState({ nonce: 'n123', extAuth: true }, 'test-secret-key-1234567890');
const verifiedOAuth = verifyOAuthState(oauthState, 'test-secret-key-1234567890');
assert.equal(verifiedOAuth?.nonce, 'n123');
assert.equal(verifiedOAuth?.extAuth, true);
assert.equal(verifyOAuthState(`${oauthState}x`, 'test-secret-key-1234567890'), null);
const normalCd = computeStepCooldownMs(2, () => 0.5);
assert.equal(normalCd.isWaveRest, false);
assert.ok(normalCd.ms >= 14_000 && normalCd.ms <= 26_000);
const waveCd = computeStepCooldownMs(5, () => 0.5);
assert.equal(waveCd.isWaveRest, true);
assert.ok(waveCd.ms >= 120_000 && waveCd.ms <= 210_000);
assert.equal(evaluateSafetyGate({ blockedUntil: Date.now() + 60_000 }, Date.now()).reason, 'circuit_breaker');
assert.equal(
  evaluateSafetyGate({ appliedTimestamps: Array.from({ length: 12 }, (_, i) => Date.now() - i * 1000) }, Date.now()).reason,
  'hourly_cap'
);
assert.equal(
  Object.keys(pruneSkippedMap({ 'https://a.test/1': Date.now(), 'https://old.test/2': Date.now() - 8 * 86_400_000 }, Date.now())).length,
  1
);
assert.equal(resolveExpiredCycle({ role: 'user', creditsExpiresAt: new Date(Date.now() + 60_000).toISOString() }, { credits: 10, dailyLimit: 10 }), null);
assert.equal(resolveExpiredCycle({ role: 'admin', creditsExpiresAt: new Date(Date.now() - 60_000).toISOString() }, { credits: 10, dailyLimit: 10 }), null);
const expReset = resolveExpiredCycle({ role: 'user', planId: 'pro_150', creditsBalance: 99, creditsExpiresAt: new Date(Date.now() - 1000).toISOString() }, { credits: 10, dailyLimit: 10 });
assert.equal(expReset.planId, 'free');
assert.equal(expReset.creditsBalance, 0, 'Al vencer el ciclo mensual ya no regala créditos gratis');
assert.equal(expReset.dailyLimit, 10);
const { buildCvFingerprint, normalizePhoneTail } = await import('../server/db/defaults.js');
assert.equal(normalizePhoneTail('+51 999 888 777'), '999888777');
assert.equal(normalizePhoneTail('12345'), '');
assert.equal(
  buildCvFingerprint('Ingeniero   Industrial con 7 anos   de experiencia en SSOMA Mineria Peru ' + 'x'.repeat(40)),
  buildCvFingerprint('ingeniero industrial con 7 anos de experiencia en ssoma mineria peru ' + 'X'.repeat(40))
);
assert.equal(canonicalizeEmail('J.uan.Perez+submitt@gmail.com'), 'juanperez@gmail.com');
assert.equal(canonicalizeEmail('ana.test+promo@outlook.com'), 'ana.test@outlook.com');
assert.equal(isDisposableEmail('temp@mailinator.com'), true);
assert.equal(isDisposableEmail('real@gmail.com'), false);
assert.equal(estimateCostUsd('gemini-3.5-flash', 20_000, 1_000, 0), 0.039);
assert.equal(estimateCostUsd('gemini-3.5-flash', 20_000, 1_000, 10_000), 0.0255);
assert.equal(estimateCostUsd('gemini-3.5-flash-lite', 20_000, 1_000, 10_000), 0.0058);

// Email marketing unit tests: lifecycle classifier, sanitization, templates, tracking, mock SMTP wire protocol
const nowRef = new Date('2026-12-05T12:00:00Z');
assert.equal(classifyUserLifecycleState({ planId: 'free', creditsBalance: 3, hasCv: false, applicationsCount: 0, approvedPaymentsCount: 0 }, nowRef), 'REGISTERED_NO_CV');
assert.equal(classifyUserLifecycleState({ planId: 'free', creditsBalance: 3, hasCv: true, applicationsCount: 0, approvedPaymentsCount: 0 }, nowRef), 'CV_READY_INACTIVE');
assert.equal(classifyUserLifecycleState({ planId: 'free', creditsBalance: 2, hasCv: true, applicationsCount: 1, approvedPaymentsCount: 0 }, nowRef), 'FREE_EXPLORING');
assert.equal(classifyUserLifecycleState({ planId: 'free', creditsBalance: 0, hasCv: true, applicationsCount: 3, approvedPaymentsCount: 0 }, nowRef), 'FREE_EXHAUSTED');
assert.equal(classifyUserLifecycleState({ planId: 'plus_90', creditsBalance: 40, creditsExpiresAt: new Date(nowRef.getTime() + 15 * 86_400_000).toISOString() }, nowRef), 'PAID_ACTIVE');
assert.equal(classifyUserLifecycleState({ planId: 'plus_90', creditsBalance: 12, creditsExpiresAt: new Date(nowRef.getTime() + 3 * 86_400_000).toISOString() }, nowRef), 'PAID_EXPIRING_SOON');
assert.equal(classifyUserLifecycleState({ planId: 'plus_90', creditsBalance: 12, creditsExpiresAt: new Date(nowRef.getTime() - 1000).toISOString() }, nowRef), 'CHURNED_EXPIRED');
assert.equal(classifyUserLifecycleState({ planId: 'free', creditsBalance: 3, approvedPaymentsCount: 1 }, nowRef), 'CHURNED_EXPIRED');
assert.equal(Object.keys(LIFECYCLE_SEQUENCES).length, 7);

assert.equal(resolveEmailPublicOrigin({ appUrl: 'http://localhost:6200', email: {} }), 'https://submittcv.com');
assert.equal(resolveEmailPublicOrigin({ appUrl: 'https://submittcv.com/', email: {} }), 'https://submittcv.com');
assert.equal(stripCrlf('Hola\r\nBcc: evil@x.com'), 'Hola Bcc: evil@x.com');
assert.equal(
  resolveFromAddress({ channel: 'MARKETING', displayName: 'Josué "Admin" \\r\nEvil', config: { email: { fromMarketing: 'hola@submittcv.com' } } }).formatted,
  '"Josué Admin r Evil" <hola@submittcv.com>'
);

const tpl = renderLifecycleTemplate('nocv_quick_upload', {
  fullName: '<script>alert(1)</script> Ana',
  email: 'ana@test.pe',
  creditsBalance: 3,
  unsubscribeUrl: 'https://submittcv.com/desuscribirse?token=abc',
  baseUrl: 'https://submittcv.com'
});
assert.ok(!tpl.html.includes('<script>'), 'El HTML debe escapar etiquetas peligrosas');
assert.ok(tpl.html.includes('https://submittcv.com/desuscribirse?token=abc'));

const bcRendered = renderCustomBroadcastEmail({
  subject: 'Hola {nombre}, tienes {creditos} envíos ({plan})',
  headline: 'Resumen',
  bodyText: 'Texto con **negrita** y [enlace](https://submittcv.com/cuenta)\n\n- Punto uno\n- Punto dos',
  ctaLabel: 'Ir',
  ctaPathOrUrl: '/cuenta',
  fullName: 'Lucía Díaz',
  planId: 'plus_90',
  creditsBalance: 45,
  unsubscribeUrl: 'https://submittcv.com/desuscribirse?token=xyz',
  baseUrl: 'https://submittcv.com'
});
assert.equal(bcRendered.subject, 'Hola Lucía, tienes 45 envíos (Plus)');
assert.ok(bcRendered.html.includes('<ul'));
assert.ok(bcRendered.html.includes('<strong'));

const openUrl = createOpenTrackingUrl({ baseUrl: 'https://submittcv.com', logId: 'mlog_1', secret: 'sec_123' });
const clickUrl = createClickTrackingUrl({ baseUrl: 'https://submittcv.com', logId: 'mlog_1', targetUrl: 'https://submittcv.com/cuenta', secret: 'sec_123' });
const openToken = new URL(openUrl).searchParams.get('t');
const clickToken = new URL(clickUrl).searchParams.get('t');
assert.deepEqual(verifyTrackingToken(openToken, 'o', 'sec_123'), { logId: 'mlog_1' });
assert.deepEqual(verifyTrackingToken(clickToken, 'c', 'sec_123'), { logId: 'mlog_1', url: 'https://submittcv.com/cuenta' });
assert.equal(verifyTrackingToken(`${clickToken}tamper`, 'c', 'sec_123'), null);
assert.equal(createClickTrackingUrl({ baseUrl: 'https://submittcv.com', logId: 'mlog_1', targetUrl: 'javascript:alert(1)', secret: 'sec_123' }), 'javascript:alert(1)');

const smtpCaptured = [];
let smtpFailBounce = false;
const mockSmtpServer = net.createServer((sock) => {
  let stage = 'cmd';
  let buf = '';
  let dataBuf = '';
  sock.write('220 mock.smtp.local ESMTP\r\n');
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    if (stage === 'data') {
      const endIdx = buf.indexOf('\r\n.\r\n');
      if (endIdx !== -1) {
        dataBuf += buf.slice(0, endIdx);
        buf = buf.slice(endIdx + 5);
        smtpCaptured.push(dataBuf);
        dataBuf = '';
        stage = 'cmd';
        sock.write('250 2.0.0 OK queued\r\n');
      }
      return;
    }
    let nl;
    while ((nl = buf.indexOf('\r\n')) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 2);
      if (line.startsWith('EHLO')) {
        sock.write('250-mock.smtp.local\r\n250 AUTH PLAIN LOGIN\r\n');
      } else if (line.startsWith('AUTH PLAIN')) {
        sock.write('235 Authentication successful\r\n');
      } else if (line.startsWith('MAIL FROM')) {
        sock.write('250 OK\r\n');
      } else if (line.startsWith('RCPT TO')) {
        if (smtpFailBounce) {
          sock.write('550 5.1.1 User unknown\r\n');
        } else {
          sock.write('250 OK\r\n');
        }
      } else if (line === 'DATA') {
        stage = 'data';
        sock.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        if (buf.includes('\r\n.\r\n')) {
          const idx = buf.indexOf('\r\n.\r\n');
          smtpCaptured.push(buf.slice(0, idx));
          buf = buf.slice(idx + 5);
          stage = 'cmd';
          sock.write('250 2.0.0 OK queued\r\n');
        }
        break;
      } else if (line === 'QUIT') {
        sock.write('221 Bye\r\n');
        sock.end();
      }
    }
  });
});
await new Promise((r) => mockSmtpServer.listen(0, '127.0.0.1', r));
const smtpPort = mockSmtpServer.address().port;
try {
  const smtpTestCfg = {
    externalTimeoutMs: 5000,
    email: {
      provider: 'smtp',
      fromMarketing: 'hola@submittcv.com',
      replyTo: 'hola@submittcv.com',
      smtp: { host: '127.0.0.1', port: smtpPort, user: 'mailer@submittcv.com', pass: 'secret', allowInsecureTls: false }
    }
  };
  const smtpRes = await sendEmail({
    config: smtpTestCfg,
    channel: 'MARKETING',
    senderName: 'Submitt',
    to: 'dest@submittcv.com',
    subject: 'Prueba SMTP UTF-8: áéíóú',
    text: 'Hola\n.linea con punto',
    html: '<p>Hola</p>',
    headers: { 'List-Unsubscribe': '<https://submittcv.com/api/marketing/unsubscribe?token=t1>' }
  });
  assert.equal(smtpRes.provider, 'smtp');
  assert.equal(smtpCaptured.length, 1);
  assert.ok(smtpCaptured[0].includes('List-Unsubscribe: <https://submittcv.com/api/marketing/unsubscribe?token=t1>'));
  assert.ok(smtpCaptured[0].includes('=?UTF-8?B?'));

  smtpFailBounce = true;
  await assert.rejects(
    () => sendEmail({ config: smtpTestCfg, to: 'bounce@submittcv.com', subject: 'Test', text: 'x', html: '<p>x</p>' }),
    (err) => err.isHardBounce === true && err.smtpCode === 550
  );
} finally {
  await new Promise((r) => mockSmtpServer.close(r));
}
console.log('✓ Pruebas unitarias de seguridad, hashing, caché y SMTP/Marketing verificadas');

// 4. Pruebas de integración HTTP (happy path + casos negativos y autorización)
const server = await createAppServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;

async function req(urlPath, opts = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  const data = await res.json();
  return { status: res.status, data };
}

try {
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  // JSON malformado debe retornar 400 y nunca 500
  const badJsonRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{broken-json'
  });
  assert.equal(badJsonRes.status, 400);

  // URL o path malformado nunca tumba el proceso
  const badUrlRes = await fetch(`${BASE}/%E0%A4%A`);
  assert.equal(badUrlRes.status, 400);

  // Path traversal estático bloqueado
  const traversal = await fetch(`${BASE}/public/../server/config.js`);
  assert.equal(traversal.status, 404);

  // Primer usuario registrado es admin; segundo usuario es candidato normal con 5 créditos
  const adminReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'fundador@submitt.pe', password: 'claveSegura99', fullName: 'Fundador' })
  });
  assert.equal(adminReg.status, 201);
  assert.equal(adminReg.data.user.role, 'admin');
  const adminToken = adminReg.data.token;

  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: 'postulante@prueba.pe',
      password: 'password123',
      fullName: 'Ana Pérez',
      attribution: {
        source: 'seo-evaluar-cv',
        landingPath: '/evaluar-cv',
        referrer: 'google.com'
      }
    })
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.role, 'user');
  assert.equal(reg.data.user.creditsBalance, 10);
  assert.equal(reg.data.user.dailyLimit, 10);
  assert.equal(reg.data.user.signupNetwork, undefined, 'signupNetwork no debe exponerse al usuario normal');
  const userToken = reg.data.token;

  // Sin token o con sesión vencida debe devolver 401; usuario normal recibe 403
  const [unauthAdminOv, unauthAdminGrowth, unauthAdminMkt] = await Promise.all([
    req('/api/admin/overview'),
    req('/api/admin/growth/overview'),
    req('/api/admin/marketing/overview')
  ]);
  assert.equal(unauthAdminOv.status, 401);
  assert.equal(unauthAdminGrowth.status, 401);
  assert.equal(unauthAdminMkt.status, 401);

  const forbiddenAdmin = await req('/api/admin/overview', {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(forbiddenAdmin.status, 403);

  // Rechazar formatos distintos a PDF
  const badCv = await req('/api/profile/cv', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      fileName: 'cv.docx',
      pdfBase64: Buffer.from('PK\x03\x04fake-docx').toString('base64')
    })
  });
  assert.equal(badCv.status, 400);

  // Subida de PDF real con /usr/bin/pdftotext
  const pdfStream = 'BT /F1 12 Tf 72 720 Td (Ana Perez - Analista de Operaciones con 4 anos de experiencia en SAP, Excel y Power BI en Lima Peru.) Tj ET';
  const rawPdf = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n4 0 obj << /Length ${pdfStream.length} >> stream\n${pdfStream}\nendstream\nendobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000405 00000 n \ntrailer << /Size 6 /Root 1 0 R >>\nstartxref\n475\n%%EOF`;

  const cvRes = await req('/api/profile/cv', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      fileName: 'ana-cv.pdf',
      pdfBase64: Buffer.from(rawPdf).toString('base64')
    })
  });
  assert.equal(cvRes.status, 200);
  assert.equal(cvRes.data.extractionMethod, 'pdftotext');
  assert.equal(cvRes.data.hasPdf, true);
  assert.ok(cvRes.data.profile.skills.includes('sap'));
  assert.equal(cvRes.data.profile.yearsExperience, 4);

  const pdfFileRes = await fetch(`${BASE}/api/profile/cv/file`, {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(pdfFileRes.status, 200);
  assert.equal(pdfFileRes.headers.get('content-type'), 'application/pdf');
  const pdfBytes = Buffer.from(await pdfFileRes.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 4).toString('ascii'), '%PDF');
  assert.ok(fs.existsSync(path.join(tmpDataDir, 'cvs')), 'Debe persistir el PDF en disco del VPS');
  const rawStoreAfterCv = JSON.parse(fs.readFileSync(path.join(tmpDataDir, 'store.json'), 'utf8'));
  const storedProfiles = Object.values(rawStoreAfterCv.profiles || {});
  assert.ok(storedProfiles.every((p) => !p.pdfBase64), 'La BD no debe guardar blob base64 si se almacenó en disco');

  // Sanitización de PATCH/PUT perfil contra tipos inválidos (nunca corromper arrays)
  const badProfileTypes = await req('/api/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      profile: { skills: 'not-an-array' },
      preferences: { expectedSalaryPen: 3500, district: 'Miraflores', excludedKeywords: 999 }
    })
  });
  assert.equal(badProfileTypes.status, 200);
  assert.ok(Array.isArray(badProfileTypes.data.profile.skills));
  assert.ok(Array.isArray(badProfileTypes.data.preferences.excludedKeywords));
  assert.equal(badProfileTypes.data.preferences.expectedSalaryPen, 3500);

  const prep = await req('/api/apply/prepare', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      job: {
        portal: 'computrabajo',
        url: 'https://pe.computrabajo.com/ofertas-de-trabajo/oferta-123',
        title: 'Analista de Operaciones y Logística',
        company: 'Andes SAC',
        description: 'Buscamos analista con experiencia en SAP, Excel y Power BI en Lima.'
      },
      fields: [
        { id: 'f1', type: 'number', label: 'Pretensión salarial mensual', required: true },
        { id: 'f2', type: 'text', label: '¿Tienes licencia de conducir A-I?', required: true },
        { id: 'f3', type: 'textarea', label: 'Resume tu experiencia en logística', required: true },
        { id: 'f4', type: 'text', label: 'Pregunta', required: true }
      ]
    })
  });
  assert.equal(prep.status, 200);
  assert.equal(prep.data.creditsBalance, 9);
  assert.ok(prep.data.result.matchScore >= 60);
  assert.ok(Array.isArray(prep.data.result.matchedKeywords));
  assert.ok(prep.data.result.matchedKeywords.length >= 1);
  assert.ok(prep.data.result.salaryTip?.includes('3500'));
  assert.ok(prep.data.reservationId, 'Debe devolver reservationId para reembolso seguro');

  const f1 = prep.data.result.answers.find((a) => a.fieldId === 'f1');
  const f2 = prep.data.result.answers.find((a) => a.fieldId === 'f2');
  const f3 = prep.data.result.answers.find((a) => a.fieldId === 'f3');
  const f4 = prep.data.result.answers.find((a) => a.fieldId === 'f4');
  assert.equal(f1.value, '3500');
  assert.equal(f2.value, null);
  assert.equal(f2.needsUserInput, true);
  assert.ok(f3.value.length > 20);
  assert.equal(f4.value, null);
  assert.equal(f4.needsUserInput, true);

  // Consumo idempotente al registrar postulación aplicada + bloqueo de doble reembolso
  const logRes = await req('/api/apply/log', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      portal: 'computrabajo',
      jobUrl: 'https://pe.computrabajo.com/ofertas-de-trabajo/oferta-123',
      jobTitle: 'Analista de Operaciones y Logística',
      companyName: 'Andes SAC',
      matchScore: prep.data.result.matchScore,
      answers: prep.data.result.answers,
      reservationId: prep.data.reservationId,
      usage: {
        inputTokens: 'not-a-number',
        costUsd: -5,
        steps: 999,
        localDone: true,
        stepStats: Array.from({ length: 20 }, (_, i) => ({
          s: i + 1,
          in: 1200,
          out: 80,
          r: 14,
          ax: 950,
          ops: ['c', 'bad_op', 't']
        }))
      },
      status: 'applied'
    })
  });
  assert.equal(logRes.status, 201);
  assert.equal(logRes.data.application.usage.inputTokens, 0);
  assert.equal(logRes.data.application.usage.costUsd, 0);
  assert.equal(logRes.data.application.usage.steps, 50);
  assert.equal(logRes.data.application.usage.localDone, true);
  assert.equal(logRes.data.application.usage.stepStats.length, 12);
  assert.deepEqual(logRes.data.application.usage.stepStats[0].ops, ['c', 't']);
  const appId = logRes.data.application.id;

  const refundConsumed = await req('/api/apply/refund', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ reservationId: prep.data.reservationId })
  });
  assert.equal(refundConsumed.status, 409);

  // Preparar segundo aviso distinto y reembolsar por fallo simulado del portal (crédito protegido)
  const prepFail = await req('/api/apply/prepare', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      job: {
        portal: 'bumeran',
        url: 'https://www.bumeran.com.pe/empleos/otro-aviso-999.html',
        title: 'Supervisor HSE',
        company: 'Minera Sur',
        description: 'Experiencia en SSOMA y SAP en Lima.'
      },
      fields: [{ id: 's1', type: 'number', label: 'Sueldo pretendido', required: true }]
    })
  });
  assert.equal(prepFail.status, 200);
  assert.equal(prepFail.data.creditsBalance, 8);

  // Paso 2 del mismo aviso (flujo conversacional) no debe cobrar segundo crédito
  const prepStep2 = await req('/api/apply/prepare', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      reservationId: prepFail.data.reservationId,
      job: {
        portal: 'bumeran',
        url: 'https://www.bumeran.com.pe/empleos/otro-aviso-999.html',
        title: 'Supervisor HSE',
        company: 'Minera Sur',
        description: 'Experiencia en SSOMA y SAP en Lima.'
      },
      fields: [{ id: 's2', type: 'text', label: '¿Cuál es su lugar de residencia?', required: true }]
    })
  });
  assert.equal(prepStep2.status, 200);
  assert.equal(prepStep2.data.creditsBalance, 8);
  assert.equal(prepStep2.data.reservationId, prepFail.data.reservationId);

  const refundOk = await req('/api/apply/refund', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      reservationId: prepFail.data.reservationId,
      portal: 'bumeran',
      jobUrl: 'https://www.bumeran.com.pe/empleos/otro-aviso-999.html',
      issue: 'submit_missing'
    })
  });
  assert.equal(refundOk.status, 200);
  assert.equal(refundOk.data.creditsBalance, 9);

  const refundDouble = await req('/api/apply/refund', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ reservationId: prepFail.data.reservationId })
  });
  assert.equal(refundDouble.status, 409);

  // Protección IDOR y estado inválido
  const idorPatch = await req(`/api/applications/${appId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status: 'interview' })
  });
  assert.equal(idorPatch.status, 404);

  const badStatusPatch = await req(`/api/applications/${appId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ status: 'invalid_state' })
  });
  assert.equal(badStatusPatch.status, 400);

  // Pago + actualización de créditos Y dailyLimit al aprobar
  const plansRes = await req('/api/billing/plans');
  assert.equal(plansRes.status, 200);
  assert.equal(plansRes.data.plans.length, 5);
  assert.deepEqual(plansRes.data.plans.map((p) => p.name), ['Free', 'Starter', 'Plus', 'Pro', 'Pack Acelerador']);
  assert.equal(plansRes.data.directCheckoutEnabled, false);
  assert.equal(plansRes.data.mpPublicKey, '');

  const checkout = await req('/api/billing/checkout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ planId: 'pack_30', method: 'mercadopago' })
  });
  assert.equal(checkout.status, 200);
  const payId = checkout.data.payment.id;

  const badAction = await req(`/api/admin/payments/${payId}/review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'aprobar_typo' })
  });
  assert.equal(badAction.status, 400);

  const approve = await req(`/api/admin/payments/${payId}/review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'approve' })
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.payment.status, 'approved');

  const doubleApprove = await req(`/api/admin/payments/${payId}/review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'approve' })
  });
  assert.equal(doubleApprove.status, 400);

  const meAfter = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(meAfter.data.user.creditsBalance, 60);
  assert.equal(meAfter.data.user.dailyLimit, 15);
  assert.ok(Date.parse(meAfter.data.user.creditsExpiresAt) > Date.now() + 25 * 86_400_000);

  // Normalización estricta de Visión Set-of-Mark (filtra índices inválidos y limpia dígitos numéricos)
  const normVis = normalizeVisionResult(
    {
      matchScore: 88,
      pageAction: 'fill_and_submit',
      questionSummary: '¿Pretensión salarial?',
      fillActions: [
        { idx: 12, question: '¿Pretensión salarial?', value: 'S/ 4,500 brutos', needsUserInput: false },
        { idx: 999, question: 'Elemento fantasma', value: 'x', needsUserInput: false }
      ],
      clickIdx: 15
    },
    [{ idx: 12, tag: 'input', type: 'text' }, { idx: 15, tag: 'button' }],
    {},
    { expectedSalaryPen: 4500 },
    { title: 'Supervisor SSOMA', description: 'Minería' }
  );
  assert.equal(normVis.matchScore, 88);
  assert.equal(normVis.fillActions.length, 1);
  assert.equal(normVis.fillActions[0].value, '4500');
  assert.equal(normVis.clickIdx, 15);

  const visMissing = await req('/api/apply/vision-step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ job: { url: 'https://pe.computrabajo.com/ofertas-v1' }, elements: [] })
  });
  assert.equal(visMissing.status, 400);

  const tinyJpegBase64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const visOk = await req('/api/apply/vision-step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      reservationId: prepFail.data.reservationId,
      imageBase64: tinyJpegBase64,
      digest: { url: 'https://www.bumeran.com.pe/empleos/otro-aviso-999.html', heading: 'Preguntas' },
      elements: [{ idx: 4, tag: 'textarea', placeholder: 'Escribe tu respuesta' }],
      job: {
        portal: 'bumeran',
        url: 'https://www.bumeran.com.pe/empleos/otro-aviso-999.html',
        title: 'Supervisor HSE',
        company: 'Minera Sur',
        description: 'Experiencia SSOMA'
      }
    })
  });
  assert.equal(visOk.status, 200);
  assert.ok(visOk.data.reservationId);
  assert.ok(Array.isArray(visOk.data.result.fillActions));

  // Bucle agéntico /api/agent/step: normalización estricta + reutilización de reserva
  const normAgent = normalizeAgentStepResult(
    {
      status: 'continue',
      job: { title: 'Jefe de HSE', company: 'Minera Sur', matchScore: 91 },
      thought: 'Escribo pretensión salarial 5500 y pulso Postularme.',
      actions: [
        { op: 'type', ref: 8, text: 'S/ 5,500 brutos' },
        { op: 'click', ref: 9 },
        { op: 'click', ref: 999 }
      ]
    },
    {
      8: { ref: 8, role: 'textbox', name: 'Ingresa tu sueldo bruto pretendido' },
      9: { ref: 9, role: 'button', name: 'Postularme' }
    },
    { skills: ['HSE'] },
    { title: 'Jefe de HSE' }
  );
  assert.equal(normAgent.status, 'continue');
  assert.equal(normAgent.actions.length, 2);
  assert.equal(normAgent.actions[0].text, '5500');
  assert.equal(normAgent.actions[1].ref, 9);

  const agentMissing = await req('/api/agent/step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ observation: {} })
  });
  assert.equal(agentMissing.status, 400);

  const agentStep1 = await req('/api/agent/step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      jobUrl: 'https://www.bumeran.com.pe/empleos/otro-aviso-1001.html',
      observation: {
        url: 'https://www.bumeran.com.pe/empleos/otro-aviso-1001.html',
        title: 'Supervisor HSE',
        imageBase64: tinyJpegBase64,
        outlineText: 'heading "Supervisor HSE"\n[8] button "Postularme"',
        refs: { 8: { ref: 8, role: 'button', name: 'Postularme' } },
        digest: { url: 'https://www.bumeran.com.pe/empleos/otro-aviso-1001.html', heading: 'Supervisor HSE' }
      }
    })
  });
  assert.equal(agentStep1.status, 200);
  assert.ok(agentStep1.data.reservationId);
  assert.equal(agentStep1.data.result.status, 'continue');
  assert.equal(agentStep1.data.result.actions[0].ref, 8);

  const agentStep2 = await req('/api/agent/step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      reservationId: agentStep1.data.reservationId,
      jobUrl: 'https://www.bumeran.com.pe/empleos/otro-aviso-1001.html',
      observation: {
        url: 'https://www.bumeran.com.pe/empleos/otro-aviso-1001.html',
        title: 'Supervisor HSE',
        imageBase64: tinyJpegBase64,
        outlineText: 'heading "Supervisor HSE"\n[9] button "Enviar"',
        refs: { 9: { ref: 9, role: 'button', name: 'Enviar' } },
        digest: { url: 'https://www.bumeran.com.pe/empleos/otro-aviso-1001.html', heading: 'Supervisor HSE' }
      }
    })
  });
  assert.equal(agentStep2.status, 200);
  assert.equal(agentStep2.data.reservationId, agentStep1.data.reservationId);
  assert.equal(agentStep2.data.creditsBalance, agentStep1.data.creditsBalance);

  // Regresión: omisión de job desde paso 2 y atajo local para espera de carga y confirmación tras envío final
  const normStep2NullJob = normalizeAgentStepResult(
    { status: 'continue', thought: 'Envio final', actions: [{ op: 'click', ref: 9 }] },
    { 9: { ref: 9, role: 'button', name: 'Enviar mi CV' } },
    { skills: ['HSE'] },
    { title: 'Supervisor HSE' }
  );
  assert.equal(normStep2NullJob.status, 'continue');
  assert.equal(normStep2NullJob.actions[0].ref, 9);

  let observeTick = 0;
  let stepApiHitCount = 0;
  let loggedUsageFromLoop = null;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.includes('/api/agent/step')) stepApiHitCount += 1;
    if (urlStr.includes('/api/apply/log') && init?.body) {
      try { loggedUsageFromLoop = JSON.parse(init.body)?.usage || null; } catch {}
    }
    return origFetch(url, init);
  };
  try {
    const loopRes = await runAgentJobLoop({
      tabId: 1,
      portal: 'computrabajo',
      apiBase: BASE,
      token: userToken,
      strictMatch: false,
      reviewBeforeSubmit: false,
      interactive: true,
      observeTabFn: async () => {
        observeTick += 1;
        if (observeTick === 1) {
          return { ok: true, refs: {}, outlineText: '', digest: { url: 'https://pe.computrabajo.com/trabajo-de-hse#OPT1', fullUrl: 'https://pe.computrabajo.com/trabajo-de-hse#OPT1', textDigest: 'Cargando...' } };
        }
        if (observeTick === 2) {
          return {
            ok: true,
            refs: { 9: { ref: 9, role: 'button', name: 'Enviar mi CV' } },
            outlineText: '[9] button "Enviar mi CV"',
            digest: { url: 'https://pe.computrabajo.com/trabajo-de-hse#OPT1', fullUrl: 'https://pe.computrabajo.com/trabajo-de-hse#OPT1', pageKind: 'job_offer', heading: 'Supervisor HSE', company: 'Alfa' }
          };
        }
        return {
          ok: true,
          refs: { 1: { ref: 1, role: 'textbox', name: 'Cargo, categoría o empresa' } },
          outlineText: '[1] textbox "Cargo"',
          digest: { url: 'https://pe.computrabajo.com/trabajo-de-hse#OPT1', fullUrl: 'https://pe.computrabajo.com/trabajo-de-hse#OPT1', alreadyApplied: true, textDigest: '¡Te postulaste correctamente!' }
        };
      },
      actOnTabFn: async () => ({ ok: true, receipts: [{ op: 'click', ref: 9, ok: true }], evidence: { urlChanged: false, contentChanged: true } })
    });
    assert.equal(loopRes.status, 'applied');
    assert.equal(observeTick, 3, 'Debe esperar carga en tick 1, enviar en tick 2 y confirmar en tick 3');
    assert.equal(stepApiHitCount, 1, 'Debe hacer 1 sola llamada LLM evitando wait vacío y confirmación final');
    assert.equal(loggedUsageFromLoop?.steps, 1);
    assert.equal(loggedUsageFromLoop?.localDone, true);
    assert.equal(loggedUsageFromLoop?.stepStats?.length, 1);
    assert.equal(loggedUsageFromLoop.stepStats[0].r, 1);
    assert.equal(loggedUsageFromLoop.stepStats[0].ax, '[9] button "Enviar mi CV"'.length);
    assert.deepEqual(loggedUsageFromLoop.stepStats[0].ops, ['c']);
  } finally {
    globalThis.fetch = origFetch;
  }

  // Split-view SPA hashes (Computrabajo #HEX) must stay distinct and never collide on findAppliedByUrl
  assert.equal(
    normalizeOfferUrl('https://pe.computrabajo.com/trabajo-de-hse#AFB9D65F0102B67F61373E686DCF3405'),
    'https://pe.computrabajo.com/trabajo-de-hse#AFB9D65F0102B67F61373E686DCF3405'
  );
  assert.equal(
    normalizeOfferUrl('https://pe.computrabajo.com/trabajo-de-hse#top'),
    'https://pe.computrabajo.com/trabajo-de-hse'
  );
  const loggedSplit = await req('/api/apply/log', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      portal: 'computrabajo',
      jobUrl: 'https://pe.computrabajo.com/trabajo-de-hse#HASH_OFERTA_1',
      jobTitle: 'Coordinador HSE',
      companyName: 'Alfa',
      matchScore: 95,
      answers: [
        { label: 'Pretensión salarial', value: '5000' },
        { label: '', value: 'ignorar' },
        null
      ],
      status: 'applied'
    })
  });
  assert.equal(loggedSplit.status, 201);
  assert.deepEqual(loggedSplit.data.application.answers, [{ label: 'Pretensión salarial', value: '5000' }]);
  const secondSplitOffer = await req('/api/agent/step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      jobUrl: 'https://pe.computrabajo.com/trabajo-de-hse#HASH_OFERTA_2',
      observation: {
        url: 'https://pe.computrabajo.com/trabajo-de-hse#HASH_OFERTA_2',
        title: 'Jefe HSE',
        imageBase64: tinyJpegBase64,
        outlineText: 'heading "Jefe HSE"\n[8] button "Postularme"',
        refs: { 8: { ref: 8, role: 'button', name: 'Postularme' } },
        digest: { url: 'https://pe.computrabajo.com/trabajo-de-hse#HASH_OFERTA_2', heading: 'Jefe HSE' }
      }
    })
  });
  assert.equal(secondSplitOffer.status, 200);
  assert.equal(secondSplitOffer.data.alreadyApplied, undefined);

  // Confirm-before-send + automatic learnedFact persistence + portal merge endpoint
  const confirmStep = await req('/api/agent/step', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      jobUrl: 'https://www.bumeran.com.pe/empleos/confirm-test-2026.html',
      reviewBeforeSubmit: true,
      learnedFact: { question: '¿Cuentas con licencia de conducir?', answer: 'A2B' },
      observation: {
        url: 'https://www.bumeran.com.pe/empleos/confirm-test-2026.html',
        title: 'Supervisor HSE',
        imageBase64: tinyJpegBase64,
        outlineText: 'heading "Supervisor HSE"\n[8] button "Enviar postulación"',
        refs: { 8: { ref: 8, role: 'button', name: 'Enviar postulación' } },
        digest: { url: 'https://www.bumeran.com.pe/empleos/confirm-test-2026.html', heading: 'Supervisor HSE' }
      }
    })
  });
  assert.equal(confirmStep.status, 200);
  assert.equal(confirmStep.data.result.status, 'ready_to_submit');
  assert.equal(confirmStep.data.updatedPreferences?.driverLicense, 'A2B');
  assert.ok(confirmStep.data.result.uiStatus);

  const mergedPortal = await req('/api/profile/merge-portal', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      portalName: 'computrabajo',
      portalText: 'Carlos Medina. Ingeniero Industrial en Surco, Lima. Teléfono 999888777. Certificado MATPEL y ISO 9001. 5 años experiencia.'
    })
  });
  assert.equal(mergedPortal.status, 200);
  assert.ok(mergedPortal.data.profile);

  // Thought con palabra "sueldo" NO debe corromper campo de dirección abierta
  const safeAddressAgent = normalizeAgentStepResult(
    {
      status: 'continue',
      thought: 'Revisando sueldo y dirección del candidato.',
      actions: [{ op: 'type', ref: 7, text: 'Av. Javier Prado 1234' }]
    },
    { 7: { ref: 7, role: 'textbox', name: 'Dirección actual' } },
    {},
    {}
  );
  assert.equal(safeAddressAgent.actions[0].text, 'Av. Javier Prado 1234');

  // Ticket SSE efímero de un solo uso y rechazo de JWT directo en query
  const ticketRes = await req('/api/events/ticket', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(ticketRes.status, 200);
  assert.ok(ticketRes.data.ticket);
  const sseRejectQueryJwt = await fetch(`${BASE}/api/events?token=${encodeURIComponent(userToken)}`);
  assert.equal(sseRejectQueryJwt.status, 401);
  const sseAc = new AbortController();
  const sseOk = await fetch(`${BASE}/api/events?ticket=${encodeURIComponent(ticketRes.data.ticket)}`, { signal: sseAc.signal });
  assert.equal(sseOk.status, 200);
  sseAc.abort();
  const sseReplay = await fetch(`${BASE}/api/events?ticket=${encodeURIComponent(ticketRes.data.ticket)}`);
  assert.equal(sseReplay.status, 401);

  const overview = await req('/api/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(overview.status, 200);
  assert.equal(overview.data.metrics.revenuePen, 15);

  // Páginas públicas con URLs limpias (sin .html) y compatibilidad retroactiva
  for (const pagePath of ['/', '/login', '/cuenta', '/admin', '/blog', '/blog/', '/blog/cv-formato-ats-computrabajo-bumeran', '/blog/pretension-salarial-computrabajo-bumeran', '/blog/por-que-no-te-llaman-de-computrabajo-y-bumeran', '/blog/preguntas-filtro-computrabajo-bumeran', '/blog/computrabajo-vs-bumeran-vs-linkedin-peru', '/blog/pretension-salarial-computrabajo-mexico', '/blog/hoja-de-vida-ats-computrabajo-colombia', '/privacidad', '/terminos', '/cookies', '/contacto', '/login.html']) {
    const pageRes = await fetch(`${BASE}${pagePath}`);
    assert.equal(pageRes.status, 200, `${pagePath} debe responder 200`);
    assert.ok(pageRes.headers.get('content-type')?.includes('text/html'));
    assert.equal(pageRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(pageRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(pageRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  }

  // Página 404 personalizada para rutas HTML vs text/plain para assets inexistentes
  const notFoundPage = await fetch(`${BASE}/ruta-inexistente-xyz`);
  assert.equal(notFoundPage.status, 404);
  assert.ok(notFoundPage.headers.get('content-type')?.includes('text/html'));
  const notFoundHtml = await notFoundPage.text();
  assert.ok(notFoundHtml.includes('Esta página no existe'));
  assert.ok(notFoundHtml.includes('/public/error/404.png'));

  const err404ImgRes = await fetch(`${BASE}/public/error/404.png`);
  assert.equal(err404ImgRes.status, 200);
  assert.equal(err404ImgRes.headers.get('content-type'), 'image/png');

  const notFoundAsset = await fetch(`${BASE}/archivo-inexistente.js`);
  assert.equal(notFoundAsset.status, 404);
  assert.ok(notFoundAsset.headers.get('content-type')?.includes('text/plain'));

  for (const coverPath of ['/public/blog/cv-formato-ats-computrabajo-bumeran', '/public/blog/pretension-salarial-computrabajo-bumeran', '/public/blog/por-que-no-te-llaman-de-computrabajo-y-bumeran', '/public/blog/preguntas-filtro-computrabajo-bumeran', '/public/blog/computrabajo-vs-bumeran-vs-linkedin-peru', '/public/blog/pretension-salarial-computrabajo-mexico', '/public/blog/hoja-de-vida-ats-computrabajo-colombia']) {
    const imgRes = await fetch(`${BASE}${coverPath}`);
    assert.equal(imgRes.status, 200, `${coverPath} debe responder 200`);
    assert.ok(imgRes.headers.get('content-type')?.startsWith('image/'));
  }

  const llmsRes = await fetch(`${BASE}/llms.txt`);
  assert.equal(llmsRes.status, 200);
  assert.ok(llmsRes.headers.get('content-type')?.includes('text/plain'));

  // Google OAuth endpoints: estado sin claves, rechazo CSRF y vinculación de cuenta
  const providersRes = await req('/api/auth/providers');
  assert.equal(providersRes.status, 200);
  assert.equal(providersRes.data.googleEnabled, false);

  const gStartRes = await fetch(`${BASE}/api/auth/google/start?ext_auth=1`, { redirect: 'manual' });
  assert.equal(gStartRes.status, 302);
  assert.ok(gStartRes.headers.get('location')?.startsWith('/login?'));
  assert.ok(gStartRes.headers.get('location')?.includes('auth_error=google_not_configured'));
  assert.ok(gStartRes.headers.get('location')?.includes('ext_auth=1'));

  const gCallbackBad = await fetch(`${BASE}/api/auth/google/callback?code=x&state=bad`, { redirect: 'manual' });
  assert.equal(gCallbackBad.status, 302);
  assert.ok(gCallbackBad.headers.get('location')?.includes('/login?auth_error=google_failed'));

  const linkedUser = await server.repo.findOrCreateGoogleUser({
    id: 'usr_google_test',
    email: 'postulante@prueba.pe',
    fullName: 'Ana Google',
    passwordHash: 'unused',
    freePlan: { credits: 3, dailyLimit: 3 },
    googleSub: 'sub_1234567890'
  });
  assert.equal(linkedUser.email, 'postulante@prueba.pe');
  assert.equal(linkedUser.googleSub, 'sub_1234567890');

  // Regresión: parseCvHeuristic con límites de palabra y decimales con separador de miles
  const boundaryCv = parseCvHeuristic('Contacto por whatsapp, relaciones interpersonales, javascript.');
  assert.ok(!boundaryCv.skills.includes('sap'), 'whatsapp no debe detectar sap');
  assert.ok(!boundaryCv.skills.includes('erp'), 'interpersonal no debe detectar erp');
  assert.ok(!boundaryCv.skills.includes('java'), 'javascript no debe detectar java');
  assert.equal(parseIntegerDigitsPreservingDecimals('S/ 4,500.5'), '4501');
  assert.equal(parseIntegerDigitsPreservingDecimals('3500.00'), '3500');

  // Regresión: PUT /api/profile debe permitir quitar habilidades eliminadas y guardar filtros
  const replacedSkillsRes = await req('/api/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      profile: { skills: ['sql'] },
      preferences: { excludedKeywords: ['practicas', 'trainee'], requiredKeywords: ['analista'], minMatchScore: 65 }
    })
  });
  assert.equal(replacedSkillsRes.status, 200);
  assert.deepEqual(replacedSkillsRes.data.profile.skills, ['sql']);
  assert.deepEqual(replacedSkillsRes.data.preferences.excludedKeywords, ['practicas', 'trainee']);
  assert.equal(replacedSkillsRes.data.preferences.minMatchScore, 65);

  // Regresión: acciones en estados terminales se limpian automáticamente
  const doneNorm = normalizeAgentStepResult(
    { status: 'done', actions: [{ op: 'click', ref: 8 }] },
    { 8: { ref: 8, role: 'button', name: 'Enviar' } }
  );
  assert.equal(doneNorm.actions.length, 0);

  // Regresión: reviewPayment devuelve user y soporta refund revirtiendo créditos
  const pendingPay = await server.repo.createPayment({
    id: 'pay_reg_test',
    userId: linkedUser.id,
    userEmail: linkedUser.email,
    planId: 'pack_30',
    planName: 'Starter',
    method: 'yape',
    currency: 'PEN',
    amount: 15,
    creditsGranted: 60,
    referenceCode: '',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  const approvedPay = await server.repo.reviewPayment(pendingPay.id, 'approve', { referenceCode: 'mp_12345' });
  assert.ok(approvedPay.user?.id === linkedUser.id, 'reviewPayment debe incluir user para emitSync');
  assert.equal(approvedPay.user.creditsBalance, 60, 'Los créditos pagados no se acumulan sobre remanentes previos');
  assert.equal(approvedPay.payment.referenceCode, 'mp_12345');
  const dupPay = await server.repo.createPayment({
    id: 'pay_reg_dup',
    userId: linkedUser.id,
    userEmail: linkedUser.email,
    planId: 'pack_30',
    planName: 'Starter',
    method: 'yape',
    currency: 'PEN',
    amount: 15,
    creditsGranted: 60,
    referenceCode: 'mp_12345',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  const dupApproved = await server.repo.reviewPayment(dupPay.id, 'approve', { referenceCode: 'mp_12345' });
  assert.equal(dupApproved.error, 'already_approved');
  const refundedPay = await server.repo.reviewPayment(pendingPay.id, 'refund');
  assert.equal(refundedPay.payment.status, 'refunded');
  assert.equal(refundedPay.user.creditsBalance, approvedPay.user.creditsBalance - 60);
  const dupRefunded = await server.repo.reviewPayment(pendingPay.id, 'refund');
  assert.equal(dupRefunded.error, 'already_refunded');

  // Regresión: imagen OG social 1200x630 servida en /public/og-submitt.png
  const ogRes = await fetch(`${BASE}/public/og-submitt.png`);
  assert.equal(ogRes.status, 200);
  assert.equal(ogRes.headers.get('content-type'), 'image/png');

  // Regresión anti-abuso: correo desechable / reservado (400), alias canónico (409) y tope diario de registros por IP (429)
  const disposableReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'trampa@mailinator.com', password: 'password123', fullName: 'Spam' })
  });
  assert.equal(disposableReg.status, 400);

  const reservedReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'probe-admin@example.com', password: 'password123', fullName: 'Probe' })
  });
  assert.equal(reservedReg.status, 400);

  const reservedTldReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'probe@scanner.test', password: 'password123', fullName: 'Probe TLD' })
  });
  assert.equal(reservedTldReg.status, 400);

  // Verificación de correo: usuario sin verificar inicia con 0 créditos y activa los créditos gratis una sola vez
  const unverifiedHash = await makePasswordHash('password123');
  const unverifiedUser = await server.repo.createUserWithBootstrap({
    id: 'usr_unverified_test',
    email: 'pendiente.verificar@outlook.com',
    canonicalEmail: 'pendiente.verificar@outlook.com',
    fullName: 'Pendiente Verify',
    passwordHash: unverifiedHash,
    freePlan: { credits: 10, dailyLimit: 10 },
    emailVerified: false
  });
  assert.equal(unverifiedUser.emailVerified, false);
  assert.equal(unverifiedUser.creditsBalance, 0);

  const badVerify = await req('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token: 'token-invalido' })
  });
  assert.equal(badVerify.status, 400);

  const validVerifyToken = signEmailVerifyToken(unverifiedUser, process.env.JWT_SECRET || server.config?.jwtSecret || '');
  assert.equal(verifyEmailVerifyToken(validVerifyToken, unverifiedUser, process.env.JWT_SECRET || server.config?.jwtSecret || ''), true);
  const okVerify = await req('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token: validVerifyToken })
  });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.data.alreadyVerified, false);
  assert.equal(okVerify.data.creditsGranted, 10);
  assert.equal(okVerify.data.user.emailVerified, true);
  assert.equal(okVerify.data.user.creditsBalance, 10);

  const replayVerify = await req('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token: validVerifyToken })
  });
  assert.equal(replayVerify.status, 200);
  assert.equal(replayVerify.data.alreadyVerified, true);
  assert.equal(replayVerify.data.creditsGranted, 0);
  assert.equal(replayVerify.data.user.creditsBalance, 10);

  const aliasReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'postulante+gratis2@prueba.pe', password: 'password123', fullName: 'Clon' })
  });
  assert.equal(aliasReg.status, 409);

  const dailyIpCapReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'tercer.intento@outlook.com', password: 'password123', fullName: 'Cuarto' })
  });
  assert.equal(dailyIpCapReg.status, 429);

  // Regresión anti-abuso: tope de 3 reembolsos diarios en plan gratis y bloqueo de CV con 0 créditos (402)
  const capHash = await makePasswordHash('password123');
  await server.repo.createUserWithBootstrap({
    id: 'usr_cap_test',
    email: 'zero_cap@outlook.com',
    canonicalEmail: 'zero_cap@outlook.com',
    fullName: 'Cap Test',
    passwordHash: capHash,
    freePlan: { credits: 4, dailyLimit: 5 }
  });
  const capLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'zero_cap@outlook.com', password: 'password123' })
  });
  assert.equal(capLogin.status, 200);
  const capToken = capLogin.data.token;

  await req('/api/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${capToken}` },
    body: JSON.stringify({ profile: { summary: 'Analista', skills: ['excel'] } })
  });

  for (let i = 1; i <= 4; i += 1) {
    const prepItem = await req('/api/apply/prepare', {
      method: 'POST',
      headers: { Authorization: `Bearer ${capToken}` },
      body: JSON.stringify({
        job: {
          portal: 'bumeran',
          url: `https://www.bumeran.com.pe/empleos/aviso-cap-${i}.html`,
          title: `Analista ${i}`,
          company: 'Empresa Test',
          description: 'Experiencia en Excel.'
        },
        fields: [{ id: `f${i}`, type: 'text', label: 'Pretensión salarial', required: true }]
      })
    });
    assert.equal(prepItem.status, 200);
    const refundAttempt = await req('/api/apply/refund', {
      method: 'POST',
      headers: { Authorization: `Bearer ${capToken}` },
      body: JSON.stringify({ reservationId: prepItem.data.reservationId })
    });
    if (i <= 3) {
      assert.equal(refundAttempt.status, 200);
    } else {
      assert.equal(refundAttempt.status, 429);
    }
  }

  while ((await server.repo.deductOneCredit('usr_cap_test')) !== null) {}
  const zeroCreditCv = await req('/api/profile/cv', {
    method: 'POST',
    headers: { Authorization: `Bearer ${capToken}` },
    body: JSON.stringify({
      fileName: 'cv.pdf',
      pdfBase64: Buffer.from('%PDF-1.4\ntest').toString('base64')
    })
  });
  assert.equal(zeroCreditCv.status, 402);

  // Regresión anti-multicuentas: segunda cuenta Free con el mismo teléfono o CV pierde los 5 envíos de bienvenida
  await server.repo.upsertProfile('usr_cap_test', {
    fileName: 'cv_original.pdf',
    extractionMethod: 'text',
    rawText: 'CV original Ingeniero HSE con experiencia minera en Peru y Arequipa ' + 'Z'.repeat(50),
    pdfBase64: '',
    structured: { fullName: 'Diego Original', phone: '+51 987 654 321' },
    preferences: {}
  });
  const dupTrialUser = await server.repo.createUserWithBootstrap({
    id: 'usr_dup_trial',
    email: 'multicuenta_cv@outlook.com',
    canonicalEmail: 'multicuenta_cv@outlook.com',
    fullName: 'Multicuenta CV',
    passwordHash: await makePasswordHash('password123'),
    freePlan: { credits: 10, dailyLimit: 10 }
  });
  const dupLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'multicuenta_cv@outlook.com', password: 'password123' })
  });
  assert.equal(dupLogin.status, 200);
  const dupTrialToken = dupLogin.data.token;
  const dupProfilePhoneRes = await req('/api/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${dupTrialToken}` },
    body: JSON.stringify({
      profile: { fullName: 'Diego Clón', phone: '987-654-321' },
      preferences: {}
    })
  });
  assert.equal(dupProfilePhoneRes.status, 402, 'Debe bloquear bono gratis si el teléfono ya usó prueba gratuita en otra cuenta');
  const dupTrialAfter = await server.repo.findUserById(dupTrialUser.id);
  assert.equal(dupTrialAfter.creditsBalance, 0);

  // Regresión: al vencer el ciclo mensual de 30 días, créditos no usados expiran sin acumularse y pasan a 0
  const capUserLive = await server.repo.findUserById('usr_cap_test');
  capUserLive.planId = 'pro_150';
  capUserLive.creditsBalance = 88;
  capUserLive.dailyLimit = 30;
  capUserLive.creditsExpiresAt = new Date(Date.now() - 60_000).toISOString();
  const expiredCycleMe = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${capToken}` }
  });
  assert.equal(expiredCycleMe.status, 200);
  assert.equal(expiredCycleMe.data.user.planId, 'free');
  assert.equal(expiredCycleMe.data.user.creditsBalance, 0);
  assert.equal(expiredCycleMe.data.user.dailyLimit, 10);
  assert.ok(Date.parse(expiredCycleMe.data.user.creditsExpiresAt) > Date.now() + 25 * 86_400_000);

  // =========================================================================
  // 5. Email Marketing CRM: ciclo de vida, broadcast, tracking, bajas, rebote, cron y transaccionales
  // =========================================================================
  const capturedEmails = [];
  let bounceTargetEmail = '';
  setEmailTransportOverride(async (msg) => {
    if (bounceTargetEmail && msg.to === bounceTargetEmail) {
      const err = new Error('550 5.1.1 Mailbox unavailable');
      err.smtpCode = 550;
      err.isHardBounce = true;
      throw err;
    }
    capturedEmails.push(msg);
    return { provider: 'mock', messageId: `mock_${capturedEmails.length}` };
  });

  // RBAC: usuario normal recibe 403 en /api/admin/marketing/*
  const mktForbidden = await req('/api/admin/marketing/overview', {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(mktForbidden.status, 403);

  // Envejecer usuario de prueba para hacerlo elegible en su ciclo (sin afectar cooldown por envíos previos)
  const capUserObj = await server.repo.findUserById('usr_cap_test');
  capUserObj.createdAt = new Date(Date.now() - 5 * 86_400_000).toISOString();

  // Overview + Config update
  const mktOverview = await req('/api/admin/marketing/overview', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(mktOverview.status, 200);
  assert.equal(mktOverview.data.sequences.length, 7);
  assert.equal(mktOverview.data.transportMode, 'mock');

  const cfgSave = await req('/api/admin/marketing/config', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      automationEnabled: true,
      cooldownHours: 48,
      dailySendCap: 250,
      senderName: 'Equipo Submitt Test'
    })
  });
  assert.equal(cfgSave.status, 200);
  assert.equal(cfgSave.data.config.automationEnabled, true);
  assert.equal(cfgSave.data.config.cooldownHours, 48);

  const verifyTr = await req('/api/admin/marketing/verify-transport', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({})
  });
  assert.equal(verifyTr.status, 200);
  assert.equal(verifyTr.data.ok, true);

  // Preview + Test Email (no debe crear logs ni afectar cooldown)
  const mktPreview = await req('/api/admin/marketing/preview', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ state: 'FREE_EXHAUSTED', step: 1 })
  });
  assert.equal(mktPreview.status, 200);
  assert.ok(mktPreview.data.html.includes('Submitt'));

  const beforeTestLogs = (await server.repo.listMarketingLogs({})).length;
  const mktTest = await req('/api/admin/marketing/dispatch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      mode: 'send_test',
      recipientEmail: 'qa@submittcv.com',
      state: 'FREE_EXHAUSTED',
      step: 1
    })
  });
  assert.equal(mktTest.status, 200);
  assert.ok(capturedEmails.at(-1).subject.startsWith('[TEST]'));
  assert.equal((await server.repo.listMarketingLogs({})).length, beforeTestLogs);

  // Dry run -> Send batch -> Cooldown blocks immediate second batch
  const dry1 = await req('/api/admin/marketing/dispatch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ mode: 'dry_run', targetState: 'ALL' })
  });
  assert.equal(dry1.status, 200);
  assert.ok(dry1.data.eligibleCount >= 1);

  const batch1 = await req('/api/admin/marketing/dispatch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ mode: 'send_batch', targetState: 'ALL' })
  });
  assert.equal(batch1.status, 200);
  assert.ok(batch1.data.sentCount >= 1);
  const lastBatchEmail = capturedEmails.at(-1);
  assert.ok(lastBatchEmail.headers['List-Unsubscribe']);
  assert.equal(lastBatchEmail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  // Verificar tracking pixel & click tracking extraídos del HTML enviado
  const openMatch = lastBatchEmail.html.match(/\/api\/marketing\/t\/o\?t=([^"&]+)/);
  const clickMatch = lastBatchEmail.html.match(/\/api\/marketing\/t\/c\?t=([^"&]+)/);
  assert.ok(openMatch?.[1] && clickMatch?.[1], 'El correo debe incluir píxel de apertura y link de clic firmado');
  const openPixelRes = await fetch(`${BASE}/api/marketing/t/o?t=${openMatch[1]}`);
  assert.equal(openPixelRes.status, 200);
  assert.equal(openPixelRes.headers.get('content-type'), 'image/gif');
  const clickRedirRes = await fetch(`${BASE}/api/marketing/t/c?t=${clickMatch[1]}`, { redirect: 'manual' });
  assert.equal(clickRedirRes.status, 302);
  assert.ok(clickRedirRes.headers.get('location')?.startsWith('https://'));
  const badTrackRes = await fetch(`${BASE}/api/marketing/t/c?t=tampered.sig`);
  assert.equal(badTrackRes.status, 400);

  // Segundo dry run inmediato debe devolver 0 por cooldownHours
  const dry2 = await req('/api/admin/marketing/dispatch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ mode: 'dry_run', targetState: 'ALL' })
  });
  assert.equal(dry2.status, 200);
  assert.equal(dry2.data.eligibleCount, 0);

  // Broadcast: recipients + preview + campaign
  const recRes = await req('/api/admin/marketing/recipients', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(recRes.status, 200);
  assert.ok(recRes.data.recipients.length >= 1);

  const bcSend = await req('/api/admin/marketing/broadcast', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      mode: 'send_campaign',
      recipientIds: recRes.data.recipients.map((r) => r.id),
      subject: 'Novedad para {nombre}',
      headline: 'Hola {nombre}',
      bodyText: 'Mensaje de prueba para tu cuenta ({plan}).',
      ctaLabel: 'Ir a Mi Cuenta',
      ctaPathOrUrl: '/cuenta'
    })
  });
  assert.equal(bcSend.status, 200);
  assert.ok(bcSend.data.sentCount >= 1);

  // Logs con filtro OPENED deben reflejar el open/click registrado arriba
  const openedLogsRes = await req('/api/admin/marketing/logs?status=OPENED', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(openedLogsRes.status, 200);
  assert.ok(openedLogsRes.data.logs.length >= 1);
  assert.ok(openedLogsRes.data.logs[0].clickCount >= 1);

  // Rebote duro (550) debe marcar al usuario como marketingBounced y excluirlo de futuros envíos
  bounceTargetEmail = 'zero_cap@outlook.com';
  const bounceBc = await req('/api/admin/marketing/broadcast', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      mode: 'send_campaign',
      recipientIds: ['usr_cap_test'],
      subject: 'Test bounce',
      headline: 'Test',
      bodyText: 'Cuerpo',
      ctaLabel: 'Ir',
      ctaPathOrUrl: '/'
    })
  });
  assert.equal(bounceBc.status, 200);
  assert.equal(bounceBc.data.failedCount, 1);
  const bouncedUserAfter = await server.repo.findUserById('usr_cap_test');
  assert.equal(bouncedUserAfter.marketingBounced, true);
  bounceTargetEmail = '';

  // Baja RFC 8058 One-Click + página /desuscribirse + preferencia en /api/profile/marketing
  const unsubPageRes = await fetch(`${BASE}/desuscribirse`);
  assert.equal(unsubPageRes.status, 200);

  const targetToken = await server.repo.ensureUserUnsubscribeToken(linkedUser.id);
  const unsubGet = await req(`/api/marketing/unsubscribe?token=${encodeURIComponent(targetToken)}`);
  assert.equal(unsubGet.status, 200);
  assert.equal(unsubGet.data.subscribed, true);

  const unsubPost = await fetch(`${BASE}/api/marketing/unsubscribe?token=${encodeURIComponent(targetToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click'
  });
  assert.equal(unsubPost.status, 200);
  const unsubData = await unsubPost.json();
  assert.equal(unsubData.subscribed, false);

  const togglePrefRes = await req('/api/profile/marketing', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ marketingOptIn: true })
  });
  assert.equal(togglePrefRes.status, 200);
  assert.equal(togglePrefRes.data.marketingOptIn, true);

  // Cron endpoint protegido con CRON_SECRET
  const cronDenied = await req('/api/marketing/cron');
  assert.equal(cronDenied.status, 401);
  const cronAllowed = await req('/api/marketing/cron', {
    headers: { Authorization: 'Bearer cron-test-secret-123456' }
  });
  assert.equal(cronAllowed.status, 200);

  // Transaccional al aprobar pago
  const emailsBeforePay = capturedEmails.length;
  const txPay = await server.repo.createPayment({
    id: 'pay_tx_email',
    userId: linkedUser.id,
    userEmail: linkedUser.email,
    planId: 'plus_90',
    planName: 'Plus',
    method: 'yape',
    currency: 'PEN',
    amount: 25,
    creditsGranted: 50,
    referenceCode: '',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  const approveTx = await req(`/api/admin/payments/${txPay.id}/review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'approve' })
  });
  assert.equal(approveTx.status, 200);
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(capturedEmails.length > emailsBeforePay, 'Debe enviar correo transaccional al aprobar el pago');
  assert.ok(capturedEmails.at(-1).subject.includes('Pago confirmado'));

  setEmailTransportOverride(null);
  console.log('✓ Módulo completo de Email Marketing (Ciclo de Vida, Broadcast, Tracking, Bajas, Rebotes, Cron, Transaccionales) verificado');

  // Regresión Bumeran: URL standalone con puntos en el slug de empresa (ej. s.a.c.) y sin .box_detail
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    const { extractSelectedOfferMeta, scanVisibleOfferLinks } = await import('../extension/agent/offer-meta.js');

    const makeEl = (text, extra = {}) => ({
      textContent: text,
      innerText: extra.innerText ?? text,
      offsetParent: extra.offsetParent === undefined ? {} : extra.offsetParent,
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: () => [],
      ...extra
    });

    const bumeranOfferTitle = makeEl('SUPERVISOR HSE - SECTOR GAS');
    const bumeranCompany = makeEl('INTERNATIONAL TESTING INSPECTION & CERTIFICATION PERU S.A.C. - ITIC PERU S.A.C.');
    const bumeranLoc = makeEl('Puno, Puno, Peru');
    const bumeranPostularBtn = makeEl('Postularme');
    const bumeranMain = makeEl(
      'SUPERVISOR HSE - SECTOR GAS INTERNATIONAL TESTING INSPECTION & CERTIFICATION PERU S.A.C. Puno, Puno, Peru Descripción del puesto ITIC Perú S/.3,791.5 Es un aproximado a tu sueldo neto',
      {
        querySelector: (sel) => {
          if (sel.includes('empresa') || sel.includes('company')) return bumeranCompany;
          return null;
        },
        querySelectorAll: (sel) => {
          if (sel.includes('location')) return [bumeranLoc];
          return [];
        }
      }
    );

    globalThis.window = {
      location: {
        href: 'https://www.bumeran.com.pe/empleos/supervisor-hse-sector-gas-international-testing-inspection-amp-certification-peru-s.a.c.-itic-peru-s.a.c.-1118518527.html',
        pathname: '/empleos/supervisor-hse-sector-gas-international-testing-inspection-amp-certification-peru-s.a.c.-itic-peru-s.a.c.-1118518527.html',
        search: '',
        hash: ''
      }
    };
    globalThis.document = {
      title: 'SUPERVISOR HSE - SECTOR GAS - Bumeran',
      body: bumeranMain,
      querySelector: (sel) => {
        if (sel === 'h1' || sel === 'main h1') return bumeranOfferTitle;
        if (sel === 'main') return bumeranMain;
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel.includes('button')) return [bumeranPostularBtn];
        return [];
      }
    };

    const bumeranMeta = extractSelectedOfferMeta();
    assert.equal(bumeranMeta.pageKind, 'job_offer', 'Debe detectar oferta standalone Bumeran aunque la empresa tenga puntos (s.a.c.) en el slug');
    assert.equal(bumeranMeta.heading, 'SUPERVISOR HSE - SECTOR GAS');
    assert.ok(bumeranMeta.company.includes('INTERNATIONAL TESTING INSPECTION'));
    assert.equal(bumeranMeta.salary, '', 'No debe confundir el aproximado de sueldo neto de Bumeran con sueldo ofrecido');
    assert.equal(bumeranMeta.alreadyApplied, false);
    assert.ok(bumeranMeta.jobSummary.includes('SUPERVISOR HSE - SECTOR GAS'));

    // Oferta Bumeran standalone con slug sin -id numérico, CTA position:fixed (offsetParent:null), #ficha-detalle y bloque "Empleos relacionados"
    const fixedApplyBtn = makeEl('Postularme', { offsetParent: null });
    const relatedLink = {
      href: 'https://www.bumeran.com.pe/empleos/otro-aviso-relacionado-9999999.html',
      textContent: 'Otro aviso relacionado',
      offsetParent: {},
      closest: (sel) => (sel.includes('relacionad') || sel.includes('related') ? {} : null),
      getBoundingClientRect: () => ({ width: 200, height: 40 })
    };
    globalThis.window = {
      location: {
        hostname: 'www.bumeran.com.pe',
        href: 'https://www.bumeran.com.pe/empleos/ingeniero-seguridad-mineria-subterranea-manpowergroup.html',
        pathname: '/empleos/ingeniero-seguridad-mineria-subterranea-manpowergroup.html',
        search: '',
        hash: ''
      },
      getComputedStyle: (el) => (
        el === fixedApplyBtn
          ? { display: 'inline-flex', visibility: 'visible', position: 'fixed' }
          : { display: 'block', visibility: 'visible', position: 'static' }
      )
    };
    const fichaEl = makeEl(
      'Ingeniero de Seguridad - Minería Subterránea Proyecto Inmaculada descripción completa del puesto minería subterránea',
      { innerText: 'Ingeniero de Seguridad - Minería Subterránea Proyecto Inmaculada descripción completa del puesto minería subterránea' }
    );
    globalThis.document = {
      title: 'Ingeniero de Seguridad - Bumeran',
      body: fichaEl,
      querySelector: (sel) => {
        if (sel.includes('#ficha-detalle') && !sel.includes('h1')) return fichaEl;
        if (sel === 'h1' || sel === 'main h1' || sel === '#ficha-detalle h1') return makeEl('Ingeniero de Seguridad - Minería Subterránea');
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel.includes('button')) return [fixedApplyBtn];
        if (sel.includes('a[href]')) return [relatedLink];
        return [];
      }
    };
    const fixedBumeranMeta = extractSelectedOfferMeta();
    assert.equal(fixedBumeranMeta.pageKind, 'job_offer', 'Debe detectar oferta standalone Bumeran con CTA fixed y sin -id numérico');
    assert.equal(fixedBumeranMeta.heading, 'Ingeniero de Seguridad - Minería Subterránea');
    assert.equal(scanVisibleOfferLinks().items.length, 0, 'Oferta standalone Bumeran no debe reportar Empleos relacionados como lote');

    // En página de búsqueda de Bumeran (/empleos-busqueda-*.html) sin oferta seleccionada sigue siendo portal_browse
    globalThis.window.location = {
      href: 'https://www.bumeran.com.pe/empleos-busqueda-hse.html',
      pathname: '/empleos-busqueda-hse.html',
      search: '',
      hash: ''
    };
    globalThis.document.querySelector = (sel) => (sel === 'h1' ? makeEl('42 empleos para la búsqueda "hse"') : null);
    globalThis.document.querySelectorAll = () => [];
    const bumeranSearchMeta = extractSelectedOfferMeta();
    assert.equal(bumeranSearchMeta.pageKind, 'portal_browse');
    console.log('✓ Detección de ofertas Bumeran con puntos en slug y sin detailRoot verificada');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }

  // Regresión mejoras OSS: corte 80/20 de outlineText, detección modal Bumeran + controles bajo vh y validationHints en history
  const { clipOutlineHeadTail: serverClipOutline } = await import('../server/llm-gateway.js');
  const { clipOutlineHeadTail: extClipOutline } = await import('../extension/shared/dom-utils.js');
  const longLines = [
    '[1] textbox "Pregunta inicial"',
    ...Array.from({ length: 120 }, (_, i) => `Descripción larga línea ${i} con relleno de requisitos extensos del puesto`),
    '[99] button "Enviar mi CV"'
  ].join('\n');
  for (const clipFn of [serverClipOutline, extClipOutline]) {
    const clipped = clipFn(longLines, 1200);
    assert.ok(clipped.length <= 1200, 'El recorte 80/20 debe respetar el presupuesto máximo');
    assert.ok(clipped.includes('[1] textbox "Pregunta inicial"'), 'Debe conservar controles iniciales');
    assert.ok(clipped.includes('[99] button "Enviar mi CV"'), 'Debe conservar botón final en la cola (tail 20%)');
    assert.ok(clipped.includes('líneas intermedias omitidas'));
  }

  const prevWinSom = globalThis.window;
  const prevDocSom = globalThis.document;
  const prevNodeFilter = globalThis.NodeFilter;
  const prevShadowRoot = globalThis.ShadowRoot;
  try {
    globalThis.ShadowRoot = class {};
    const { scanExtraClickableIcons } = await import('../extension/agent/som-overlay.js');
    const createNode = ({ tag, attrs = {}, text = '', rect, style = {} }) => {
      const n = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        children: [],
        attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })),
        ownerDocument: null,
        parentElement: null,
        parentNode: null,
        innerText: text,
        textContent: text,
        disabled: false,
        isContentEditable: false,
        value: attrs.value || '',
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        hasAttribute: (k) => k in attrs,
        setAttribute: (k, v) => { attrs[k] = String(v); },
        removeAttribute: (k) => { delete attrs[k]; },
        getBoundingClientRect: () => ({ left: rect.x - rect.w / 2, top: rect.y - rect.h / 2, right: rect.x + rect.w / 2, bottom: rect.y + rect.h / 2, width: rect.w, height: rect.h }),
        matches: (sel) => (tag === 'div' && sel.includes('modal') && String(attrs.class || '').includes('modal')),
        closest: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        contains: (other) => n === other || n.children.includes(other),
        __style: { display: 'block', visibility: 'visible', opacity: '1', cursor: 'auto', position: 'static', zIndex: '0', ...style }
      };
      return n;
    };

    const modalCloseBtn = createNode({ tag: 'button', text: 'Cerrar modal de postulación y aviso', rect: { x: 880, y: 120, w: 32, h: 32 }, style: { cursor: 'pointer' } });
    const modalRadioInput = createNode({ tag: 'input', attrs: { type: 'radio', name: 'colegiatura' }, rect: { x: 510, y: 200, w: 12, h: 12 } });
    modalRadioInput.checked = false;
    const modalRadioLabel = createNode({ tag: 'label', text: 'Si', rect: { x: 540, y: 200, w: 80, h: 28 }, style: { cursor: 'pointer' } });
    modalRadioLabel.control = modalRadioInput;
    const modalQ1 = createNode({ tag: 'textarea', attrs: { placeholder: '¿Disponibilidad inmediata?' }, rect: { x: 640, y: 260, w: 400, h: 60 } });
    const modalQ2 = createNode({ tag: 'textarea', attrs: { placeholder: '¿Experiencia en alta tensión?' }, rect: { x: 640, y: 920, w: 400, h: 60 } });
    const modalSubmit = createNode({ tag: 'button', text: 'Responder', rect: { x: 640, y: 1020, w: 140, h: 42 }, style: { cursor: 'pointer' } });
    const bgFollowBtn = createNode({ tag: 'button', text: 'Seguir empresa', rect: { x: 200, y: 180, w: 120, h: 36 }, style: { cursor: 'pointer' } });

    const bumeranModal = createNode({
      tag: 'div',
      attrs: { class: 'sc-ModalWrapper' },
      rect: { x: 640, y: 360, w: 560, h: 620 },
      style: { position: 'fixed', zIndex: '100' }
    });
    bumeranModal.children = [modalCloseBtn, modalRadioLabel, modalQ1, modalQ2, modalSubmit];
    for (const c of bumeranModal.children) {
      c.parentElement = bumeranModal;
      c.parentNode = bumeranModal;
    }
    modalRadioInput.ownerDocument = bumeranModal.ownerDocument;
    bumeranModal.querySelectorAll = (sel) => {
      if (sel.includes('textarea') && sel.includes('button')) return [modalCloseBtn, modalRadioLabel, modalQ1, modalQ2, modalSubmit];
      if (sel.includes('textarea')) return [modalQ1, modalQ2];
      if (sel.includes('button')) return [modalCloseBtn, modalSubmit];
      return [];
    };

    const docStub = {
      body: createNode({ tag: 'body', rect: { x: 640, y: 360, w: 1280, h: 720 } }),
      documentElement: null,
      elementFromPoint: (_x, y) => (Math.abs(y - 200) <= 20 ? modalRadioLabel : modalCloseBtn),
      getComputedStyle: (el) => el.__style,
      querySelectorAll: (sel) => {
        if (sel.includes('Modal')) return [bumeranModal];
        return [];
      },
      createTreeWalker: (root) => {
        const flat = root === bumeranModal ? [bumeranModal, ...bumeranModal.children] : [bgFollowBtn];
        let idx = 0;
        return {
          currentNode: flat[0],
          nextNode: () => (++idx < flat.length ? flat[idx] : null)
        };
      }
    };
    docStub.defaultView = { innerWidth: 1280, innerHeight: 720, getComputedStyle: (el) => el.__style };
    for (const node of [bumeranModal, ...bumeranModal.children, bgFollowBtn, docStub.body]) {
      node.ownerDocument = docStub;
    }

    globalThis.NodeFilter = { SHOW_ELEMENT: 1 };
    globalThis.window = docStub.defaultView;
    globalThis.document = docStub;

    const somOut = scanExtraClickableIcons([], 1, true);
    assert.equal(somOut.modalScoped, true, 'Debe detectar modal fixed de Bumeran aunque no use role=dialog');
    const names = somOut.extras.map((e) => e.placeholder || e.name);
    assert.ok(!names.some((n) => n.includes('Seguir empresa')), 'No debe incluir botones de fondo fuera del modal');
    assert.ok(names.some((n) => n.includes('alta tensión')), 'Debe capturar pregunta debajo de vh (720px) dentro del modal');
    assert.ok(names.some((n) => n === 'Responder'), 'Debe capturar botón Responder debajo de vh dentro del modal');
    const radioExtra = somOut.extras.find((e) => e.role === 'radio' && e.name === 'Si');
    assert.equal(radioExtra?.checked, false, 'Debe exponer checked=false en radios del modal');
    assert.ok(somOut.outlineText.includes('checked=false'), 'El outline AX debe mostrar estado checked de radios');
    assert.ok(somOut.outlineText.includes('Responder'));
  } finally {
    if (prevWinSom === undefined) delete globalThis.window;
    else globalThis.window = prevWinSom;
    if (prevDocSom === undefined) delete globalThis.document;
    else globalThis.document = prevDocSom;
    if (prevNodeFilter === undefined) delete globalThis.NodeFilter;
    else globalThis.NodeFilter = prevNodeFilter;
    if (prevShadowRoot === undefined) delete globalThis.ShadowRoot;
    else globalThis.ShadowRoot = prevShadowRoot;
  }

  let historyWithValidation = null;
  let valTick = 0;
  const prevFetchVal = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/agent/step') && init?.body) {
      const parsedBody = JSON.parse(init.body);
      if (parsedBody.history?.length) historyWithValidation = parsedBody.history;
    }
    return prevFetchVal(url, init);
  };
  try {
    const valLoop = await runAgentJobLoop({
      tabId: 2,
      portal: 'bumeran',
      apiBase: BASE,
      token: userToken,
      strictMatch: false,
      reviewBeforeSubmit: false,
      interactive: true,
      observeTabFn: async () => {
        valTick += 1;
        if (valTick <= 2) {
          return {
            ok: true,
            refs: { 9: { ref: 9, role: 'button', name: 'Enviar mi CV' } },
            outlineText: '[9] button "Enviar mi CV"',
            digest: { url: 'https://www.bumeran.com.pe/empleos/val-test-1111111.html', fullUrl: 'https://www.bumeran.com.pe/empleos/val-test-1111111.html', pageKind: 'job_offer', heading: 'Ing. Prueba' }
          };
        }
        return {
          ok: true,
          refs: {},
          outlineText: '',
          digest: { url: 'https://www.bumeran.com.pe/empleos/val-test-1111111.html', fullUrl: 'https://www.bumeran.com.pe/empleos/val-test-1111111.html', alreadyApplied: true, textDigest: '¡Postulación enviada!' }
        };
      },
      actOnTabFn: async () => ({
        ok: true,
        receipts: [{ op: 'click', ref: 9, ok: true }],
        evidence: { urlChanged: false, contentChanged: false, validationHints: ['validation: Ingresa solo números'] }
      })
    });
    assert.ok(['applied', 'stalled', 'skipped'].includes(valLoop.status));
    assert.ok(Array.isArray(historyWithValidation?.[0]?.validationHints), 'Debe enviar validationHints al historial del siguiente turno');
    assert.equal(historyWithValidation[0].validationHints[0], 'validation: Ingresa solo números');

    // Regresión: scroll/radio con stateChanged/scrollChanged no estanca prematuramente; estancamiento real expone canRetry y motivo
    let retryStepCount = 0;
    let finishedRetryMeta = null;
    const prevFetchStall = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/api/agent/step')) {
        retryStepCount += 1;
        if (retryStepCount <= 3) {
          return new Response(JSON.stringify({
            reservationId: 'res_test_retry',
            result: {
              status: 'continue',
              thought: 'Scroll en modal',
              uiStatus: 'Revisando preguntas...',
              actions: [{ op: 'scroll', direction: 'down' }]
            }
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          reservationId: 'res_test_retry',
          result: {
            status: 'continue',
            thought: 'Click enviar',
            uiStatus: 'Enviando...',
            actions: [{ op: 'click', ref: 9 }]
          }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (String(url).includes('/api/apply/refund')) {
        return new Response(JSON.stringify({ ok: true, creditsBalance: 10 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return prevFetchStall(url, init);
    };
    try {
      const stallLoop = await runAgentJobLoop({
        tabId: 3,
        portal: 'bumeran',
        apiBase: BASE,
        token: userToken,
        strictMatch: false,
        reviewBeforeSubmit: false,
        interactive: true,
        observeTabFn: async () => ({
          ok: true,
          refs: { 9: { ref: 9, role: 'button', name: 'Responder' } },
          outlineText: '[9] button "Responder"',
          digest: { url: 'https://www.bumeran.com.pe/empleos/retry-test-2222222.html', fullUrl: 'https://www.bumeran.com.pe/empleos/retry-test-2222222.html', pageKind: 'job_offer', heading: 'Ing. Retry' }
        }),
        actOnTabFn: async (_t, acts) => {
          if (acts[0]?.op === 'scroll') {
            return { ok: true, receipts: [{ op: 'scroll', ok: true }], evidence: { urlChanged: false, contentChanged: false, scrollChanged: true } };
          }
          return { ok: true, receipts: [{ op: 'click', ref: 9, ok: true }], evidence: { urlChanged: false, contentChanged: false, validationHints: ['sin responder: Colegiatura'] } };
        },
        callbacks: {
          onFinish: (title, body, tone, opts) => {
            finishedRetryMeta = { title, body, tone, opts };
          }
        }
      });
      assert.equal(retryStepCount, 6, 'Los 3 scrolls efectivos no deben activar loop; debe fallar recién al repetir click sin avance');
      assert.equal(stallLoop.status, 'stalled');
      assert.equal(finishedRetryMeta?.tone, 'warn');
      assert.equal(finishedRetryMeta?.opts?.canRetry, true);
      assert.ok(finishedRetryMeta?.body?.includes('sin responder: Colegiatura'));
    } finally {
      globalThis.fetch = prevFetchStall;
    }
    console.log('✓ Mejoras OSS (corte 80/20, modal Bumeran bajo vh y validationHints) verificadas');
  } finally {
    globalThis.fetch = prevFetchVal;
  }

  // Gestión completa de usuarios en Admin: asignar plan (y créditos), restablecer contraseña (un solo uso) y eliminar
  const adminOverviewNow = await req('/api/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(adminOverviewNow.status, 200);
  assert.ok(Array.isArray(adminOverviewNow.data.plans) && adminOverviewNow.data.plans.length === 5);
  const adminSelfUser = adminOverviewNow.data.users.find((u) => u.role === 'admin');
  assert.ok(adminSelfUser?.id);

  const nonAdminPlan = await req('/api/admin/users/usr_cap_test/plan', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ planId: 'plus_90' })
  });
  assert.equal(nonAdminPlan.status, 403);

  const badPlanAssign = await req('/api/admin/users/usr_cap_test/plan', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ planId: 'plan_inexistente' })
  });
  assert.equal(badPlanAssign.status, 400);

  const assignedPlan = await req('/api/admin/users/usr_cap_test/plan', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ planId: 'plus_90' })
  });
  assert.equal(assignedPlan.status, 200);
  assert.equal(assignedPlan.data.user.planId, 'plus_90');
  assert.equal(assignedPlan.data.user.creditsBalance, 120);
  assert.equal(assignedPlan.data.user.dailyLimit, 20);
  assert.ok(Date.parse(assignedPlan.data.user.creditsExpiresAt) > Date.now() + 25 * 86_400_000);

  const resetReq = await req('/api/admin/users/usr_cap_test/password-reset', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(resetReq.status, 200);
  assert.equal(resetReq.data.sent, false);
  assert.ok(resetReq.data.resetUrl.includes('reset_token='));
  const resetToken = new URL(resetReq.data.resetUrl).searchParams.get('reset_token');
  assert.ok(resetToken);

  // El token de reset no debe servir como sesión Bearer normal
  const resetAsSession = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${resetToken}` }
  });
  assert.equal(resetAsSession.status, 401);

  const resetApply = await req('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token: resetToken, password: 'nuevaClaveSegura99' })
  });
  assert.equal(resetApply.status, 200);

  const oldPassLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'zero_cap@outlook.com', password: 'password123' })
  });
  assert.equal(oldPassLogin.status, 401);

  const newPassLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'zero_cap@outlook.com', password: 'nuevaClaveSegura99' })
  });
  assert.equal(newPassLogin.status, 200);

  // El mismo reset_token ya usado debe invalidarse automáticamente
  const replayReset = await req('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token: resetToken, password: 'otraClave999' })
  });
  assert.equal(replayReset.status, 400);

  const forgotRes = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: 'no_existe@correo.pe' })
  });
  assert.equal(forgotRes.status, 200);

  // Borrado protegido de admins/self y borrado limpio de usuarios normales
  const deleteSelf = await req(`/api/admin/users/${encodeURIComponent(adminSelfUser.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(deleteSelf.status, 400);

  const deleteNonAdminAuth = await req('/api/admin/users/usr_cap_test', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(deleteNonAdminAuth.status, 403);

  const deleteUserOk = await req('/api/admin/users/usr_cap_test', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(deleteUserOk.status, 200);
  assert.equal(deleteUserOk.data.deletedUserId, 'usr_cap_test');

  const deletedLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'zero_cap@outlook.com', password: 'nuevaClaveSegura99' })
  });
  assert.equal(deletedLogin.status, 401);

  const overviewAfterDelete = await req('/api/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(overviewAfterDelete.data.users.some((u) => u.id === 'usr_cap_test'), false);

  // Sprint 2 Growth: página /alianzas, consultas B2B, afiliados (30% + bono comprador), vouchers B2B y referidos (+15 envíos)
  const alianzasHtmlRes = await fetch(`${BASE}/alianzas`);
  assert.equal(alianzasHtmlRes.status, 200);
  const alianzasHtml = await alianzasHtmlRes.text();
  assert.ok(alianzasHtml.includes('data-page="alliances"'));

  const inquiryRes = await req('/api/growth/inquiry', {
    method: 'POST',
    body: JSON.stringify({
      type: 'school',
      name: 'Coord. Empleabilidad',
      email: 'empleabilidad@uni-ejemplo.pe',
      phone: '999111222',
      orgName: 'Universidad Ejemplo',
      volume: '80 egresados',
      message: 'Queremos piloto para promoción 2026.'
    })
  });
  assert.equal(inquiryRes.status, 201);
  assert.equal(inquiryRes.data.ok, true);

  const nonAdminGrowth = await req('/api/admin/growth/overview', {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(nonAdminGrowth.status, 403);

  const createAffRes = await req('/api/admin/growth/affiliates', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      code: 'carlos',
      partnerName: 'Carlos Creador',
      partnerEmail: 'carlos_creador@gmail.com',
      partnerPhone: '988777666',
      commissionPct: 30,
      buyerBonusCredits: 10,
      active: true
    })
  });
  assert.equal(createAffRes.status, 200);
  assert.equal(createAffRes.data.partner.code, 'CARLOS');

  const checkAffPublic = await req('/api/growth/code?code=carlos');
  assert.equal(checkAffPublic.status, 200);
  assert.equal(checkAffPublic.data.valid, true);
  assert.equal(checkAffPublic.data.buyerBonusCredits, 10);

  // Registro referido por usuario + checkout con código creador + comisión + mark-paid
  const growthPassHash = await makePasswordHash('password123');
  await server.repo.createUserWithBootstrap({
    id: 'usr_inviter_growth',
    email: 'inviter_growth@gmail.com',
    canonicalEmail: 'inviter_growth@gmail.com',
    fullName: 'Inviter Growth',
    passwordHash: growthPassHash,
    freePlan: { credits: 10, dailyLimit: 5 }
  });
  const inviterLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'inviter_growth@gmail.com', password: 'password123' })
  });
  assert.equal(inviterLogin.status, 200);
  const inviterToken = inviterLogin.data.token;
  const inviterSummary0 = await req('/api/growth/referral-summary', {
    headers: { Authorization: `Bearer ${inviterToken}` }
  });
  assert.equal(inviterSummary0.status, 200);
  assert.ok(inviterSummary0.data.referralCode);

  await server.repo.createUserWithBootstrap({
    id: 'usr_invitee_growth',
    email: 'invitee_growth@gmail.com',
    canonicalEmail: 'invitee_growth@gmail.com',
    fullName: 'Invitee Growth',
    passwordHash: growthPassHash,
    freePlan: { credits: 10, dailyLimit: 5 },
    referredBy: inviterSummary0.data.referralCode
  });
  const inviteeLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'invitee_growth@gmail.com', password: 'password123' })
  });
  assert.equal(inviteeLogin.status, 200);
  const inviteeToken = inviteeLogin.data.token;

  // Subimos perfil + registramos 1era postulación aplicada -> inviter gana +15
  await req('/api/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${inviteeToken}` },
    body: JSON.stringify({
      profile: { fullName: 'Invitado Test', yearsExperience: 2, skills: ['Excel'] },
      preferences: { district: 'Lima' }
    })
  });
  const firstApplyRes = await req('/api/apply/log', {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviteeToken}` },
    body: JSON.stringify({
      portal: 'bumeran',
      jobTitle: 'Analista Jr',
      companyName: 'Empresa Test',
      jobUrl: 'https://www.bumeran.com.pe/empleos/analista-jr-999111.html',
      status: 'applied'
    })
  });
  assert.equal(firstApplyRes.status, 201);

  const inviterSummary1 = await req('/api/growth/referral-summary', {
    headers: { Authorization: `Bearer ${inviterToken}` }
  });
  assert.equal(inviterSummary1.data.rewardedCount, 1);
  assert.equal(inviterSummary1.data.creditsEarnedTotal, 15);
  const inviterMe = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${inviterToken}` }
  });
  assert.equal(inviterMe.data.user.creditsBalance, 25);

  // Checkout manual pendiente con código CARLOS -> al aprobar, comprador recibe plan + 10 bono y afiliado suma comisión 30%
  const affCheckout = await req('/api/billing/checkout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviteeToken}` },
    body: JSON.stringify({ planId: 'plus_90', method: 'mercadopago', affiliateCode: 'CARLOS' })
  });
  assert.equal(affCheckout.status, 200);
  assert.equal(affCheckout.data.payment.affiliateCode, 'CARLOS');
  assert.equal(affCheckout.data.payment.creditsGranted, 130);
  assert.equal(affCheckout.data.payment.commissionPen, 7.5);

  const affApprove = await req(`/api/admin/payments/${encodeURIComponent(affCheckout.data.payment.id)}/review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'approve' })
  });
  assert.equal(affApprove.status, 200);
  const inviteeMe = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${inviteeToken}` }
  });
  assert.equal(inviteeMe.data.user.creditsBalance, 130);

  // Bloqueo de auto-referido por email igual al de partnerEmail
  await server.repo.createUserWithBootstrap({
    id: 'usr_creator_self',
    email: 'carlos_creador@gmail.com',
    canonicalEmail: 'carlos_creador@gmail.com',
    fullName: 'Carlos Creador',
    passwordHash: growthPassHash,
    freePlan: { credits: 10, dailyLimit: 5 }
  });
  const selfAffLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'carlos_creador@gmail.com', password: 'password123' })
  });
  assert.equal(selfAffLogin.status, 200);
  const selfAffCheckout = await req('/api/billing/checkout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${selfAffLogin.data.token}` },
    body: JSON.stringify({ planId: 'pack_30', method: 'mercadopago', affiliateCode: 'CARLOS' })
  });
  assert.equal(selfAffCheckout.status, 200);
  assert.equal(selfAffCheckout.data.payment.affiliateCode, '');
  assert.equal(selfAffCheckout.data.payment.commissionPen, 0);

  const growthOv1 = await req('/api/admin/growth/overview', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(growthOv1.status, 200);
  const carlosStats = growthOv1.data.affiliatePartners.find((p) => p.code === 'CARLOS');
  assert.equal(carlosStats.salesCount, 1);
  assert.equal(carlosStats.unpaidCommissionPen, 7.5);
  assert.ok(growthOv1.data.partnerInquiries.some((i) => i.orgName === 'Universidad Ejemplo'));

  const markPaidRes = await req('/api/admin/growth/affiliates/CARLOS/mark-paid', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(markPaidRes.status, 200);
  assert.equal(markPaidRes.data.updatedCount, 1);

  // Lote B2B: crear, canjear, bloquear re-uso del código y bloquear segundo código del mismo lote por mismo usuario
  const batchRes = await req('/api/admin/growth/vouchers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      batchName: 'UPN-2026-COHORTE1',
      partnerOrg: 'UPN',
      planId: 'pack_30',
      count: 2,
      durationDays: 30,
      codePrefix: 'UPN'
    })
  });
  assert.equal(batchRes.status, 201);
  assert.equal(batchRes.data.count, 2);
  const [voucher1, voucher2] = batchRes.data.vouchers;

  const redeem1 = await req('/api/billing/redeem-voucher', {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviterToken}` },
    body: JSON.stringify({ code: voucher1.code })
  });
  assert.equal(redeem1.status, 200);
  assert.equal(redeem1.data.voucher.creditsAmount, 60);
  assert.equal(redeem1.data.user.creditsBalance, 85);

  const redeemSameBatch = await req('/api/billing/redeem-voucher', {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviterToken}` },
    body: JSON.stringify({ code: voucher2.code })
  });
  assert.equal(redeemSameBatch.status, 409);

  const redeemUsedCode = await req('/api/billing/redeem-voucher', {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviteeToken}` },
    body: JSON.stringify({ code: voucher1.code })
  });
  assert.equal(redeemUsedCode.status, 409);

  // Sprint 3: /evaluar-cv (público) + Pack Acelerador S/ 79 (60 días) + Generador CV ATS en PDF
  const evalHtmlRes = await fetch(`${BASE}/evaluar-cv`);
  assert.equal(evalHtmlRes.status, 200);
  const evalHtml = await evalHtmlRes.text();
  assert.ok(evalHtml.includes('data-page="evaluate-cv"'));

  const [mxHtmlRes, coHtmlRes] = await Promise.all([fetch(`${BASE}/mexico`), fetch(`${BASE}/colombia`)]);
  assert.equal(mxHtmlRes.status, 200);
  assert.equal(coHtmlRes.status, 200);
  const [mxHtml, coHtml] = await Promise.all([mxHtmlRes.text(), coHtmlRes.text()]);
  assert.ok(mxHtml.includes('hreflang="es-MX"') && mxHtml.includes('hreflang="es-PE"'));
  assert.ok(coHtml.includes('hreflang="es-CO"') && coHtml.includes('hreflang="es-MX"'));

  const atsSeedPdf = buildCleanAtsCvPdfBuffer({
    profile: {
      fullName: 'Lucía Fernández Quispe',
      headline: 'Analista Contable Senior',
      phone: '999555444',
      email: 'lucia.fernandez@ejemplo.pe',
      district: 'Lima',
      yearsExperience: 5,
      recentExperience: 'Contadora en Estudios Perú SAC (2021 - 2025). Redujo tiempos de cierre mensual en 22%.',
      skills: ['SAP', 'Excel', 'CONCAR', 'SUNAT'],
      education: 'Universidad Nacional Mayor de San Marcos - Contabilidad (2018)'
    },
    prefs: { district: 'Lima', availability: 'Inmediata' }
  });
  const evalApiRes = await req('/api/public/evaluate-cv', {
    method: 'POST',
    body: JSON.stringify({
      fileName: 'cv-lucia.pdf',
      pdfBase64: `data:application/pdf;base64,${atsSeedPdf.toString('base64')}`,
      targetRole: 'Analista Contable Tributario',
      targetCountry: 'PE'
    })
  });
  assert.equal(evalApiRes.status, 200);
  assert.equal(evalApiRes.data.ok, true);
  assert.equal(evalApiRes.data.evaluation.provider, 'deterministic');
  assert.ok(evalApiRes.data.evaluation.score >= 50 && evalApiRes.data.evaluation.score <= 100);
  assert.ok(Array.isArray(evalApiRes.data.evaluation.checks) && evalApiRes.data.evaluation.checks.length >= 4);
  assert.ok(typeof evalApiRes.data.evaluation.extractedPreview === 'string' && evalApiRes.data.evaluation.extractedPreview.length > 40);
  assert.ok(Array.isArray(evalApiRes.data.evaluation.missingKeywords));
  assert.ok(evalApiRes.data.evaluation.missingKeywords.includes('tributario'));

  const [compareHtmlRes, hubHtmlRes, oldDoorwayRes, loginHtmlRes] = await Promise.all([
    fetch(`${BASE}/comparar-herramientas-cv-computrabajo`),
    fetch(`${BASE}/cv-ats`),
    fetch(`${BASE}/cv-ats/contabilidad-finanzas`),
    fetch(`${BASE}/login`)
  ]);
  assert.equal(compareHtmlRes.status, 200);
  assert.equal(hubHtmlRes.status, 200);
  assert.equal(oldDoorwayRes.status, 404);
  assert.equal(loginHtmlRes.status, 200);
  const loginHtml = await loginHtmlRes.text();
  assert.ok(loginHtml.includes('noindex'));

  const evalOfferRes = await req('/api/public/evaluate-cv', {
    method: 'POST',
    body: JSON.stringify({
      fileName: 'cv-lucia.pdf',
      pdfBase64: `data:application/pdf;base64,${atsSeedPdf.toString('base64')}`,
      targetRole: 'Analista Contable',
      targetCountry: 'PE',
      jobDescription: 'Requisitos: 3 anos de experiencia en SAP, CONCAR, Excel avanzado, conciliaciones bancarias y Power BI para reportes financieros.'
    })
  });
  assert.equal(evalOfferRes.status, 200);
  assert.equal(evalOfferRes.data.evaluation.provider, 'deterministic');
  const jm = evalOfferRes.data.evaluation.jobMatch;
  assert.ok(jm && jm.totalTerms >= 4, 'Debe extraer requisitos clave de la vacante pegada');
  assert.ok(jm.matchedTerms.includes('SAP') && jm.matchedTerms.includes('CONCAR') && jm.matchedTerms.includes('Excel'));
  assert.ok(jm.missingTerms.includes('Power BI'));
  assert.ok(jm.experienceHint.includes('3'));
  assert.ok(evalOfferRes.data.evaluation.checks.some((c) => c.id === 'job_offer'));

  // Bloqueo de CV ATS si no tiene accelerator_250 ni admin
  const lockedAtsRes = await fetch(`${BASE}/api/profile/ats-cv`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviterToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  assert.equal(lockedAtsRes.status, 402);

  // Activar Pack Acelerador (S/ 79, 250 créditos, 60 días) y descargar PDF ATS real
  const accelCheckout = await req('/api/billing/checkout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviterToken}` },
    body: JSON.stringify({ planId: 'accelerator_250', method: 'mercadopago' })
  });
  assert.equal(accelCheckout.status, 200);
  assert.equal(accelCheckout.data.payment.durationDays, 60);
  const accelApprove = await req(`/api/admin/payments/${encodeURIComponent(accelCheckout.data.payment.id)}/review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'approve' })
  });
  assert.equal(accelApprove.status, 200);

  const inviterAccelMe = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${inviterToken}` }
  });
  assert.equal(inviterAccelMe.data.user.planId, 'accelerator_250');
  assert.equal(inviterAccelMe.data.user.creditsBalance, 250);
  const expiresDeltaDays = (Date.parse(inviterAccelMe.data.user.creditsExpiresAt) - Date.now()) / (24 * 60 * 60 * 1000);
  assert.ok(expiresDeltaDays > 55 && expiresDeltaDays < 62, `Pack Acelerador debe durar ~60 días (fue ${expiresDeltaDays})`);

  await req('/api/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${inviterToken}` },
    body: JSON.stringify({
      profile: { fullName: 'Mateo Quispe Ñaupa', yearsExperience: 4, skills: ['SAP', 'Excel', 'Logística'] },
      preferences: { district: 'Arequipa', availability: 'Inmediata' }
    })
  });
  const downloadAtsRes = await fetch(`${BASE}/api/profile/ats-cv`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${inviterToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetRole: 'Jefe de Almacén' })
  });
  assert.equal(downloadAtsRes.status, 200);
  assert.equal(downloadAtsRes.headers.get('content-type'), 'application/pdf');
  const downloadedPdfBuf = Buffer.from(await downloadAtsRes.arrayBuffer());
  assert.ok(downloadedPdfBuf.subarray(0, 8).toString('ascii').startsWith('%PDF-1.4'));
  const roundtripText = await extractTextFromPdfBase64(downloadedPdfBuf.toString('base64'));
  assert.ok(roundtripText.text.includes('Mateo Quispe'));
  assert.ok(roundtripText.text.includes('Jefe de Almac'));

  // Captura de lead en /evaluar-cv -> almacenamiento, bloqueo temporal y visibilidad en Marketing Broadcast
  const disposableLead = await req('/api/public/evaluate-cv/lead', {
    method: 'POST',
    body: JSON.stringify({ email: 'trampa@mailinator.com', score: 40 })
  });
  assert.equal(disposableLead.status, 400);

  const okLead = await req('/api/public/evaluate-cv/lead', {
    method: 'POST',
    body: JSON.stringify({
      email: 'lead_ats_movil@gmail.com',
      targetRole: 'Analista Contable',
      targetCountry: 'MX',
      score: 64,
      summary: 'Falta incluir cifras e indicadores.',
      issues: ['Sin cifras medibles'],
      missingKeywords: ['conciliaciones']
    })
  });
  assert.equal(okLead.status, 201);
  assert.equal(okLead.data.ok, true);

  const mktLeadRecRes = await req('/api/admin/marketing/recipients', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(mktLeadRecRes.status, 200);
  const evalLeadRec = mktLeadRecRes.data.recipients.find((r) => r.email === 'lead_ats_movil@gmail.com');
  assert.ok(evalLeadRec, 'Lead de /evaluar-cv debe figurar en /admin Marketing');
  assert.equal(evalLeadRec.lifecycleState, 'CV_EVAL_LEAD');

  // Regresión anti-multicuentas en merge-portal + atribución y panel /admin completo
  await server.repo.createUserWithBootstrap({
    id: 'usr_merge_orig',
    email: 'merge_original@outlook.com',
    canonicalEmail: 'merge_original@outlook.com',
    fullName: 'Original Merge',
    passwordHash: await makePasswordHash('password123'),
    freePlan: { credits: 10, dailyLimit: 10 }
  });
  await server.repo.upsertProfile('usr_merge_orig', {
    fileName: 'cv_orig_merge.pdf',
    extractionMethod: 'text',
    rawText: 'CV original Ingeniero HSE con experiencia minera en Peru y Arequipa ' + 'Z'.repeat(50),
    pdfBase64: '',
    structured: { fullName: 'Diego Original', phone: '+51 987 654 321' },
    preferences: {}
  });
  await server.repo.createUserWithBootstrap({
    id: 'usr_merge_dup',
    email: 'merge_clon@outlook.com',
    canonicalEmail: 'merge_clon@outlook.com',
    fullName: 'Clon Merge',
    passwordHash: await makePasswordHash('password123'),
    freePlan: { credits: 10, dailyLimit: 10 }
  });
  const mergeDupLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'merge_clon@outlook.com', password: 'password123' })
  });
  assert.equal(mergeDupLogin.status, 200);
  const mergeDupRes = await req('/api/profile/merge-portal', {
    method: 'POST',
    headers: { Authorization: `Bearer ${mergeDupLogin.data.token}` },
    body: JSON.stringify({
      portalName: 'Bumeran',
      portalText: 'CV original Ingeniero HSE con experiencia minera en Peru y Arequipa ' + 'Z'.repeat(50)
    })
  });
  assert.equal(mergeDupRes.status, 402, 'Debe bloquear bono gratis en merge-portal si el teléfono ya usó free trial');
  const mergeDupAfter = await server.repo.findUserById('usr_merge_dup');
  assert.equal(mergeDupAfter.creditsBalance, 0);

  const meNoNetwork = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(meNoNetwork.status, 200);
  assert.equal(meNoNetwork.data.user.signupNetwork, undefined);

  const adminOverviewFull = await req('/api/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(adminOverviewFull.status, 200);
  const regOverviewRow = adminOverviewFull.data.users.find((u) => u.id === reg.data.user.id);
  assert.equal(regOverviewRow.signupSource, 'seo-evaluar-cv');
  assert.equal(regOverviewRow.signupLandingPath, '/evaluar-cv');
  assert.equal(regOverviewRow.signupReferrer, 'google.com');
  assert.ok(regOverviewRow.signupNetwork, 'Admin debe recibir huella de red');
  assert.ok(Array.isArray(adminOverviewFull.data.sourceBreakdown) && adminOverviewFull.data.sourceBreakdown.length >= 1);
  assert.ok(Array.isArray(adminOverviewFull.data.recentApplications));
  assert.ok(Array.isArray(adminOverviewFull.data.cvEvalLeads));

  const userDetailRes = await req(`/api/admin/users/${encodeURIComponent(reg.data.user.id)}`, {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(userDetailRes.status, 200);
  assert.equal(userDetailRes.data.user.email, 'postulante@prueba.pe');
  assert.ok(Array.isArray(userDetailRes.data.applications));
  assert.ok(Array.isArray(userDetailRes.data.payments));

  const suspendRes = await req(`/api/admin/users/${encodeURIComponent(mergeDupAfter.id)}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status: 'suspended' })
  });
  assert.equal(suspendRes.status, 200);
  assert.equal(suspendRes.data.user.status, 'suspended');
  const suspendedMeRes = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${mergeDupLogin.data.token}` }
  });
  assert.equal(suspendedMeRes.status, 401);
  const reactivateRes = await req(`/api/admin/users/${encodeURIComponent(mergeDupAfter.id)}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status: 'active' })
  });
  assert.equal(reactivateRes.status, 200);
  assert.equal(reactivateRes.data.user.status, 'active');

  const keepApprovedPay = await server.repo.createPayment({
    id: 'pay_keep_approved',
    userId: mergeDupAfter.id,
    userEmail: mergeDupAfter.email,
    planId: 'starter_50',
    planName: 'Starter',
    method: 'yape',
    currency: 'PEN',
    amount: 15,
    creditsGranted: 60,
    referenceCode: 'test-approved',
    status: 'approved',
    createdAt: new Date().toISOString()
  });
  const delApprovedPay = await req(`/api/admin/payments/${encodeURIComponent(keepApprovedPay.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(delApprovedPay.status, 400);

  const tempPendingPay = await server.repo.createPayment({
    id: 'pay_del_test',
    userId: mergeDupAfter.id,
    userEmail: mergeDupAfter.email,
    planId: 'starter_50',
    planName: 'Starter',
    method: 'manual',
    currency: 'PEN',
    amount: 15,
    creditsGranted: 60,
    referenceCode: 'test-del',
    status: 'rejected',
    createdAt: new Date().toISOString()
  });
  const delPendingPay = await req(`/api/admin/payments/${encodeURIComponent(tempPendingPay.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(delPendingPay.status, 200);

  if (adminOverviewFull.data.recentApplications.length) {
    const targetAppId = adminOverviewFull.data.recentApplications[0].id;
    const delAppRes = await req(`/api/admin/applications/${encodeURIComponent(targetAppId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delAppRes.status, 200);
  }

  const targetLead = adminOverviewFull.data.cvEvalLeads.find((l) => l.email === 'lead_ats_movil@gmail.com');
  assert.ok(targetLead);
  const delLeadRes = await req(`/api/admin/leads/${encodeURIComponent(targetLead.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(delLeadRes.status, 200);

  const clearTelRes = await req('/api/admin/telemetry', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(clearTelRes.status, 200);

  const llmCfgRes = await req('/api/admin/llm', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      provider: 'local_heuristic',
      model: 'local_heuristic',
      maxInputCharsJob: 4200,
      usdToPen: 3.82
    })
  });
  assert.equal(llmCfgRes.status, 200);
  assert.equal(llmCfgRes.data.usdToPen, 3.82);
  assert.equal(llmCfgRes.data.llm.maxInputCharsJob, 4200);

  console.log('✓ Flujo completo API (Auth, Seguridad/IDOR, PDF, Pagos + dailyLimit, Growth, Evaluador ATS, Caché, Admin Console) verificado');
} finally {
  server.close();
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
}

// 5. Prueba unitaria del circuito anti-bucle cliente ante sesiones expiradas y extensión v1.0.2
{
  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k)
    };
  };
  const postedMessages = [];
  const listeners = new Map();
  globalThis.localStorage = makeStorage();
  globalThis.sessionStorage = makeStorage();
  globalThis.document = { documentElement: { dataset: { submittExtInstalled: '1' } } };
  globalThis.window = {
    location: { origin: 'https://submittcv.com', href: 'https://submittcv.com/admin', hash: '', pathname: '/admin', search: '' },
    postMessage: (msg) => postedMessages.push(msg),
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      if (!listeners.has(ev)) return;
      listeners.set(ev, listeners.get(ev).filter((f) => f !== fn));
    }
  };

  const { clearAuthLoopState, handleInvalidSession } = await import('../web/js/api.js');
  localStorage.setItem('submitt_token', 'expired.dead.jwt.123');

  const firstBounce = await handleInvalidSession('expired.dead.jwt.123', '/login');
  assert.equal(firstBounce.loopDetected, false);
  assert.equal(localStorage.getItem('submitt_token'), null);
  assert.equal(window.location.href, '/login?session_expired=1');
  assert.ok(postedMessages.some((m) => m?.type === 'SUBMITT_AUTH_LOGOUT'));

  // Simular extensión antigua re-inyectando exactamente el mismo token muerto
  window.location.href = 'https://submittcv.com/cuenta';
  localStorage.setItem('submitt_token', 'expired.dead.jwt.123');
  const secondBounce = await handleInvalidSession('expired.dead.jwt.123', '/login');
  assert.equal(secondBounce.loopDetected, true);
  assert.equal(localStorage.getItem('submitt_token'), null);
  assert.equal(window.location.href, 'https://submittcv.com/cuenta');

  clearAuthLoopState();
  localStorage.setItem('submitt_token', 'another.dead.jwt.456');
  const freshAfterReset = await handleInvalidSession('another.dead.jwt.456', '/login');
  assert.equal(freshAfterReset.loopDetected, false);
  assert.equal(window.location.href, '/login?session_expired=1');
  console.log('✓ Circuito anti-bucle de sesión (/admin <-> /cuenta <-> /login) verificado');
}
