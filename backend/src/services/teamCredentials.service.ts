import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ApiError, jwtSecret } from '../middleware/auth.js';

// Set a stable TEAM_CREDENTIALS_KEY independent of JWT rotation in production.
// JWT_SECRET is the backwards-compatible fallback; changing the effective key
// requires re-encrypting stored credentials first.
function key(): Buffer {
  const secret = process.env.TEAM_CREDENTIALS_KEY ?? jwtSecret();
  if (secret.length < 32) throw new ApiError(503, 'Credential storage unavailable. Check TEAM_CREDENTIALS_KEY.');
  return createHash('sha256').update(`hackmate/team-pins/v1:${secret}`).digest();
}

export function encryptPin(pin: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64')).join('.');
}

export function decryptPin(value: string): string {
  const parts = value.split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted credential');
  const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key(), iv!);
  decipher.setAuthTag(tag!);
  return Buffer.concat([decipher.update(ciphertext!), decipher.final()]).toString('utf8');
}
// A single unavailable PIN should not prevent viewing or repairing the roster.
export function revealPin(value?: string | null): string | null {
  try { return value ? decryptPin(value) : null; }
  catch { return null; }
}
