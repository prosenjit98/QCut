/** Hashing, opaque tokens and AES-256-GCM helpers. No external deps. */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { config } from '../config';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** HMAC-SHA256 of a personal value (phone, IP, name) for role bindings, caps and audit (BR-22). */
export const piiHash = (value: string) => createHmac('sha256', config.piiHashKey).update(value).digest('hex');

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export const randomDigits = (n: number) => Array.from({ length: n }, () => randomInt(0, 10)).join('');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** A 32-byte key from a base64 secret, or (dev placeholder) derived from the string. */
function key32(secret: string, purpose: string): Buffer {
  const b = Buffer.from(secret, 'base64');
  if (b.length === 32 && purpose === 'sealed') return b;
  return createHash('sha256').update(`${purpose}:${secret}`).digest();
}

export function aesEncrypt(plain: Buffer | string, purpose: 'sealed'): Buffer {
  const key = key32(config.sealedLogKey, purpose);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function aesDecrypt(blob: Buffer | Uint8Array, purpose: 'sealed'): Buffer {
  const b = Buffer.from(blob);
  const key = key32(config.sealedLogKey, purpose);
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}
