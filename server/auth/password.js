import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export async function makePasswordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(String(password), salt, 64);
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || !parts[1] || !parts[2]) return false;
    try {
      const derived = await scryptAsync(String(password), parts[1], 64);
      const expected = Buffer.from(parts[2], 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  const legacy = crypto.createHash('sha256').update(`submitt:${password}`).digest();
  const expected = Buffer.from(storedHash, 'hex');
  return legacy.length === expected.length && crypto.timingSafeEqual(legacy, expected);
}
