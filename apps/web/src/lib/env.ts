/**
 * Public runtime settings (docs/API.md §14). NEXT_PUBLIC_* values are inlined at build time, so each
 * name must be referenced literally. The API.md names win; the shorter aliases are accepted as fallbacks.
 */

const trim = (v: string | undefined) => (v ?? '').trim().replace(/\/+$/, '');

/** API base including the `/api/v1` prefix. */
export const API_BASE_URL = trim(process.env.NEXT_PUBLIC_API_BASE_URL) || trim(process.env.NEXT_PUBLIC_API_URL) || 'http://localhost:4100/api/v1';

/** Socket.IO origin (the client connects to its `/rt` namespace). Defaults to the API origin. */
export const SOCKET_URL =
  trim(process.env.NEXT_PUBLIC_SOCKET_URL) ||
  (() => {
    try {
      return new URL(API_BASE_URL).origin;
    } catch {
      return 'http://localhost:4100';
    }
  })();

/** Admin-web Maps JavaScript API key (referrer restricted). Empty = show coordinates instead of a map. */
export const GOOGLE_MAPS_KEY = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '').trim();

/** ADM-08: admin sessions end after 30 minutes without activity (the API enforces it too). */
export const ADMIN_IDLE_MS = 30 * 60_000;

/** Photo/media URLs may come back relative to the API origin (local storage driver). */
export const mediaUrl = (u: string) => {
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  try {
    return `${new URL(API_BASE_URL).origin}${u.startsWith('/') ? '' : '/'}${u}`;
  } catch {
    return u;
  }
};
