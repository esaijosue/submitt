import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

function resolveSafePdfPath(dataDir, userId) {
  const cleanId = String(userId || '').trim();
  if (!SAFE_ID_RE.test(cleanId)) {
    throw new Error('Identificador de usuario inválido para almacenamiento.');
  }
  const cvsDir = path.resolve(dataDir, 'cvs');
  const fullPath = path.resolve(cvsDir, `${cleanId}.pdf`);
  const rel = path.relative(cvsDir, fullPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Ruta de almacenamiento inválida.');
  }
  return { cvsDir, fullPath };
}

export async function saveUserCvPdf(dataDir, userId, pdfBase64) {
  const { cvsDir, fullPath } = resolveSafePdfPath(dataDir, userId);
  const buffer = Buffer.from(String(pdfBase64 || ''), 'base64');
  if (!buffer.length) return false;

  await fsp.mkdir(cvsDir, { recursive: true });
  const tmpPath = `${fullPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fsp.writeFile(tmpPath, buffer, { mode: 0o600 });
  await fsp.rename(tmpPath, fullPath);
  return true;
}

export async function readUserCvPdf(dataDir, userId, legacyBase64 = '') {
  try {
    const { fullPath } = resolveSafePdfPath(dataDir, userId);
    return await fsp.readFile(fullPath);
  } catch (err) {
    if (err?.code === 'ENOENT' && legacyBase64) {
      return Buffer.from(legacyBase64, 'base64');
    }
    return null;
  }
}

export async function hasUserCvPdf(dataDir, userId, legacyBase64 = '') {
  if (legacyBase64) return true;
  try {
    const { fullPath } = resolveSafePdfPath(dataDir, userId);
    await fsp.access(fullPath);
    return true;
  } catch {
    return false;
  }
}

export async function deleteUserCvPdf(dataDir, userId) {
  try {
    const { fullPath } = resolveSafePdfPath(dataDir, userId);
    await fsp.unlink(fullPath);
    return true;
  } catch (err) {
    if (err?.code === 'ENOENT') return false;
    throw err;
  }
}
