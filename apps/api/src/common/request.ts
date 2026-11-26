/** Small per-request helpers: Idempotency-Key, owner PIN tokens, owner salon lookup. */
import jwt from 'jsonwebtoken';
import type { Request } from 'express';
import { config } from '../config';
import type { Principal } from './auth';
import { sha256 } from './crypto';
import { fail } from './http';

/**
 * Idempotency (docs/API.md): the `Idempotency-Key` header (UUID v4) plus a hash of method, path and
 * body. A repeated key returns the stored response; the same key with another body is IDEMPOTENCY_CONFLICT.
 */
export function idempotency(req: Request, body: unknown, required = true): { key: string; hash: string } | null {
  const raw = req.headers['idempotency-key'];
  const key = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  if (!key) {
    if (required) throw fail('VALIDATION_FAILED', { path: 'Idempotency-Key', issue: 'The Idempotency-Key header is required' });
    return null;
  }
  if (key.length < 8 || key.length > 128) throw fail('VALIDATION_FAILED', { path: 'Idempotency-Key', issue: 'Use a UUID v4' });
  return { key, hash: sha256(`${req.method} ${req.path} ${JSON.stringify(body ?? {})}`) };
}

export function signPinToken(userId: string, salonId: string): { pinToken: string; expiresAt: number } {
  const pinToken = jwt.sign({ typ: 'pin', sub: userId, salonId }, config.jwtAccessSecret, { expiresIn: config.ownerPinTokenTtlSeconds });
  return { pinToken, expiresAt: Date.now() + config.ownerPinTokenTtlSeconds * 1000 };
}

/** SAL-04: protected owner actions need a fresh pinToken (`X-Owner-Pin-Token` header or body `pinToken`). */
export function requirePin(req: Request, u: Principal, bodyToken?: string | null) {
  const h = req.headers['x-owner-pin-token'];
  const token = (Array.isArray(h) ? h[0] : h) || bodyToken || '';
  if (!token) throw fail('PIN_REQUIRED');
  try {
    const c = jwt.verify(token, config.jwtAccessSecret) as { typ?: string; sub?: string; salonId?: string };
    if (c.typ !== 'pin' || c.sub !== u.id || (u.salonId && c.salonId !== u.salonId)) throw new Error('mismatch');
  } catch {
    throw fail('PIN_REQUIRED');
  }
}

export function ownerSalonId(u: Principal): string {
  if (!u.salonId) throw fail('SALON_NOT_FOUND');
  return u.salonId;
}
