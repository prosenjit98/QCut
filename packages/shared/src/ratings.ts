/** Feedback and public rating rules (FBK-01, FBK-02, BR-21, L6). */
import type { ConfigValues } from './config/catalogue';
import type { EntrySource, EntryState, Millis } from './types';

const H = 3_600_000;
const DAY = 86_400_000;

export interface RatingRow {
  rating: number;
  /** ADM-06 fraud exclusion. */
  excluded: boolean;
}

/** Average and count over non-excluded ratings (avg rounded to 1 decimal; null when none). */
export function ratingStats(rows: readonly RatingRow[]): { avg: number | null; count: number } {
  const used = rows.filter((r) => !r.excluded);
  if (!used.length) return { avg: null, count: 0 };
  const avg = used.reduce((n, r) => n + r.rating, 0) / used.length;
  return { avg: Math.round(avg * 10) / 10, count: used.length };
}

/** Public display: only when `ratings.show_in_discovery` is on and count ≥ 5 (L6). */
export function publicRating(
  stats: { avg: number | null; count: number },
  cfg: Pick<ConfigValues, 'ratings.show_in_discovery' | 'ratings.min_count'>,
): { avg: number; count: number } | null {
  if (!cfg['ratings.show_in_discovery'] || stats.avg === null || stats.count < cfg['ratings.min_count']) return null;
  return { avg: stats.avg, count: stats.count };
}

export interface RateableEntry {
  source: EntrySource;
  state: EntryState;
  customerUserId: string | null;
  autoCompleted: boolean;
  completedAt: Millis | null;
}

/** BR-21: only the account holder of a COMPLETED, non-auto-completed app entry, within 72 h, once. */
export function canRate(
  e: RateableEntry,
  userId: string,
  now: Millis,
  alreadyRated: boolean,
  cfg: Pick<ConfigValues, 'feedback.enabled' | 'feedback.window_h'>,
): boolean {
  return (
    cfg['feedback.enabled'] &&
    !alreadyRated &&
    e.source === 'APP' &&
    e.state === 'COMPLETED' &&
    !e.autoCompleted &&
    e.customerUserId === userId &&
    e.completedAt !== null &&
    now - e.completedAt <= cfg['feedback.window_h'] * H
  );
}

/** Feedback is editable for 7 days after it was created. */
export function feedbackEditableUntil(createdAt: Millis, cfg: Pick<ConfigValues, 'feedback.edit_days'>): Millis {
  return createdAt + cfg['feedback.edit_days'] * DAY;
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|in|net|org|co|io|app|me|link|ly)(?:\/\S*)?/gi;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/g;

/** Strip phone numbers and URLs from a comment, collapse whitespace, cap length (FBK-01). */
export function sanitizeComment(raw: string, cfg: Pick<ConfigValues, 'feedback.comment_max_chars'>): string {
  return raw.replace(URL_RE, '').replace(PHONE_RE, '').replace(/\s+/g, ' ').trim().slice(0, cfg['feedback.comment_max_chars']);
}
