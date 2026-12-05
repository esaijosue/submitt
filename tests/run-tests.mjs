import assert from 'node:assert/strict';
import fs from 'node:fs';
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
delete process.env.DATABASE_URL;

const { createAppServer } = await import('../server/server.js');
const { timingSafeEqualHex } = await import('../server/auth/jwt.js');
const { signOAuthState, verifyOAuthState } = await import('../server/auth/google-oauth.js');
const { makePasswordHash, verifyPassword } = await import('../server/auth/password.js');
const { canonicalizeEmail, isDisposableEmail } = await import('../server/auth/email-guard.js');
const { buildCompactPromptsInput } = await import('../server/llm/prompts.js');
const { buildPrepareCacheKey, normalizeOfferUrl } = await import('../server/routes/apply.routes.js');
const { estimateCostUsd } = await import('../server/llm/providers.js');
const { safeJsonParse, sanitizeNumericFieldValue, buildSalaryTip, mapFallbackTarget, stripJobBoilerplate, normalizeVisionResult, normalizeAgentStepResult } = await import('../server/llm-gateway.js');
const { parseCvHeuristic, parseIntegerDigitsPreservingDecimals } = await import('../server/llm/heuristics.js');
const { DEFAULT_PORTAL_VERSION, mergePortalConfigDefaults, resolveExpiredCycle } = await import('../server/db/defaults.js');
const { getClientIp } = await import('../server/http/rate-limit.js');
const { escapeHtml, extractMaxOfferedSalaryPen, evaluateJobLocalFilters, normalizePortalSearchUrl } = await import('../extension/shared/dom-utils.js');
const { computeStepCooldownMs, evaluateSafetyGate, pruneSkippedMap } = await import('../extension/shared/anti-ban.js');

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

// Cloudflare client IP header precedence & Piloto Automático URL sanitizer
assert.equal(
  getClientIp({ headers: { 'cf-connecting-ip': '190.12.1.5', 'x-forwarded-for': '10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } }, { trustProxy: true }),
  '190.12.1.5'
);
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
assert.equal(resolveExpiredCycle({ role: 'user', creditsExpiresAt: new Date(Date.now() + 60_000).toISOString() }, { credits: 5, dailyLimit: 5 }), null);
assert.equal(resolveExpiredCycle({ role: 'admin', creditsExpiresAt: new Date(Date.now() - 60_000).toISOString() }, { credits: 5, dailyLimit: 5 }), null);
const expReset = resolveExpiredCycle({ role: 'user', planId: 'pro_150', creditsBalance: 99, creditsExpiresAt: new Date(Date.now() - 1000).toISOString() }, { credits: 5, dailyLimit: 5 });
assert.equal(expReset.planId, 'free');
assert.equal(expReset.creditsBalance, 5);
assert.equal(expReset.dailyLimit, 5);
assert.equal(canonicalizeEmail('J.uan.Perez+submitt@gmail.com'), 'juanperez@gmail.com');
assert.equal(canonicalizeEmail('ana.test+promo@outlook.com'), 'ana.test@outlook.com');
assert.equal(isDisposableEmail('temp@mailinator.com'), true);
assert.equal(isDisposableEmail('real@gmail.com'), false);
assert.equal(estimateCostUsd('gemini-3.5-flash', 20_000, 1_000, 0), 0.039);
assert.equal(estimateCostUsd('gemini-3.5-flash', 20_000, 1_000, 10_000), 0.0255);
assert.equal(estimateCostUsd('gemini-3.5-flash-lite', 20_000, 1_000, 10_000), 0.0058);
console.log('✓ Pruebas unitarias de seguridad, hashing y caché verificadas');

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
    body: JSON.stringify({ email: 'postulante@prueba.pe', password: 'password123', fullName: 'Ana Pérez' })
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.role, 'user');
  assert.equal(reg.data.user.creditsBalance, 5);
  assert.equal(reg.data.user.dailyLimit, 5);
  const userToken = reg.data.token;

  // Usuario normal no puede acceder a /api/admin/*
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
  assert.equal(prep.data.creditsBalance, 4);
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
      usage: { inputTokens: 'not-a-number', costUsd: -5 },
      status: 'applied'
    })
  });
  assert.equal(logRes.status, 201);
  assert.equal(logRes.data.application.usage.inputTokens, 0);
  assert.equal(logRes.data.application.usage.costUsd, 0);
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
  assert.equal(prepFail.data.creditsBalance, 3);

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
  assert.equal(prepStep2.data.creditsBalance, 3);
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
  assert.equal(refundOk.data.creditsBalance, 4);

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
  assert.equal(plansRes.data.plans.length, 4);
  assert.deepEqual(plansRes.data.plans.map((p) => p.name), ['Free', 'Starter', 'Plus', 'Pro']);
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
  assert.equal(meAfter.data.user.creditsBalance, 45);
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
  for (const pagePath of ['/', '/login', '/cuenta', '/admin', '/privacidad', '/terminos', '/cookies', '/contacto', '/login.html']) {
    const pageRes = await fetch(`${BASE}${pagePath}`);
    assert.equal(pageRes.status, 200, `${pagePath} debe responder 200`);
    assert.ok(pageRes.headers.get('content-type')?.includes('text/html'));
  }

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
    freePlan: { credits: 5, dailyLimit: 5 },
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
    creditsGranted: 45,
    referenceCode: '',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  const approvedPay = await server.repo.reviewPayment(pendingPay.id, 'approve', { referenceCode: 'mp_12345' });
  assert.ok(approvedPay.user?.id === linkedUser.id, 'reviewPayment debe incluir user para emitSync');
  assert.equal(approvedPay.user.creditsBalance, 45, 'Los créditos pagados no se acumulan sobre remanentes previos');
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
    creditsGranted: 45,
    referenceCode: 'mp_12345',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  const dupApproved = await server.repo.reviewPayment(dupPay.id, 'approve', { referenceCode: 'mp_12345' });
  assert.equal(dupApproved.error, 'already_approved');
  const refundedPay = await server.repo.reviewPayment(pendingPay.id, 'refund');
  assert.equal(refundedPay.payment.status, 'refunded');
  assert.equal(refundedPay.user.creditsBalance, approvedPay.user.creditsBalance - 45);
  const dupRefunded = await server.repo.reviewPayment(pendingPay.id, 'refund');
  assert.equal(dupRefunded.error, 'already_refunded');

  // Regresión: imagen OG social 1200x630 servida en /public/og-submitt.png
  const ogRes = await fetch(`${BASE}/public/og-submitt.png`);
  assert.equal(ogRes.status, 200);
  assert.equal(ogRes.headers.get('content-type'), 'image/png');

  // Regresión anti-abuso: correo desechable (400), alias canónico (409) y tope diario de registros por IP (429)
  const disposableReg = await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'trampa@mailinator.com', password: 'password123', fullName: 'Spam' })
  });
  assert.equal(disposableReg.status, 400);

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

  // Regresión: al vencer el ciclo mensual de 30 días, créditos no usados expiran sin acumularse y reinician al ciclo Free
  const capUserLive = await server.repo.findUserById('usr_cap_test');
  capUserLive.planId = 'pro_150';
  capUserLive.creditsBalance = 88;
  capUserLive.dailyLimit = 25;
  capUserLive.creditsExpiresAt = new Date(Date.now() - 60_000).toISOString();
  const expiredCycleMe = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${capToken}` }
  });
  assert.equal(expiredCycleMe.status, 200);
  assert.equal(expiredCycleMe.data.user.planId, 'free');
  assert.equal(expiredCycleMe.data.user.creditsBalance, 5);
  assert.equal(expiredCycleMe.data.user.dailyLimit, 5);
  assert.ok(Date.parse(expiredCycleMe.data.user.creditsExpiresAt) > Date.now() + 25 * 86_400_000);

  console.log('✓ Flujo completo API (Auth, Seguridad/IDOR, PDF, Pagos + dailyLimit, Caché) verificado');
} finally {
  server.close();
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
}
