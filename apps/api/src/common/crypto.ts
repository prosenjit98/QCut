/** Hashing, opaque tokens, TOTP (RFC 6238) and AES-256-GCM helpers. No external deps. */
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

export function aesEncrypt(plain: Buffer | string, purpose: 'sealed' | 'totp'): Buffer {
  const key = key32(purpose === 'sealed' ? config.sealedLogKey : config.piiHashKey, purpose);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function aesDecrypt(blob: Buffer | Uint8Array, purpose: 'sealed' | 'totp'): Buffer {
  const b = Buffer.from(blob);
  const key = key32(purpose === 'sealed' ? config.sealedLogKey : config.piiHashKey, purpose);
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

// ---------------------------------------------------------------- TOTP (RFC 6238, SHA-1, 6 digits, 30 s)

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export function totpCode(secretB32: string, at = Date.now(), step = 30): string {
  const counter = Math.floor(at / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secretB32)).update(buf).digest();
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 1_000_000).padStart(6, '0');
}

/** Accept the current code and ±1 step for clock drift. */
export function verifyTotp(secretB32: string, code: string, at = Date.now()): boolean {
  return [-1, 0, 1].some((w) => safeEqual(totpCode(secretB32, at + w * 30_000), code));
}
