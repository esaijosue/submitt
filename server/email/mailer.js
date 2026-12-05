import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

const DEFAULT_FALLBACK_EMAIL = 'hola@submittcv.com';
const EMAIL_REGEX = /^[^\s@<>()[\]\\,;:\s@"]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

let transportOverride = null;

export function setEmailTransportOverride(fn) {
  transportOverride = typeof fn === 'function' ? fn : null;
}

export function stripCrlf(value) {
  return String(value ?? '').replace(/[\r\n\0]+/g, ' ').trim();
}

export function sanitizeEmailAddress(raw) {
  const clean = stripCrlf(raw).trim().toLowerCase();
  return EMAIL_REGEX.test(clean) ? clean : '';
}

function extractEmailFromHeader(raw) {
  const str = stripCrlf(raw);
  const match = str.match(/<([^>]+)>/);
  const candidate = (match ? match[1] : str).trim().toLowerCase();
  return EMAIL_REGEX.test(candidate) ? candidate : '';
}

export function resolveFromAddress({ channel = 'DEFAULT', displayName, config } = {}) {
  const emailCfg = config?.email || {};
  let rawBase = '';
  if (channel === 'MARKETING' && emailCfg.fromMarketing) {
    rawBase = emailCfg.fromMarketing;
  } else if (channel === 'TRANSACTIONAL' && emailCfg.fromTransactional) {
    rawBase = emailCfg.fromTransactional;
  } else if (emailCfg.fromDefault) {
    rawBase = emailCfg.fromDefault;
  } else if (emailCfg.smtp?.user) {
    rawBase = emailCfg.smtp.user;
  }

  const safeEmail = extractEmailFromHeader(rawBase) || DEFAULT_FALLBACK_EMAIL;
  const safeName = stripCrlf(displayName || 'Submitt').replace(/["\\]/g, '').trim() || 'Submitt';
  return {
    formatted: `"${safeName}" <${safeEmail}>`,
    address: safeEmail,
    displayName: safeName
  };
}

export function getTransportMode(config) {
  if (transportOverride) return 'mock';
  const emailCfg = config?.email || {};
  const pref = emailCfg.provider || 'auto';
  if (pref === 'disabled') return 'none';

  const hasResend = Boolean(emailCfg.resendApiKey);
  const hasSmtp = Boolean(emailCfg.smtp?.host && emailCfg.smtp?.user && emailCfg.smtp?.pass);

  if (pref === 'resend') return hasResend ? 'resend' : 'none';
  if (pref === 'smtp') return hasSmtp ? 'smtp' : 'none';

  if (hasResend) return 'resend';
  if (hasSmtp) return 'smtp';
  return 'none';
}

export function isEmailConfigured(config) {
  return getTransportMode(config) !== 'none';
}

function encodeSubjectUtf8(subject) {
  const clean = stripCrlf(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function wrapBase6476(text) {
  const b64 = Buffer.from(String(text || ''), 'utf8').toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') || '';
}

function dotStuffSmtp(raw) {
  return raw.replace(/\r?\n\./g, '\r\n..');
}

function buildMimeMessage({ from, to, replyTo, subject, text, html, headers = {}, domain }) {
  const boundary = `submitt_${crypto.randomBytes(12).toString('hex')}`;
  const msgDomain = domain || extractEmailFromHeader(from).split('@')[1] || 'submittcv.com';
  const messageId = `<${crypto.randomUUID()}@${msgDomain}>`;

  const lines = [
    `From: ${from}`,
    `To: ${stripCrlf(to)}`,
    `Subject: ${encodeSubjectUtf8(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`
  ];

  if (replyTo) {
    const cleanReply = sanitizeEmailAddress(replyTo);
    if (cleanReply) lines.push(`Reply-To: ${cleanReply}`);
  }

  for (const [k, v] of Object.entries(headers || {})) {
    const safeKey = stripCrlf(k).replace(/[^A-Za-z0-9-]/g, '');
    const safeVal = stripCrlf(v);
    if (safeKey && safeVal) {
      lines.push(`${safeKey}: ${safeVal}`);
    }
  }

  lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`, '');
  lines.push(`--${boundary}`);
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64', '');
  lines.push(wrapBase6476(text || ''), '');
  lines.push(`--${boundary}`);
  lines.push('Content-Type: text/html; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64', '');
  lines.push(wrapBase6476(html || ''), '');
  lines.push(`--${boundary}--`, '');

  return {
    messageId,
    rawMime: dotStuffSmtp(lines.join('\r\n'))
  };
}

function createSmtpError(message, codeNum, rawLine) {
  const err = new Error(message);
  err.smtpCode = codeNum;
  err.smtpResponse = rawLine;
  err.isHardBounce = codeNum >= 550 && codeNum <= 554;
  return err;
}

function createLineReader(socket, timeoutMs) {
  let buffer = '';
  const pending = [];
  let closedErr = null;
  let multiLines = [];

  const cleanup = () => {
    socket.removeListener('data', onData);
    socket.removeListener('error', onError);
    socket.removeListener('close', onClose);
  };

  const failAll = (err) => {
    if (closedErr) return;
    closedErr = err;
    while (pending.length) {
      const p = pending.shift();
      clearTimeout(p.timer);
      p.reject(err);
    }
  };

  const tryResolve = () => {
    while (pending.length) {
      const nlIdx = buffer.indexOf('\n');
      if (nlIdx === -1) break;
      const line = buffer.slice(0, nlIdx).replace(/\r$/, '');
      buffer = buffer.slice(nlIdx + 1);
      multiLines.push(line);

      const match = line.match(/^(\d{3})([ -])(.*)$/);
      if (!match) continue;
      if (match[2] === ' ') {
        const code = Number(match[1]);
        const fullText = multiLines.join('\n');
        multiLines = [];
        const waiter = pending.shift();
        clearTimeout(waiter.timer);
        waiter.resolve({ code, text: fullText });
      }
    }
  };

  const onData = (chunk) => {
    buffer += chunk.toString('utf8');
    tryResolve();
  };
  const onError = (err) => failAll(err);
  const onClose = () => failAll(new Error('SMTP connection closed unexpectedly'));

  socket.on('data', onData);
  socket.on('error', onError);
  socket.on('close', onClose);

  const readResponse = () => new Promise((resolve, reject) => {
    if (closedErr) return reject(closedErr);
    const timer = setTimeout(() => {
      const idx = pending.findIndex((p) => p.resolve === resolve);
      if (idx !== -1) pending.splice(idx, 1);
      reject(new Error('SMTP command timeout'));
    }, timeoutMs);
    pending.push({ resolve, reject, timer });
    tryResolve();
  });

  const sendCmd = async (cmd, expectedCodes) => {
    socket.write(`${cmd}\r\n`);
    const resp = await readResponse();
    if (!expectedCodes.includes(resp.code)) {
      throw createSmtpError(`SMTP error ${resp.code}: ${resp.text}`, resp.code, resp.text);
    }
    return resp;
  };

  return { readResponse, sendCmd, cleanup };
}

async function openSmtpSession(smtpCfg, timeoutMs = 15_000) {
  const port = Number(smtpCfg.port || 587);
  const directTls = port === 465;

  let socket = await new Promise((resolve, reject) => {
    const onConnect = () => {
      s.removeListener('error', onErr);
      resolve(s);
    };
    const onErr = (err) => {
      s.destroy();
      reject(err);
    };
    const s = directTls
      ? tls.connect({
          host: smtpCfg.host,
          port,
          servername: smtpCfg.host,
          rejectUnauthorized: !smtpCfg.allowInsecureTls
        }, onConnect)
      : net.connect({ host: smtpCfg.host, port }, onConnect);
    s.setTimeout(timeoutMs, () => onErr(new Error('SMTP connection timeout')));
    s.on('error', onErr);
  });

  let reader = createLineReader(socket, timeoutMs);
  const greeting = await reader.readResponse();
  if (greeting.code !== 220) {
    socket.destroy();
    throw createSmtpError(`SMTP greeting failed (${greeting.code})`, greeting.code, greeting.text);
  }

  const ehloHost = 'submittcv.com';
  let ehlo = await reader.sendCmd(`EHLO ${ehloHost}`, [250]);

  if (!directTls && /STARTTLS/i.test(ehlo.text)) {
    await reader.sendCmd('STARTTLS', [220]);
    reader.cleanup();
    socket = await new Promise((resolve, reject) => {
      const tlsSock = tls.connect({
        socket,
        servername: smtpCfg.host,
        rejectUnauthorized: !smtpCfg.allowInsecureTls
      }, () => {
        tlsSock.removeListener('error', onErr);
        resolve(tlsSock);
      });
      const onErr = (err) => {
        tlsSock.destroy();
        reject(err);
      };
      tlsSock.on('error', onErr);
    });
    reader = createLineReader(socket, timeoutMs);
    ehlo = await reader.sendCmd(`EHLO ${ehloHost}`, [250]);
  }

  if (smtpCfg.user && smtpCfg.pass) {
    if (/\bPLAIN\b/i.test(ehlo.text)) {
      const authToken = Buffer.from(`\0${smtpCfg.user}\0${smtpCfg.pass}`, 'utf8').toString('base64');
      await reader.sendCmd(`AUTH PLAIN ${authToken}`, [235]);
    } else {
      await reader.sendCmd('AUTH LOGIN', [334]);
      await reader.sendCmd(Buffer.from(smtpCfg.user, 'utf8').toString('base64'), [334]);
      await reader.sendCmd(Buffer.from(smtpCfg.pass, 'utf8').toString('base64'), [235]);
    }
  }

  return {
    socket,
    reader,
    async close() {
      try {
        await reader.sendCmd('QUIT', [221, 250]).catch(() => {});
      } finally {
        reader.cleanup();
        socket.destroy();
      }
    }
  };
}

async function sendViaSmtp({ config, from, fromAddress, to, replyTo, subject, text, html, headers }) {
  const timeoutMs = Math.min(30_000, Number(config.externalTimeoutMs || 15_000));
  const session = await openSmtpSession(config.email.smtp, timeoutMs);
  try {
    const cleanTo = sanitizeEmailAddress(to);
    if (!cleanTo) throw new Error('Invalid recipient email');
    const envelopeFrom = sanitizeEmailAddress(fromAddress) || sanitizeEmailAddress(config.email.smtp.user);
    await session.reader.sendCmd(`MAIL FROM:<${envelopeFrom}>`, [250]);
    await session.reader.sendCmd(`RCPT TO:<${cleanTo}>`, [250, 251]);
    await session.reader.sendCmd('DATA', [354]);
    const { messageId, rawMime } = buildMimeMessage({
      from,
      to: cleanTo,
      replyTo,
      subject,
      text,
      html,
      headers,
      domain: envelopeFrom.split('@')[1]
    });
    session.socket.write(`${rawMime}\r\n.\r\n`);
    const dataResp = await session.reader.readResponse();
    if (dataResp.code !== 250) {
      throw createSmtpError(`SMTP DATA rejected (${dataResp.code}): ${dataResp.text}`, dataResp.code, dataResp.text);
    }
    return { provider: 'smtp', messageId };
  } finally {
    await session.close();
  }
}

async function sendViaResend({ config, from, to, replyTo, subject, text, html, headers }) {
  const cleanTo = sanitizeEmailAddress(to);
  if (!cleanTo) throw new Error('Invalid recipient email');
  const payload = {
    from,
    to: [cleanTo],
    subject: stripCrlf(subject),
    html,
    text,
    ...(replyTo ? { reply_to: sanitizeEmailAddress(replyTo) } : {}),
    ...(headers && Object.keys(headers).length ? { headers } : {})
  };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.email.resendApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(config.externalTimeoutMs || 15_000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `Resend HTTP ${res.status}`);
    err.status = res.status;
    err.isHardBounce = res.status === 422 && /bounce|suppressed|invalid/i.test(String(data?.message || ''));
    throw err;
  }
  return { provider: 'resend', messageId: data?.id || '' };
}

export async function sendEmail({
  config,
  channel = 'MARKETING',
  senderName = 'Submitt',
  to,
  replyTo,
  subject,
  text,
  html,
  headers = {}
}) {
  const mode = getTransportMode(config);
  if (mode === 'none') {
    const err = new Error('Email transport is not configured');
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  const fromObj = resolveFromAddress({ channel, displayName: senderName, config });
  const cleanTo = sanitizeEmailAddress(to);
  if (!cleanTo) {
    throw new Error('Invalid recipient email');
  }

  if (transportOverride) {
    return transportOverride({
      from: fromObj.formatted,
      fromAddress: fromObj.address,
      to: cleanTo,
      replyTo: sanitizeEmailAddress(replyTo || config?.email?.replyTo),
      subject: stripCrlf(subject),
      text,
      html,
      headers,
      channel
    });
  }

  if (mode === 'resend') {
    return sendViaResend({
      config,
      from: fromObj.formatted,
      to: cleanTo,
      replyTo: replyTo || config?.email?.replyTo,
      subject,
      text,
      html,
      headers
    });
  }

  return sendViaSmtp({
    config,
    from: fromObj.formatted,
    fromAddress: fromObj.address,
    to: cleanTo,
    replyTo: replyTo || config?.email?.replyTo,
    subject,
    text,
    html,
    headers
  });
}

export async function verifyEmailTransport(config) {
  const mode = getTransportMode(config);
  if (mode === 'none') {
    return { ok: false, mode: 'none', detail: 'Faltan credenciales SMTP o RESEND_API_KEY.' };
  }
  if (mode === 'mock') {
    return { ok: true, mode: 'mock', detail: 'Transporte mock de pruebas activo.' };
  }
  if (mode === 'resend') {
    const res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${config.email.resendApiKey}` },
      signal: AbortSignal.timeout(config.externalTimeoutMs || 15_000)
    });
    if (!res.ok) {
      return { ok: false, mode: 'resend', detail: `Resend respondió HTTP ${res.status}.` };
    }
    return { ok: true, mode: 'resend', detail: 'Conexión verificada con Resend API.' };
  }

  const session = await openSmtpSession(config.email.smtp, 12_000);
  await session.close();
  return {
    ok: true,
    mode: 'smtp',
    detail: `Conexión SMTP verificada con ${config.email.smtp.host}:${config.email.smtp.port}.`
  };
}
