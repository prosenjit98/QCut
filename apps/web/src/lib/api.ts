'use client';

import { ERROR_HTTP_STATUS, errorText, type ErrorCode } from '@qcut/shared';
import type { AdminMe, AuthTokens } from './types';
import { ADMIN_IDLE_MS, API_BASE_URL } from './env';

const KEY = 'qcut.admin.session';
const DEVICE_KEY = 'qcut.admin.device';
const SESSION_EVENT = 'qcut:session';

/** Admin session (ADM-08): tokens from /admin/auth/login (or /setup) plus the admin profile returned with them. */
export interface Session {
  tokens: AuthTokens;
  admin: AdminMe;
  /** Last user activity (ms). The 30-min idle timeout is checked against it. */
  lastActiveAt: number;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const isKnownCode = (c: string): c is ErrorCode => Object.prototype.hasOwnProperty.call(ERROR_HTTP_STATUS, c);

/** English text for an error code (admin UI is English; legal pages pass their own language). */
export function describeError(e: unknown, lang: 'en' | 'bn' | 'hi' = 'en'): string {
  if (e instanceof ApiError) {
    if (e.code === 'NETWORK') return e.message;
    if (isKnownCode(e.code)) return errorText(lang, e.code, e.details as Record<string, string | number | null | undefined>);
    return e.message || `Request failed (${e.status}).`;
  }
  return e instanceof Error ? e.message : 'Something went wrong.';
}

/** Stable per-browser id: the refresh endpoint's `refreshRequest` needs a `deviceId` (8–128 chars). */
export function deviceId(): string {
  if (typeof window === 'undefined') return 'web-server';
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `web-${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function loadSession(): Session | null {
  if (typeof window === 'undefined') return null;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
    if (s && Date.now() - (s.lastActiveAt ?? 0) > ADMIN_IDLE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(SESSION_EVENT));
}

export const onSessionChange = (fn: () => void) => {
  window.addEventListener(SESSION_EVENT, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(SESSION_EVENT, fn);
    window.removeEventListener('storage', fn);
  };
};

/** Record user activity (throttled by the caller). Keeps the idle clock fresh without a session event. */
export function touchSession() {
  const s = loadSession();
  if (s) localStorage.setItem(KEY, JSON.stringify({ ...s, lastActiveAt: Date.now() }));
}

let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  const s = loadSession();
  if (!s) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: s.tokens.refreshToken, deviceId: deviceId() }),
      });
      if (!res.ok) {
        saveSession(null);
        return false;
      }
      const tokens = (await res.json()) as AuthTokens;
      saveSession({ ...s, tokens });
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export interface ApiInit {
  method?: string;
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | number | boolean | null | undefined>;
  /** Skip the bearer token (public endpoints). */
  anonymous?: boolean;
  /** Extra headers (e.g. a challenge token). */
  headers?: Record<string, string>;
}

export function withQuery(path: string, query?: ApiInit['query']): string {
  if (!query) return path;
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
}

/** JSON call against the QCut API with bearer auth, one refresh on 401 and typed `ApiError`s (API.md §13). */
export async function api<T = unknown>(path: string, init: ApiInit = {}, retry = true): Promise<T> {
  const s = init.anonymous ? null : loadSession();
  const headers: Record<string, string> = { 'accept-language': 'en', ...init.headers };
  if (s) headers.authorization = `Bearer ${s.tokens.accessToken}`;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${withQuery(path, init.query)}`, {
      method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
      headers,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', `Can't reach the QCut API (${API_BASE_URL}). Check your connection or that the API is running.`);
  }
  if (res.status === 401 && retry && s && (await refresh())) return api<T>(path, init, false);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error;
    if (res.status === 401 && s) saveSession(null);
    throw new ApiError(res.status, err?.code ?? `HTTP_${res.status}`, err?.message ?? `Request failed (${res.status}).`, err?.details);
  }
  return data as T;
}

export async function logout() {
  try {
    await api('/admin/auth/logout', { method: 'POST' }, false);
  } catch {
    /* already signed out on the server, or offline */
  }
  saveSession(null);
  // Full reload drops every cached query of the signed-out account.
  if (typeof window !== 'undefined') window.location.replace('/login');
}
