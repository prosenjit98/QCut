/**
 * Location and trust (BR-18, MAP-01..03, BR-20 duplicate rule).
 * Straight-line (haversine) distances only — no Distance Matrix / Routes (MAP-01).
 */
import type { ConfigValues } from './config/catalogue';
import type { ArrivalReason, ArrivalTrust, LatLng, LocationFix, LocationTrust, Millis, TrustReason } from './types';

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Bounding box for an SQL prefilter before haversine (no PostGIS needed). */
export function boundingBox(center: LatLng, radiusKm: number): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(0.01, Math.cos(rad(center.lat))));
  return { minLat: center.lat - dLat, maxLat: center.lat + dLat, minLng: center.lng - dLng, maxLng: center.lng + dLng };
}

/** Round a coordinate to ~100 m (3 decimals ≈ 111 m of latitude) for the 7-day join-location column (§10.2). */
export function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

type GeoCfg = Pick<
  ConfigValues,
  | 'queue.join_radius_km'
  | 'location.fix_max_age_sec'
  | 'location.verified_accuracy_m'
  | 'location.im_here_radius_m'
  | 'location.im_here_accuracy_cap_m'
  | 'travel.min_per_km'
  | 'travel.cap_min'
>;

export interface JoinLocationResult {
  /** Refuse only if distance − accuracy > join radius (BR-18). */
  refused: boolean;
  trust: LocationTrust;
  trustReason: TrustReason;
  /** No usable fix (denied, timed out or stale). Counts toward the 2-per-salon cap. */
  noFix: boolean;
  /** Straight-line distance from the fix to the salon pin (null without a usable fix). */
  distanceM: number | null;
}

/** Is the fix fresh enough (≤ 2 min old by default)? */
export function fixIsFresh(fix: LocationFix, now: Millis, cfg: Pick<ConfigValues, 'location.fix_max_age_sec'>): boolean {
  return now - fix.takenAt <= cfg['location.fix_max_age_sec'] * 1000 && fix.takenAt <= now + 60_000;
}

/**
 * Classify a join location (BR-18):
 *  - REFUSED  if distance − accuracy > radius
 *  - VERIFIED if accuracy ≤ 500 m, no mock flag and inside the radius
 *  - APPROXIMATE otherwise (poor/coarse accuracy, mock flag, or no fix)
 * A stale fix (> 2 min) counts as no fix.
 */
export function classifyJoinLocation(fix: LocationFix | null, salon: LatLng, now: Millis, cfg: GeoCfg): JoinLocationResult {
  if (!fix) return { refused: false, trust: 'APPROXIMATE', trustReason: 'NO_FIX', noFix: true, distanceM: null };
  if (!fixIsFresh(fix, now, cfg)) return { refused: false, trust: 'APPROXIMATE', trustReason: 'STALE_FIX', noFix: true, distanceM: null };
  const distanceM = haversineM(fix, salon);
  const radiusM = cfg['queue.join_radius_km'] * 1000;
  const acc = Math.max(0, fix.accuracyM);
  if (distanceM - acc > radiusM) return { refused: true, trust: 'APPROXIMATE', trustReason: 'OK', noFix: false, distanceM };
  if (fix.mock) return { refused: false, trust: 'APPROXIMATE', trustReason: 'MOCK_LOCATION', noFix: false, distanceM };
  if (acc > cfg['location.verified_accuracy_m']) return { refused: false, trust: 'APPROXIMATE', trustReason: 'POOR_ACCURACY', noFix: false, distanceM };
  if (distanceM > radiusM) return { refused: false, trust: 'APPROXIMATE', trustReason: 'POOR_ACCURACY', noFix: false, distanceM };
  return { refused: false, trust: 'VERIFIED', trustReason: 'OK', noFix: false, distanceM };
}

export interface ArrivalResult {
  arrival: Exclude<ArrivalTrust, 'OWNER_CONFIRMED'>;
  reason: ArrivalReason;
  distanceM: number | null;
}

/**
 * "I'm here" check (BR-18): a fresh fix within 300 m + accuracy (accuracy capped at 300 m) and no
 * mock flag → VERIFIED; otherwise UNCONFIRMED ("The salon will confirm you").
 */
export function classifyArrival(fix: LocationFix | null, salon: LatLng, now: Millis, cfg: GeoCfg): ArrivalResult {
  if (!fix) return { arrival: 'UNCONFIRMED', reason: 'NO_FIX', distanceM: null };
  if (!fixIsFresh(fix, now, cfg)) return { arrival: 'UNCONFIRMED', reason: 'STALE_FIX', distanceM: null };
  const distanceM = haversineM(fix, salon);
  if (fix.mock) return { arrival: 'UNCONFIRMED', reason: 'MOCK_LOCATION', distanceM };
  const allowance = cfg['location.im_here_radius_m'] + Math.min(Math.max(0, fix.accuracyM), cfg['location.im_here_accuracy_cap_m']);
  return distanceM <= allowance ? { arrival: 'VERIFIED', reason: 'OK', distanceM } : { arrival: 'UNCONFIRMED', reason: 'TOO_FAR', distanceM };
}

/** Travel buffer in minutes: min(cap, minPerKm × km) (BR-06). Unknown distance → 0. */
export function travelMinutes(distanceM: number | null, cfg: Pick<ConfigValues, 'travel.min_per_km' | 'travel.cap_min'>): number {
  if (distanceM == null || distanceM <= 0) return 0;
  return Math.min(cfg['travel.cap_min'], Math.ceil((distanceM / 1000) * cfg['travel.min_per_km']));
}

/** On-site pin acceptance (SAL-01, ADM-04): a fresh, non-mock fix with accuracy ≤ 50 m. */
export function pinFixAcceptable(fix: LocationFix, now: Millis, cfg: Pick<ConfigValues, 'location.pin_accuracy_m' | 'location.fix_max_age_sec'>): boolean {
  return !fix.mock && fix.accuracyM <= cfg['location.pin_accuracy_m'] && fixIsFresh(fix, now, cfg);
}

/** Normalised name for duplicate detection. */
export function normaliseSalonName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKC')
    .replace(/\b(salon|saloon|parlour|parlor|beauty|hair|unisex|men'?s|gents|ladies|the)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

function bigrams(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out.length ? out : [s];
}

/** Dice similarity of two names after normalisation (0..1). */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(normaliseSalonName(a));
  const y = bigrams(normaliseSalonName(b));
  const counts = new Map<string, number>();
  for (const g of x) counts.set(g, (counts.get(g) ?? 0) + 1);
  let inter = 0;
  for (const g of y) {
    const c = counts.get(g) ?? 0;
    if (c > 0) {
      inter++;
      counts.set(g, c - 1);
    }
  }
  return (2 * inter) / (x.length + y.length);
}

/** BR-20: a likely duplicate if pins are < 30 m apart AND names are similar (≥ 0.6). */
export function isLikelyDuplicateSalon(
  a: LatLng & { name: string },
  b: LatLng & { name: string },
  cfg: Pick<ConfigValues, 'location.duplicate_radius_m'>,
): boolean {
  return haversineM(a, b) < cfg['location.duplicate_radius_m'] && nameSimilarity(a.name, b.name) >= 0.6;
}

/** Rough box around India (mainland and islands) for sanity-checking typed coordinates. */
export const INDIA_BOUNDS = { minLat: 6, maxLat: 37.6, minLng: 68, maxLng: 97.5 } as const;
export const inIndia = (p: LatLng) => p.lat >= INDIA_BOUNDS.minLat && p.lat <= INDIA_BOUNDS.maxLat && p.lng >= INDIA_BOUNDS.minLng && p.lng <= INDIA_BOUNDS.maxLng;

/**
 * Coordinates from what an admin or agent pastes: "22.5176, 88.3639", or a Google Maps link with the point in it
 * (".../@22.5176,88.3639,17z", "?q=22.5176,88.3639", "?ll=…", "!3d22.5176!4d88.3639"). No geocoding: an address
 * or a short maps.app.goo.gl link (which needs a network lookup) gives null. Rounded to 6 decimals (~0.1 m).
 */
export function parseLatLng(text: string): LatLng | null {
  const t = text.trim();
  if (!t) return null;
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`@${num},\\s*${num}`),
    new RegExp(`[?&](?:q|query|ll|destination|center)=${num}(?:,|%2C)\\s*${num}`, 'i'),
    new RegExp(`^${num}\\s*[,\\s]\\s*${num}$`),
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  }
  return null;
}
