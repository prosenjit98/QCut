/**
 * zod schemas for every API request body / response in docs/API.md. Shared by the NestJS API
 * (validation), the admin web and the mobile app (typing + client-side validation).
 *
 * Conventions: all instants are epoch milliseconds (UTC) named `…At`; calendar dates are IST
 * "YYYY-MM-DD"; wall times "HH:mm" IST. Request schemas end in `Request`/`Query`, responses in
 * `Response`/`View`. Types are exported with the same name minus `Schema`.
 */
import { z } from 'zod';
import { ERROR_CODES, ErrorCode } from './errors';
import { REEL_PROVIDERS } from './reels';
import {
  ADMIN_CAPABILITIES,
  ADMIN_ROLES,
  ARRIVAL_TRUSTS,
  CHAIR_STATES,
  CLOSE_MODES,
  CLOSE_REASONS,
  CONFIG_SCOPES,
  ENTRY_SOURCES,
  ENTRY_STATES,
  FALLBACK_CHANNELS,
  LANGUAGES,
  LEFT_REASONS,
  LOCATION_TRUSTS,
  OTP_CHANNELS,
  OTP_PURPOSES,
  OWNER_REMOVAL_REASONS,
  PIN_SOURCES,
  PLATFORMS,
  QUEUE_DAY_STATUSES,
  REMOVAL_REASONS,
  RESTRICTION_REASONS,
  ROLES,
  SALON_STATUSES,
  SALON_TYPES,
  USER_ROLES,
  USER_STATUSES,
} from './types';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Normalise an Indian mobile number to +91XXXXXXXXXX, or null. */
export function normalizeIndianPhone(raw: string): string | null {
  const d = raw.replace(/[^\d+]/g, '');
  const m = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(d);
  return m ? `+91${m[1]}` : null;
}

export const phoneSchema = z.string().transform((v, ctx) => {
  const n = normalizeIndianPhone(v);
  if (!n) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'INVALID_PHONE' });
    return z.NEVER;
  }
  return n;
});
export const idSchema = z.string().min(1).max(64);
export const millisSchema = z.number().int().nonnegative();
export const hhmmSchema = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Use HH:mm');
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const otpCodeSchema = z.string().regex(/^\d{6}$/);
export const ownerPinSchema = z.string().regex(/^\d{4}$/, 'PIN is 4 digits');
export const pinCodeSchema = z.string().regex(/^[1-9]\d{5}$/, 'PIN code is 6 digits');
export const languageSchema = z.enum(LANGUAGES);
export const salonTypeSchema = z.enum(SALON_TYPES);
export const entryStateSchema = z.enum(ENTRY_STATES);

export const latLngSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const locationFixSchema = latLngSchema.extend({
  accuracyM: z.number().nonnegative().max(100_000),
  takenAt: millisSchema,
  mock: z.boolean().default(false),
});
export type LocationFixInput = z.infer<typeof locationFixSchema>;

export const deviceSchema = z.object({
  deviceId: z.string().min(8).max(128),
  platform: z.enum(PLATFORMS),
  name: z.string().max(100).optional(),
  appVersion: z.string().max(32).optional(),
});

export const hoursRangeSchema = z.object({ day: z.number().int().min(0).max(6), open: hhmmSchema, close: hhmmSchema });

/**
 * Query-string boolean: "true"/"1" → true, "false"/"0" → false (booleans pass through). Unlike
 * `z.coerce.boolean()`, the string "false" is false. Anything else fails validation.
 */
export const queryBooleanSchema = z.preprocess((v) => {
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === '1') return true;
    if (s === 'false' || s === '0') return false;
  }
  return v;
}, z.boolean());

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const paginated = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() });

/** Error body for every non-2xx response. `code` is from ERROR_CODES (errors.ts). */
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export const okResponseSchema = z.object({ ok: z.literal(true) });

// ---------------------------------------------------------------------------
// Auth (AUTH-01..04, ADM-08)
// ---------------------------------------------------------------------------

export const otpSendRequestSchema = z.object({
  phone: phoneSchema,
  purpose: z.enum(OTP_PURPOSES).default('LOGIN'),
  /** Android SMS Retriever app hash (11 chars), included in the SMS template. */
  appHash: z.string().length(11).optional(),
});
export const otpSendResponseSchema = z.object({
  challengeId: idSchema,
  channel: z.enum(OTP_CHANNELS),
  expiresAt: millisSchema,
  resendAfterSec: z.number().int(),
  sendsLeft: z.number().int(),
  /** Only when OTP_DEV_ECHO=true (local development). */
  devOtp: z.string().optional(),
});

export const otpVerifyRequestSchema = z.object({ challengeId: idSchema, code: otpCodeSchema, device: deviceSchema });

export const authTokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string(), expiresIn: z.number().int() });

export const meUserSchema = z.object({
  id: idSchema,
  role: z.enum(USER_ROLES),
  displayName: z.string().nullable(),
  language: languageSchema,
  status: z.enum(USER_STATUSES),
  fallbackChannel: z.enum(FALLBACK_CHANNELS),
  consentVersion: z.string().nullable(),
  ageConfirmedAt: millisSchema.nullable(),
  /** Owner's salon (one per owner). */
  salonId: idSchema.nullable(),
  /** Owner has set the 4-digit PIN. */
  ownerPinSet: z.boolean(),
  /** The user's own phone (+91XXXXXXXXXX): their own data, e.g. for the PIN-reset OTP. */
  phone: z.string(),
});
export type MeUser = z.infer<typeof meUserSchema>;

export const otpVerifyResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('SIGNED_IN'), tokens: authTokensSchema, user: meUserSchema }),
  z.object({
    status: z.literal('NEEDS_SIGNUP'),
    /** Short-lived token for POST /auth/signup. */
    signupToken: z.string(),
    /** L2: a deleted account's role stays bound to the phone for 30 days. */
    boundRole: z.enum(USER_ROLES).nullable(),
  }),
]);

export const signupRequestSchema = z
  .object({
    signupToken: z.string(),
    role: z.enum(USER_ROLES),
    language: languageSchema,
    displayName: z.string().trim().min(1).max(40).optional(),
    consentVersion: z.string().min(1).max(32),
    /** L7: customers confirm 18+. */
    ageConfirmed: z.boolean().optional(),
    fallbackChannel: z.enum(FALLBACK_CHANNELS).default('NONE'),
  })
  .refine((v) => v.role !== 'CUSTOMER' || v.ageConfirmed === true, { message: 'AGE_CONFIRMATION_REQUIRED', path: ['ageConfirmed'] })
  .refine((v) => v.role !== 'CUSTOMER' || !!v.displayName, { message: 'DISPLAY_NAME_REQUIRED', path: ['displayName'] });
export const authResultSchema = z.object({ tokens: authTokensSchema, user: meUserSchema });

export const refreshRequestSchema = z.object({ refreshToken: z.string(), deviceId: z.string().min(8).max(128) });
export const logoutRequestSchema = z.object({ deviceId: z.string().min(8).max(128) });

export const adminLoginRequestSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) });
export const adminMeSchema = z.object({
  id: idSchema,
  email: z.string().email(),
  role: z.enum(ADMIN_ROLES),
  capabilities: z.array(z.enum(ADMIN_CAPABILITIES)),
});
export const adminAuthResultSchema = z.object({ tokens: authTokensSchema, admin: adminMeSchema });

export const updateMeRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  language: languageSchema.optional(),
  fallbackChannel: z.enum(FALLBACK_CHANNELS).optional(),
});
export const deleteAccountRequestSchema = z.object({ confirm: z.literal(true), pinToken: z.string().optional() });
export const pushTokenRequestSchema = z.object({ deviceId: z.string().min(8).max(128), pushToken: z.string().min(10).max(4096) });
export const publicDeletionRequestSchema = z.object({ challengeId: idSchema, code: otpCodeSchema, reason: z.string().max(300).optional() });

/** JWT access-token claims (all apps). */
export const jwtClaimsSchema = z.object({
  sub: idSchema,
  role: z.enum(ROLES),
  /** Device row id (app users) or admin session id. */
  sid: idSchema,
  salonId: idSchema.optional(),
  caps: z.array(z.enum(ADMIN_CAPABILITIES)).optional(),
});
export type JwtClaims = z.infer<typeof jwtClaimsSchema>;

// ---------------------------------------------------------------------------
// Reference data & client config (ADM-07, §4.9)
// ---------------------------------------------------------------------------

export const zoneViewSchema = z.object({ id: idSchema, code: z.string(), name: z.string(), enabled: z.boolean(), cityId: idSchema });
export const areaViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  nameBn: z.string().nullable(),
  pinCode: pinCodeSchema,
  zoneId: idSchema,
  centroid: latLngSchema,
  enabled: z.boolean(),
});
export const areasResponseSchema = z.object({ zones: z.array(zoneViewSchema), areas: z.array(areaViewSchema) });
export const serviceTemplateViewSchema = z.object({
  id: idSchema,
  code: z.string(),
  salonType: salonTypeSchema,
  name: z.string(),
  nameBn: z.string().nullable(),
  nameHi: z.string().nullable(),
  durationMin: z.number().int().min(1).max(600),
  queueable: z.boolean(),
});
export const feedbackTagViewSchema = z.object({ id: idSchema, code: z.string(), salonType: salonTypeSchema.nullable(), label: z.string(), labelBn: z.string().nullable(), labelHi: z.string().nullable() });
export const clientConfigResponseSchema = z.object({
  values: z.record(z.unknown()),
  serverTime: millisSchema,
  version: z.number().int(),
});

// ---------------------------------------------------------------------------
// Queue views (socket + REST)
// ---------------------------------------------------------------------------

export const SALON_CARD_STATUSES = ['OPEN', 'ONLINE_JOINS_OFF', 'ON_BREAK', 'NOT_RESPONDING', 'CLOSING', 'CLOSED', 'NOT_OPENED_TODAY'] as const;
export type SalonCardStatus = (typeof SALON_CARD_STATUSES)[number];

export const publicQueueSummarySchema = z.object({
  salonId: idSchema,
  queueDayId: idSchema.nullable(),
  status: z.enum(SALON_CARD_STATUSES),
  inLine: z.number().int(),
  people: z.number().int(),
  /** Null when `eta.show` is off. */
  waitLowMin: z.number().int().nullable(),
  waitHighMin: z.number().int().nullable(),
  breakUntil: millisSchema.nullable(),
  stale: z.boolean(),
  onlineJoinsOpen: z.boolean(),
  version: z.number().int(),
});
export type PublicQueueSummary = z.infer<typeof publicQueueSummarySchema>;

export const CUSTOMER_BANNERS = ['NOT_RESPONDING', 'BREAK', 'STALE', 'ARRIVAL_UNCONFIRMED'] as const;
export type CustomerBanner = (typeof CUSTOMER_BANNERS)[number];

export const customerEntryViewSchema = z.object({
  entryId: idSchema,
  queueDayId: idSchema,
  salonId: idSchema,
  businessDate: dateSchema,
  token: z.number().int(),
  state: entryStateSchema,
  called: z.boolean(),
  /** The chair while SERVING; always null while called (a call never binds a chair). */
  chairNo: z.number().int().nullable(),
  /** 1-based position in the line (null when not in line). */
  position: z.number().int().nullable(),
  aheadEntries: z.number().int(),
  aheadPeople: z.number().int(),
  /** The later of the ETA range and Arrive-by (null when `eta.show` is off or not in line). */
  waitFrom: millisSchema.nullable(),
  waitTo: millisSchema.nullable(),
  arriveBy: millisSchema.nullable(),
  graceDeadline: millisSchema.nullable(),
  graceRemainingMs: z.number().int().nullable(),
  arrival: z.enum(ARRIVAL_TRUSTS).nullable(),
  trust: z.enum(LOCATION_TRUSTS),
  missedAt: millisSchema.nullable(),
  rejoinUntil: millisSchema.nullable(),
  finalised: z.boolean(),
  canLeave: z.boolean(),
  canGiveUp: z.boolean(),
  canImHere: z.boolean(),
  banners: z.array(z.enum(CUSTOMER_BANNERS)),
  breakUntil: millisSchema.nullable(),
  removalReason: z.enum(REMOVAL_REASONS).nullable(),
  leftReason: z.enum(LEFT_REASONS).nullable(),
  autoCompleted: z.boolean(),
  version: z.number().int(),
  updatedAt: millisSchema,
});
export type CustomerEntryView = z.infer<typeof customerEntryViewSchema>;

export const boardEntryRowSchema = z.object({
  id: idSchema,
  token: z.number().int(),
  version: z.number().int(),
  source: z.enum(ENTRY_SOURCES),
  /** Display label: name (or initial on the privacy board); walk-ins without a name → null ("Walk-in #17"). */
  label: z.string().nullable(),
  partySize: z.number().int(),
  serviceIds: z.array(idSchema),
  note: z.string().nullable(),
  state: entryStateSchema,
  called: z.boolean(),
  /** The chair while SERVING; always null while called (a call never binds a chair). */
  chairNo: z.number().int().nullable(),
  position: z.number().int().nullable(),
  callable: z.boolean(),
  heldUntil: millisSchema.nullable(),
  arrival: z.enum(ARRIVAL_TRUSTS).nullable(),
  trust: z.enum(LOCATION_TRUSTS),
  badges: z.object({
    imHereUnconfirmed: z.boolean(),
    locationNotConfirmed: z.boolean(),
    /** L3: count-only, cross-salon, 30 days. */
    missCount30d: z.number().int(),
    /** MISSED and the customer tapped I'm here after the miss: show "is back" + Back in line (QUE-02). */
    backAfterMiss: z.boolean(),
  }),
  joinedAt: millisSchema,
  calledAt: millisSchema.nullable(),
  graceDeadline: millisSchema.nullable(),
  graceRemainingMs: z.number().int().nullable(),
  graceExpired: z.boolean(),
  missedAt: millisSchema.nullable(),
  rejoinUntil: millisSchema.nullable(),
  finalised: z.boolean(),
  rejoinUsed: z.boolean(),
  canRestore: z.boolean(),
  canNudge: z.boolean(),
  removalReason: z.enum(REMOVAL_REASONS).nullable(),
  leftReason: z.enum(LEFT_REASONS).nullable(),
  autoCompleted: z.boolean(),
  endedAt: millisSchema.nullable(),
  /** SERVING: when the service started (servingStartedAt). */
  startedAt: millisSchema.nullable(),
});
export type BoardEntryRow = z.infer<typeof boardEntryRowSchema>;

/** A chair on the board: FREE or BUSY only (PRD v0.5: chairs are never reserved). */
export const boardChairSchema = z.object({
  number: z.number().int(),
  active: z.boolean(),
  state: z.enum(CHAIR_STATES),
  /** BUSY: the entry in the chair. */
  entryId: idSchema.nullable(),
  token: z.number().int().nullable(),
  /** BUSY: display name or initial of the person in the chair (owner board only). */
  label: z.string().nullable(),
  partySize: z.number().int().nullable(),
  /** BUSY: servingStartedAt. */
  since: millisSchema.nullable(),
});

export const ownerBoardViewSchema = z.object({
  queueDayId: idSchema,
  salonId: idSchema,
  businessDate: dateSchema,
  status: z.enum(QUEUE_DAY_STATUSES),
  closeReason: z.enum(CLOSE_REASONS).nullable(),
  version: z.number().int(),
  serverTime: millisSchema,
  onlineJoins: z.boolean(),
  breakUntil: millisSchema.nullable(),
  frozen: z.boolean(),
  stale: z.boolean(),
  autoCall: z.boolean(),
  privacyBoard: z.boolean(),
  activeChairs: z.number().int(),
  chairsTotal: z.number().int(),
  closesAt: millisSchema.nullable(),
  cutoverAt: millisSchema,
  closingDeadline: millisSchema.nullable(),
  counters: z.object({
    waiting: z.number().int(),
    serving: z.number().int(),
    done: z.number().int(),
    missed: z.number().int(),
    inLine: z.number().int(),
    people: z.number().int(),
  }),
  chairs: z.array(boardChairSchema),
  /** FREE active chairs not yet spoken for by an outstanding call. */
  openChairs: z.number().int(),
  /** Outstanding calls (oldest first) with their grace; each takes whichever chair is free at Start. */
  called: z.array(boardEntryRowSchema),
  /** The next entry to be called (uncalled, callable). */
  upNext: boardEntryRowSchema.nullable(),
  waiting: z.array(boardEntryRowSchema),
  missed: z.array(boardEntryRowSchema),
  doneRemoved: z.array(boardEntryRowSchema),
  /** Entries in the chair (SERVING), by chair number: id, version, token, label, party, services, startedAt. */
  serving: z.array(boardEntryRowSchema),
  /** GET /owner/queue adds the day summary (always present once the day is CLOSED). */
  summary: z.lazy(() => daySummarySchema).nullable().optional(),
  /** The undo snackbar currently valid (QUE-05). BR-12: only the latest transition, so at most one. */
  undos: z.array(z.object({ id: z.string(), kind: z.enum(['START', 'DONE', 'NOT_HERE', 'REMOVE']), token: z.number().int(), expiresAt: millisSchema })),
});
export type OwnerBoardView = z.infer<typeof ownerBoardViewSchema>;

// ---------------------------------------------------------------------------
// Discovery (DSC-01..03)
// ---------------------------------------------------------------------------

export const discoveryQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    areaId: idSchema.optional(),
    type: salonTypeSchema.optional(),
    openNow: queryBooleanSchema.optional(),
    maxKm: z.coerce.number().min(0.5).max(15).optional(),
    /** Only salons whose current wait (lower bound, waitLowMin) is at most this; salons with no wait estimate are left out. */
    maxWaitMin: z.coerce.number().int().min(0).max(240).optional(),
    q: z.string().trim().max(60).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  // Open across India: with a point, salons near it; without one, every listed salon (name search, no distance).
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), { message: 'LAT_AND_LNG_TOGETHER' });

export const ratingSummarySchema = z.object({ avg: z.number(), count: z.number().int() });

export const salonCardSchema = z.object({
  id: idSchema,
  code: z.string(),
  name: z.string(),
  type: salonTypeSchema,
  thumbnailUrl: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  distanceM: z.number().int().nullable(),
  /** Legacy reference-data area, when the salon has one (salons anywhere in India need none). */
  areaName: z.string().nullable(),
  womenKidsOnly: z.boolean(),
  status: z.enum(SALON_CARD_STATUSES),
  breakUntil: millisSchema.nullable(),
  inLine: z.number().int(),
  people: z.number().int(),
  waitLowMin: z.number().int().nullable(),
  waitHighMin: z.number().int().nullable(),
  /** FBK-02: only when `ratings.show_in_discovery` and ≥ 5 ratings. */
  rating: ratingSummarySchema.nullable(),
  /** "Open till 1 AM": the scheduled close (HH:mm) when open now. */
  openTill: hhmmSchema.nullable(),
  /** Listed for information by QCut (admin / agent); not onboarded, so customers cannot join. */
  infoOnly: z.boolean().default(false),
});
export type SalonCard = z.infer<typeof salonCardSchema>;

export const discoveryResponseSchema = z.object({
  items: z.array(salonCardSchema),
  nextCursor: z.string().nullable(),
  /** Always false now that QCut is open across India; kept for older app builds. */
  outOfArea: z.boolean(),
  areaId: idSchema.nullable(),
});

export const serviceViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  durationMin: z.number().int(),
  priceFrom: z.number().int().nullable(),
  queueable: z.boolean(),
});

export const salonDetailSchema = salonCardSchema.extend({
  address: z.string(),
  pinCode: pinCodeSchema.nullable(),
  photos: z.array(z.object({ id: idSchema, url: z.string(), isShopFront: z.boolean() })),
  hours: z.array(hoursRangeSchema),
  closedToday: z.boolean(),
  closedTodayReason: z.string().nullable(),
  services: z.array(serviceViewSchema),
  /** Only when the owner chose "Show to customers". */
  phone: z.string().nullable(),
  today: publicQueueSummarySchema.nullable(),
  /** Join availability for the calling customer (null reason = can join). */
  join: z.object({ available: z.boolean(), reason: z.enum(ERROR_CODES as [ErrorCode, ...ErrorCode[]]).nullable() }),
});
export type SalonDetail = z.infer<typeof salonDetailSchema>;

// ---------------------------------------------------------------------------
// Customer queue (CUS-01..06)
// ---------------------------------------------------------------------------

export const joinRequestSchema = z.object({
  partySize: z.number().int().min(1).max(6).default(1),
  serviceIds: z.array(idSchema).max(10).default([]),
  note: z.string().trim().max(80).optional(),
  /** Null when location was denied or timed out (APPROXIMATE, capped per salon). */
  fix: locationFixSchema.nullable(),
  /** Notifications are on, or the customer ticked "I'll keep QCut open". */
  notificationsOk: z.boolean(),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

export const joinResponseSchema = z.object({ entry: customerEntryViewSchema });
export const myEntryResponseSchema = z.object({ entry: customerEntryViewSchema.nullable(), salonName: z.string().nullable() });
export const imHereRequestSchema = z.object({ fix: locationFixSchema.nullable() });
export const notificationAckRequestSchema = z.object({ notificationId: idSchema });

export const historyItemSchema = z.object({
  entryId: idSchema,
  salonId: idSchema,
  salonName: z.string(),
  businessDate: dateSchema,
  token: z.number().int(),
  state: entryStateSchema,
  removalReason: z.enum(REMOVAL_REASONS).nullable(),
  leftReason: z.enum(LEFT_REASONS).nullable(),
  autoCompleted: z.boolean(),
  completedAt: millisSchema.nullable(),
  canRate: z.boolean(),
  feedbackId: idSchema.nullable(),
});
export const historyResponseSchema = z.object({ items: z.array(historyItemSchema), nextCursor: z.string().nullable() });
export const missSummarySchema = z.object({
  count30d: z.number().int(),
  warning: z.boolean(),
  restrictedUntil: millisSchema.nullable(),
  restrictionReason: z.enum(RESTRICTION_REASONS).nullable(),
});

// ---------------------------------------------------------------------------
// Feedback (FBK-01, FBK-02, ADM-06)
// ---------------------------------------------------------------------------

export const feedbackRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.string().max(40)).max(10).default([]),
  comment: z.string().trim().max(300).optional(),
});
export const feedbackViewSchema = z.object({
  id: idSchema,
  entryId: idSchema,
  rating: z.number().int(),
  tags: z.array(z.string()),
  comment: z.string().nullable(),
  createdAt: millisSchema,
  editableUntil: millisSchema,
});
export const ownerFeedbackResponseSchema = z.object({
  avg: z.number().nullable(),
  count: z.number().int(),
  breakdown: z.record(z.enum(['1', '2', '3', '4', '5']), z.number().int()),
  tagCounts: z.record(z.number().int()),
  comments: z.array(
    z.object({ id: idSchema, date: dateSchema, rating: z.number().int(), tags: z.array(z.string()), comment: z.string().nullable(), reported: z.boolean() }),
  ),
  nextCursor: z.string().nullable(),
});
export const reportCommentRequestSchema = z.object({ reason: z.string().max(200).optional() });

// ---------------------------------------------------------------------------
// Owner salon (SAL-01..05)
// ---------------------------------------------------------------------------

export const registerSalonRequestSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: salonTypeSchema,
  address: z.string().trim().min(5).max(300),
  chairsTotal: z.number().int().min(1).max(20),
  ownerPin: ownerPinSchema,
  phone: phoneSchema.optional(),
  showPhone: z.boolean().optional(),
  privacyBoard: z.boolean().optional(),
  womenKidsOnly: z.boolean().default(false),
});
export const updateSalonRequestSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().min(5).max(300).optional(),
  chairsTotal: z.number().int().min(1).max(20).optional(),
  phone: phoneSchema.nullable().optional(),
  showPhone: z.boolean().optional(),
  privacyBoard: z.boolean().optional(),
  womenKidsOnly: z.boolean().optional(),
});
export const salonPinRequestSchema = z.object({ fix: locationFixSchema });
export const hoursRequestSchema = z.object({ hours: z.array(hoursRangeSchema).max(14) });
export const closedTodayRequestSchema = z.object({ closed: z.boolean(), reason: z.string().trim().max(60).optional() });
export const servicesRequestSchema = z.object({
  services: z
    .array(
      z.object({
        id: idSchema.optional(),
        templateCode: z.string().max(40).optional(),
        name: z.string().trim().min(1).max(60),
        durationMin: z.number().int().min(1).max(600),
        priceFrom: z.number().int().min(0).max(1_000_000).nullable().optional(),
        queueable: z.boolean().default(true),
      }),
    )
    .max(60),
});
export const ownerSalonViewSchema = z.object({
  id: idSchema,
  code: z.string(),
  status: z.enum(SALON_STATUSES),
  statusNote: z.string().nullable(),
  name: z.string(),
  type: salonTypeSchema,
  address: z.string(),
  areaId: idSchema.nullable(),
  pinCode: pinCodeSchema.nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  pinAccuracyM: z.number().nullable(),
  pinSource: z.enum(PIN_SOURCES).nullable(),
  chairsTotal: z.number().int(),
  phone: z.string().nullable(),
  showPhone: z.boolean(),
  privacyBoard: z.boolean(),
  womenKidsOnly: z.boolean(),
  hours: z.array(hoursRangeSchema),
  closedToday: z.boolean(),
  closedTodayReason: z.string().nullable(),
  photos: z.array(z.object({ id: idSchema, url: z.string(), isShopFront: z.boolean() })),
  services: z.array(serviceViewSchema),
  listed: z.boolean(),
});
export type OwnerSalonView = z.infer<typeof ownerSalonViewSchema>;

export const ownerPinSetRequestSchema = z.object({ pin: ownerPinSchema });
export const ownerPinVerifyRequestSchema = z.object({ pin: ownerPinSchema });
export const ownerPinVerifyResponseSchema = z.object({ pinToken: z.string(), expiresAt: millisSchema });
export const ownerPinResetRequestSchema = z.object({ challengeId: idSchema, code: otpCodeSchema, newPin: ownerPinSchema });
export const draftAcceptRequestSchema = z.object({ draftId: idSchema, ownerPin: ownerPinSchema });

export const ownerConfigItemSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  locked: z.boolean(),
  source: z.string(),
  min: z.union([z.number(), z.string()]).nullable(),
  max: z.union([z.number(), z.string()]).nullable(),
  ownerDirection: z.enum(['any', 'lower']),
  /** The owner's stored value was clamped (notify, BR-24 vector b). */
  clamped: z.boolean(),
  /** The admin's value: the ceiling for `ownerDirection: 'lower'` keys (the owner may only go at or below it). */
  adminValue: z.union([z.number(), z.string(), z.boolean()]).nullable().optional(),
});
export const ownerConfigResponseSchema = z.object({ items: z.array(ownerConfigItemSchema) });
export const ownerConfigWriteRequestSchema = z.object({ value: z.unknown() });

// ---------------------------------------------------------------------------
// Owner presence (BR-16)
// ---------------------------------------------------------------------------

export const heartbeatRequestSchema = z.object({ deviceId: z.string().min(8).max(128), foreground: z.boolean(), boardMode: z.boolean().default(false) });
export const heartbeatResponseSchema = z.object({ serverTime: millisSchema, frozen: z.boolean(), queueDayId: idSchema.nullable(), version: z.number().int().nullable() });
export const pingAckRequestSchema = z.object({ deviceId: z.string().min(8).max(128), pingId: idSchema });

// ---------------------------------------------------------------------------
// Queue console (QUE-01..08). Every command takes an `Idempotency-Key` header.
// ---------------------------------------------------------------------------

export const openQueueRequestSchema = z.object({ activeChairs: z.number().int().min(1).max(20) });
export const walkInRequestSchema = z.object({
  name: z.string().trim().max(20).optional(),
  partySize: z.number().int().min(1).max(6).default(1),
  serviceIds: z.array(idSchema).max(10).default([]),
});
export const entryCommandRequestSchema = z.object({ entryVersion: z.number().int().optional() });
export const startRequestSchema = entryCommandRequestSchema.extend({ chairNo: z.number().int().min(1).max(20).optional() });
export const removeRequestSchema = entryCommandRequestSchema.extend({ reason: z.enum(OWNER_REMOVAL_REASONS).default('OTHER') });
export const undoRequestSchema = z.object({ undoId: z.string().min(1) });
export const chairsRequestSchema = z.object({ count: z.number().int().min(1).max(20) });
export const breakRequestSchema = z.object({ until: millisSchema });
export const onlineJoinsRequestSchema = z.object({ enabled: z.boolean() });
// The PIN for mode NOW is enforced by the API's requirePin (canonical X-Owner-Pin-Token header, body pinToken
// accepted for compatibility), so the schema must not require it in the body.
export const closeRequestSchema = z.object({ mode: z.enum(CLOSE_MODES), pinToken: z.string().optional() });
export const reopenRequestSchema = z.object({ activeChairs: z.number().int().min(1).max(20).optional() });
export const commandResponseSchema = z.object({
  board: ownerBoardViewSchema,
  undo: z.object({ id: z.string(), expiresAt: millisSchema }).nullable(),
  /** Entries this command created or changed (version bumped), in token order. */
  entryIds: z.array(idSchema),
  /** The entry this command created (WALK_IN), else null. */
  created: z.object({ entryId: idSchema, token: z.number().int() }).nullable(),
});
export const daySummarySchema = z.object({
  queueDayId: idSchema,
  businessDate: dateSchema,
  status: z.enum(QUEUE_DAY_STATUSES),
  completed: z.number().int(),
  completedApp: z.number().int(),
  completedWalkIn: z.number().int(),
  autoCompleted: z.number().int(),
  missed: z.number().int(),
  removed: z.number().int(),
  left: z.number().int(),
  lateCancels: z.number().int(),
  avgServiceMin: z.number().nullable(),
  /** App customers on their way (named in the Close confirmation, A13): tokens only. */
  appOnTheWay: z.array(z.number().int()),
});

// ---------------------------------------------------------------------------
// Admin (ADM-01..09)
// ---------------------------------------------------------------------------

export const adminDashboardQuerySchema = z.object({ zoneId: idSchema.optional() });
export const adminDashboardResponseSchema = z.object({
  salonsOpen: z.number().int(),
  peopleWaiting: z.number().int(),
  entriesToday: z.object({ app: z.number().int(), walkIn: z.number().int() }),
  /** Fraction 0..1 (app entries missed / app entries, last stats.missed_rate_days days). */
  appMissedRate7d: z.number().min(0).max(1),
  verificationBacklog: z.number().int(),
  /** Entries COMPLETED in business days that are still running. */
  completedToday: z.number().int(),
});

export const adminSalonListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
  status: z.enum(SALON_STATUSES).optional(),
  zoneId: idSchema.optional(),
  type: salonTypeSchema.optional(),
});
export const adminSalonListItemSchema = z.object({
  id: idSchema,
  code: z.string(),
  name: z.string(),
  type: salonTypeSchema,
  status: z.enum(SALON_STATUSES),
  areaName: z.string().nullable(),
  zoneName: z.string().nullable(),
  createdAt: millisSchema,
  submittedAt: millisSchema.nullable(),
  infoOnly: z.boolean().default(false),
});
export const adminSalonListResponseSchema = paginated(adminSalonListItemSchema);
export const adminSalonDetailSchema = ownerSalonViewSchema.extend({
  ownerUserId: idSchema.nullable(),
  /** Masked: +91 •••• ••12 (full number never shown here). */
  ownerPhoneMasked: z.string().nullable(),
  createdByAgentId: idSchema.nullable(),
  /** Fractions 0..1 over the last stats.missed_rate_days days. */
  missedRate7d: z.number().min(0).max(1),
  removalRate7d: z.number().min(0).max(1),
  rating: ratingSummarySchema.nullable(),
  duplicateCandidates: z.array(z.object({ id: idSchema, code: z.string(), name: z.string(), distanceM: z.number() })),
  recentDays: z.array(z.object({ businessDate: dateSchema, completed: z.number().int(), missed: z.number().int(), removed: z.number().int() })),
});
export const SALON_ADMIN_ACTIONS = ['VERIFY', 'REQUEST_CHANGES', 'REJECT', 'SUSPEND', 'UNSUSPEND', 'ARCHIVE'] as const;
export const salonAdminActionRequestSchema = z.object({ action: z.enum(SALON_ADMIN_ACTIONS), note: z.string().trim().min(3).max(500) });
export const forceCloseRequestSchema = z.object({ note: z.string().trim().min(3).max(500) });
export const transferSalonRequestSchema = z.object({ newOwnerPhone: phoneSchema, note: z.string().trim().min(3).max(500), ticket: z.string().trim().min(1).max(64) });

export const adminCustomerSearchQuerySchema = z.object({ phone: phoneSchema });
export const adminCustomerViewSchema = z.object({
  id: idSchema,
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES),
  displayName: z.string().nullable(),
  createdAt: millisSchema,
  missCount30d: z.number().int(),
  misses: z.array(z.object({ id: idSchema, salonId: idSchema, at: millisSchema, voided: z.boolean() })),
  restriction: z.object({ id: idSchema, reason: z.enum(RESTRICTION_REASONS), until: millisSchema }).nullable(),
  activeEntry: z.object({ entryId: idSchema, salonId: idSchema, state: entryStateSchema }).nullable(),
  recentEntries: z.array(historyItemSchema),
  salonId: idSchema.nullable(),
});
export const adminNoteRequestSchema = z.object({ note: z.string().trim().min(3).max(500) });
export const adminBlockRequestSchema = z.object({ until: millisSchema.nullable(), note: z.string().trim().min(3).max(500) });
export const roleConversionRequestSchema = z.object({
  toRole: z.enum(USER_ROLES),
  reason: z.string().trim().min(3).max(500),
  ticket: z.string().trim().min(1).max(64),
});

export const adminFeedbackQuerySchema = paginationQuerySchema.extend({
  salonId: idSchema.optional(),
  maxRating: z.coerce.number().int().min(1).max(5).optional(),
  reported: queryBooleanSchema.optional(),
});
export const adminFeedbackItemSchema = z.object({
  id: idSchema,
  salonId: idSchema,
  salonName: z.string(),
  rating: z.number().int(),
  tags: z.array(z.string()),
  comment: z.string().nullable(),
  commentHidden: z.boolean(),
  ratingExcluded: z.boolean(),
  reported: z.boolean(),
  createdAt: millisSchema,
});
export const adminFeedbackListResponseSchema = paginated(adminFeedbackItemSchema);
export const excludeRatingRequestSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const zoneUpsertRequestSchema = z.object({ code: z.string().trim().min(1).max(20), name: z.string().trim().min(1).max(80), enabled: z.boolean(), cityId: idSchema });
export const areaUpsertRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  nameBn: z.string().trim().max(80).nullable().optional(),
  pinCode: pinCodeSchema,
  zoneId: idSchema,
  centroid: latLngSchema,
  enabled: z.boolean().default(true),
});
export const serviceTemplateUpsertRequestSchema = serviceTemplateViewSchema.omit({ id: true });
export const feedbackTagUpsertRequestSchema = feedbackTagViewSchema.omit({ id: true });
export const notificationTemplateViewSchema = z.object({
  code: z.string(),
  channel: z.enum(['PUSH', 'WHATSAPP', 'SMS']),
  language: languageSchema,
  text: z.string(),
  dltTemplateId: z.string().nullable(),
  whatsappTemplateName: z.string().nullable(),
});

// ---- config (ADM-02) ----
export const configCatalogueItemSchema = z.object({
  key: z.string(),
  type: z.enum(['boolean', 'int', 'number', 'time', 'enumList', 'channelSet']),
  default: z.unknown(),
  min: z.union([z.number(), z.string()]).nullable(),
  max: z.union([z.number(), z.string()]).nullable(),
  options: z.array(z.string()).nullable(),
  scopes: z.array(z.enum(CONFIG_SCOPES)),
  ownerEditable: z.boolean(),
  ownerDirection: z.enum(['any', 'lower']),
  effective: z.enum(['live', 'next_day']),
  exposed: z.boolean(),
  clientVisible: z.boolean(),
  flag: z.boolean(),
  unit: z.string().nullable(),
  description: z.string(),
});
export const configCatalogueResponseSchema = z.object({ items: z.array(configCatalogueItemSchema) });
export const configWriteRequestSchema = z.object({ value: z.unknown(), locked: z.boolean().default(false), note: z.string().trim().min(3).max(500) });
export const configDeleteRequestSchema = z.object({ note: z.string().trim().min(3).max(500) });
export const configEffectiveItemSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  source: z.enum(['GLOBAL_LOCKED', 'SALON_ADMIN_LOCKED', 'SALON_OWNER', 'SALON_ADMIN', 'GLOBAL_ADMIN', 'DEFAULT']),
  locked: z.boolean(),
  globalValue: z.unknown().nullable(),
  globalLocked: z.boolean(),
  salonAdminValue: z.unknown().nullable(),
  salonAdminLocked: z.boolean(),
  ownerValue: z.unknown().nullable(),
  ownerMasked: z.boolean(),
  ownerClamped: z.boolean(),
  pending: z.object({ value: z.unknown(), effectiveFrom: millisSchema }).nullable(),
});
export const configEffectiveResponseSchema = z.object({ scope: z.enum(CONFIG_SCOPES), scopeId: idSchema.nullable(), items: z.array(configEffectiveItemSchema) });
export const configChangeViewSchema = z.object({
  id: idSchema,
  key: z.string(),
  scope: z.enum(CONFIG_SCOPES),
  scopeId: idSchema.nullable(),
  source: z.enum(['ADMIN', 'OWNER']),
  oldValue: z.unknown().nullable(),
  newValue: z.unknown().nullable(),
  oldLocked: z.boolean().nullable(),
  newLocked: z.boolean().nullable(),
  note: z.string().nullable(),
  byId: idSchema,
  at: millisSchema,
});
export const configHistoryQuerySchema = paginationQuerySchema.extend({ key: z.string().optional(), scope: z.enum(CONFIG_SCOPES).optional(), scopeId: idSchema.optional() });
export const configHistoryResponseSchema = paginated(configChangeViewSchema);

// ---- audit & compliance (ADM-08, ADM-09) ----
export const auditQuerySchema = paginationQuerySchema.extend({ actorId: idSchema.optional(), action: z.string().optional(), targetId: idSchema.optional() });
export const auditItemSchema = z.object({
  id: idSchema,
  actorType: z.enum(['ADMIN', 'OWNER', 'CUSTOMER', 'SYSTEM']),
  actorId: idSchema.nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: idSchema.nullable(),
  /** Personal-data fields as { field: sha256 } only (BR-22). */
  fieldHashes: z.record(z.string()),
  at: millisSchema,
});
export const auditListResponseSchema = paginated(auditItemSchema);
export const complianceRequestCreateSchema = z.object({
  externalRef: z.string().trim().min(3).max(120),
  purpose: z.enum(['SEVENTH_SCHEDULE_STATE', 'SEVENTH_SCHEDULE_ASSESSMENT']),
  note: z.string().trim().min(3).max(1000),
});
export const complianceRequestViewSchema = complianceRequestCreateSchema.extend({
  id: idSchema,
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CLOSED']),
  createdById: idSchema,
  approvedById: idSchema.nullable(),
  createdAt: millisSchema,
});
export const sealedRecordQuerySchema = z.object({ requestId: idSchema, subjectHash: z.string().length(64).optional(), kind: z.string().optional() });
export const sealedRecordViewSchema = z.object({ id: idSchema, kind: z.string(), subjectHash: z.string().nullable(), payload: z.unknown(), processedAt: millisSchema, eraseAt: millisSchema });

export const adminUserCreateRequestSchema = z.object({
  email: z.string().email(),
  role: z.enum(ADMIN_ROLES),
  capabilities: z.array(z.enum(ADMIN_CAPABILITIES)).default([]),
});

// ---------------------------------------------------------------------------
// Field agent (ADM-04)
// ---------------------------------------------------------------------------

export const draftSalonCreateRequestSchema = z.object({
  ownerPhone: phoneSchema,
  name: z.string().trim().min(2).max(80),
  type: salonTypeSchema,
  address: z.string().trim().min(5).max(300),
  chairsTotal: z.number().int().min(1).max(20),
});
export const draftSalonUpdateRequestSchema = draftSalonCreateRequestSchema.partial();
export const draftSalonViewSchema = z.object({
  id: idSchema,
  code: z.string(),
  status: z.enum(SALON_STATUSES),
  name: z.string(),
  type: salonTypeSchema,
  address: z.string(),
  areaId: idSchema.nullable(),
  pinCode: pinCodeSchema.nullable(),
  chairsTotal: z.number().int(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  pinAccuracyM: z.number().nullable(),
  photos: z.array(z.object({ id: idSchema, url: z.string(), isShopFront: z.boolean() })),
  ownerPhoneMasked: z.string(),
  acceptedAt: millisSchema.nullable(),
  createdAt: millisSchema,
});
export const draftListResponseSchema = z.object({ items: z.array(draftSalonViewSchema) });

// ---------------------------------------------------------------------------
// Socket.IO payloads (namespace /rt)
// ---------------------------------------------------------------------------

export const socketSubscribeSchema = z.object({ room: z.string().regex(/^(salon:[\w-]+:(owner|public)|entry:[\w-]+|user:[\w-]+|admin)$/) });
export const boardEventSchema = z.object({ queueDayId: idSchema, version: z.number().int(), board: ownerBoardViewSchema });
export const publicEventSchema = z.object({ salonId: idSchema, version: z.number().int(), summary: publicQueueSummarySchema });
export const entryEventSchema = z.object({ entryId: idSchema, version: z.number().int(), entry: customerEntryViewSchema });
export const noticeEventSchema = z.object({
  /** NotificationType of the in-app notice (corrections are always also pushed). */
  type: z.string(),
  entryId: idSchema.optional(),
  vars: z.record(z.union([z.string(), z.number()])),
  at: millisSchema,
});
export const configEventSchema = z.object({ version: z.number().int(), values: z.record(z.unknown()) });
/** `admin.tiles` socket payload: the dashboard for one zone filter (null = all zones). */
export const adminTilesEventSchema = adminDashboardResponseSchema.extend({ zoneId: idSchema.nullable() });

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------

export type OtpSendRequest = z.infer<typeof otpSendRequestSchema>;
export type OtpSendResponse = z.infer<typeof otpSendResponseSchema>;
export type OtpVerifyRequest = z.infer<typeof otpVerifyRequestSchema>;
export type OtpVerifyResponse = z.infer<typeof otpVerifyResponseSchema>;
export type SignupRequest = z.infer<typeof signupRequestSchema>;
export type AuthTokens = z.infer<typeof authTokensSchema>;
export type AuthResult = z.infer<typeof authResultSchema>;
export type DiscoveryQuery = z.infer<typeof discoveryQuerySchema>;
export type DiscoveryResponse = z.infer<typeof discoveryResponseSchema>;
export type FeedbackRequest = z.infer<typeof feedbackRequestSchema>;
export type RegisterSalonRequest = z.infer<typeof registerSalonRequestSchema>;
export type WalkInRequest = z.infer<typeof walkInRequestSchema>;
export type CommandResponse = z.infer<typeof commandResponseSchema>;
export type DaySummary = z.infer<typeof daySummarySchema>;
export type ConfigEffectiveItem = z.infer<typeof configEffectiveItemSchema>;
export type DraftSalonView = z.infer<typeof draftSalonViewSchema>;

// ---------------------------------------------------------------------------
// Analytics: owner Insights (no PIN: read-only, no personal data) and customer stats
// ---------------------------------------------------------------------------

export const ANALYTICS_RANGES = [7, 30, 90] as const;
export const analyticsQuerySchema = z.object({ days: z.coerce.number().int().refine((d) => (ANALYTICS_RANGES as readonly number[]).includes(d), 'days is 7, 30 or 90').default(30) });

export const ownerAnalyticsResponseSchema = z.object({
  days: z.number().int(),
  from: z.string(),
  to: z.string(),
  totals: z.object({
    joined: z.number().int(),
    served: z.number().int(),
    servedApp: z.number().int(),
    servedWalkIn: z.number().int(),
    /** People served (party sizes summed). */
    people: z.number().int(),
    missed: z.number().int(),
    removed: z.number().int(),
    left: z.number().int(),
    uniqueCustomers: z.number().int(),
    repeatCustomers: z.number().int(),
    daysOpen: z.number().int(),
  }),
  /** Fraction 0..1 of app joins that were missed. */
  missRate: z.number().nullable(),
  avgWaitMin: z.number().nullable(),
  avgServiceMin: z.number().nullable(),
  /** One row per business date in the range, oldest first. */
  daily: z.array(z.object({ date: z.string(), served: z.number().int(), missed: z.number().int() })),
  /** Joins per IST hour 0..23. */
  hours: z.array(z.number().int()),
  /** Served per weekday, Sunday = 0. */
  weekdays: z.array(z.number().int()),
  topServices: z.array(z.object({ name: z.string(), count: z.number().int() })),
  rating: z.object({ avg: z.number().nullable(), count: z.number().int(), inRange: z.number().int() }),
});
export type OwnerAnalytics = z.infer<typeof ownerAnalyticsResponseSchema>;

export const customerStatsResponseSchema = z.object({
  visits: z.number().int(),
  visitsThisMonth: z.number().int(),
  salonsVisited: z.number().int(),
  avgWaitMin: z.number().nullable(),
  totalWaitMin: z.number().int(),
  missed: z.number().int(),
  left: z.number().int(),
  ratingsGiven: z.number().int(),
  favourite: z.object({ salonId: idSchema, name: z.string(), visits: z.number().int() }).nullable(),
  lastVisitAt: millisSchema.nullable(),
  memberSince: millisSchema,
});
export type CustomerStats = z.infer<typeof customerStatsResponseSchema>;

// ---------------------------------------------------------------- reels while you wait

export const reelProviderSchema = z.enum(REEL_PROVIDERS);
/** One embeddable public video. `source` SALON = the salon's own link; QCUT = curated by QCut admins (salonId null). */
export const reelViewSchema = z.object({
  id: idSchema,
  provider: reelProviderSchema,
  videoId: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  source: z.enum(['SALON', 'QCUT']),
  active: z.boolean(),
  sortOrder: z.number().int(),
});
export type ReelView = z.infer<typeof reelViewSchema>;
export const reelsResponseSchema = z.object({ items: z.array(reelViewSchema) });
export type ReelsResponse = z.infer<typeof reelsResponseSchema>;
/** Owner or admin adds a reel by pasting its link (parsed with `parseReelUrl`; unsupported links → VALIDATION_FAILED). */
export const reelAddRequestSchema = z.object({ url: z.string().trim().min(5).max(500), title: z.string().trim().max(80).nullable().optional() });
export type ReelAddRequest = z.infer<typeof reelAddRequestSchema>;
export const reelUpdateRequestSchema = z.object({
  title: z.string().trim().max(80).nullable().optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export type ReelUpdateRequest = z.infer<typeof reelUpdateRequestSchema>;

// ---------------------------------------------------------------- info-only salons (listed by admin / agent)

/**
 * A salon QCut lists for information only (name, type, address, map, phone): added by an admin or a field agent,
 * no owner, no queue. Customers see it in Explore with "Info only · not on QCut yet" and cannot join.
 */
export const infoSalonInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: salonTypeSchema,
  address: z.string().trim().min(5).max(200),
  lat: z.number().min(6).max(37.6),
  lng: z.number().min(68).max(97.5),
  /** Shown to customers so they can call ahead. */
  phone: phoneSchema.nullable().optional(),
});
export type InfoSalonInput = z.infer<typeof infoSalonInputSchema>;
/** Bulk upload: rows parsed from a CSV in the browser, validated one by one on the server. */
export const infoSalonImportRequestSchema = z.object({ rows: z.array(z.unknown()).min(1).max(500) });
export const infoSalonViewSchema = z.object({
  id: idSchema,
  code: z.string(),
  name: z.string(),
  type: salonTypeSchema,
  address: z.string(),
  lat: z.number(),
  lng: z.number(),
  phone: z.string().nullable(),
  status: z.enum(SALON_STATUSES),
  createdAt: millisSchema,
  createdBy: z.string().nullable(),
  /** Close match nearby (similar name, ≤ 150 m) waiting for an admin decision; null once reviewed or when none. */
  possibleDuplicate: z.object({ id: idSchema, code: z.string(), name: z.string(), distanceM: z.number().int() }).nullable(),
});
export type InfoSalonView = z.infer<typeof infoSalonViewSchema>;
export const infoSalonImportResultSchema = z.object({
  created: z.number().int(),
  skipped: z.number().int(),
  /** Rows listed but flagged as a possible duplicate (admin decides). */
  flagged: z.number().int(),
  results: z.array(z.object({ row: z.number().int(), ok: z.boolean(), id: idSchema.optional(), name: z.string().optional(), error: z.string().optional(), warning: z.string().optional() })),
});
export type InfoSalonImportResult = z.infer<typeof infoSalonImportResultSchema>;
