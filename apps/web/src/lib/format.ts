import { translate, type SalonType } from '@qcut/shared';

const IST = 'Asia/Kolkata';

/** Epoch ms → "25 Nov, 6:30 pm" (IST). */
export const dt = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString('en-IN', { timeZone: IST, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';

/** Epoch ms → "25 Nov 2026, 6:30 pm" (IST). */
export const dtFull = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString('en-IN', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';

/** IST "YYYY-MM-DD" → "Wed, 25 Nov". */
export const dateLabel = (d?: string | null) =>
  d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short' }) : '—';

/** A rate as a fraction 0..1 (API.md §10 "Rates") → "7.5%". */
export const pct = (v?: number | null, digits = 1) => {
  if (v === undefined || v === null || Number.isNaN(v)) return '—';
  return `${(v * 100).toFixed(digits).replace(/\.0+$/, '')}%`;
};

/** Hours since an instant, e.g. for the 48 h verification target. */
export const hoursSince = (ms?: number | null) => (ms ? Math.max(0, (Date.now() - ms) / 3_600_000) : null);

export const ago = (ms?: number | null) => {
  const h = hoursSince(ms);
  if (h === null) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`;
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

export const salonTypeLabel = (t: SalonType | string) => translate('en', `salonType.${t}` as Parameters<typeof translate>[1]);

export const titleCase = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');

export const coords = (lat?: number | null, lng?: number | null) => (lat === null || lat === undefined || lng === null || lng === undefined ? '—' : `${lat.toFixed(6)}, ${lng.toFixed(6)}`);

/** Short hash for display (sha256 / HMAC hex). */
export const shortHash = (h?: string | null) => (h ? `${h.slice(0, 10)}…` : '—');
