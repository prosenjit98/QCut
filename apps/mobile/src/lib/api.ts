import type { AuthTokens, ErrorCode, Language } from '@qcut/shared';
import { errorText } from '@qcut/shared';
import { API_BASE } from './config';
import { getDeviceId, randomId, secure } from './storage';

/**
 * Error from the API (`{ error: { code, message, details? } }`, docs/API.md) or the network (status 0, code NETWORK).
 * `message` is English from the server; screens show `localizedError(e, lang)` instead.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, string | number | boolean | null>,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- session

/**
 * Tokens live in memory and in the Keychain/Keystore. The refresh token rotates on every refresh and lasts 360 days
 * idle (AUTH-02), so a signed-in user stays signed in across launches without OTP.
 */
let tokens: AuthTokens | null = null;
let onSessionLost: (() => void) | null = null;
let refreshing: Promise<boolean> | null = null;
let language: Language = 'en';

const TOKENS_KEY = 'session';

export const session = {
  get: () => tokens,
  async load(): Promise<AuthTokens | null> {
    const raw = await secure.get(TOKENS_KEY);
    try {
      tokens = raw ? (JSON.parse(raw) as AuthTokens) : null;
    } catch {
      tokens = null;
    }
    return tokens;
  },
  async set(t: AuthTokens | null) {
    tokens = t;
    if (t) await secure.set(TOKENS_KEY, JSON.stringify(t));
    else await secure.remove(TOKENS_KEY);
  },
  onLost: (fn: () => void) => {
    onSessionLost = fn;
  },
};

/** Accept-Language for every request (server texts are localised by the stored user language). */
export function setApiLanguage(l: Language) {
  language = l;
}

async function refresh(): Promise<boolean> {
  if (!tokens) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ refreshToken: tokens!.refreshToken, deviceId: await getDeviceId() }),
      });
      if (!res.ok) return false;
      await session.set((await res.json()) as AuthTokens);
      return true;
    } catch {
      // Network failure: keep the session; the next call retries.
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

// ---------------------------------------------------------------- requests

export interface ApiInit {
  method?: string;
  body?: unknown;
  form?: FormData;
  /** false = public endpoint (no bearer token). */
  auth?: boolean;
  /**
   * Queue commands and joins carry an `Idempotency-Key` (UUID v4, docs/API.md). Pass `true` for a fresh key, or a
   * key string to reuse one. A request that fails on the network is retried once with the same key, so a lost
   * response never applies a walk-in or a join twice.
   */
  idempotent?: boolean | string;
  /** Owner PIN token for protected actions (SAL-04), sent as `X-Owner-Pin-Token`. */
  pinToken?: string | null;
}

function parseError(status: number, data: unknown): ApiError {
  const err = (data as { error?: { code?: string; message?: string; details?: ApiError['details'] } } | null)?.error;
  return new ApiError(status, err?.code ?? `HTTP_${status}`, err?.message ?? 'Something went wrong', err?.details);
}

/** JSON API call with bearer auth and one automatic token refresh on 401. */
export async function api<T = unknown>(path: string, init: ApiInit = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', 'accept-language': language };
  if (tokens && init.auth !== false) headers.authorization = `Bearer ${tokens.accessToken}`;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const key = init.idempotent === true ? randomId() : typeof init.idempotent === 'string' ? init.idempotent : null;
  if (key) headers['idempotency-key'] = key;
  if (init.pinToken) headers['x-owner-pin-token'] = init.pinToken;
  const method = init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET');
  const send = () =>
    fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  let res: Response;
  try {
    res = await send();
  } catch {
    if (!key) throw new ApiError(0, 'NETWORK', 'Cannot reach QCut. Check your internet connection.');
    try {
      res = await send();
    } catch {
      throw new ApiError(0, 'NETWORK', 'Cannot reach QCut. Check your internet connection.');
    }
  }
  if (res.status === 401 && retry && tokens && init.auth !== false) {
    if (await refresh()) return api<T>(path, { ...init, idempotent: key ?? init.idempotent }, false);
    await session.set(null);
    onSessionLost?.();
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw parseError(res.status, data);
  return data as T;
}

/** multipart upload helper for React Native file URIs. */
export function fileForm(file: { uri: string; name: string; type: string }, fields: Record<string, string | undefined | null> = {}) {
  const fd = new FormData();
  fd.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
  for (const [k, v] of Object.entries(fields)) if (v != null && v !== '') fd.append(k, v);
  return fd;
}

export const errCode = (e: unknown) => (e instanceof ApiError ? e.code : undefined);

/** Localised message for any error (errorText from @qcut/shared; network errors get their own text). */
export function localizedError(e: unknown, lang: Language, networkText: string): string {
  if (e instanceof ApiError) {
    if (e.code === 'NETWORK') return networkText;
    const details = (e.details ?? undefined) as Record<string, string | number | null | undefined> | undefined;
    return errorText(lang, e.code as ErrorCode, details);
  }
  return errorText(lang, 'INTERNAL');
}
