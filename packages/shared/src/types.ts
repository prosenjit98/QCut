/**
 * QCut domain enums and small shared types (PRD v0.4 §2, §5, §7).
 *
 * Convention (mirrors Okidoc): every enum is a `const` tuple plus a union type of the same name,
 * so it can drive zod schemas (`z.enum(ENTRY_STATES)`), Prisma enums and UI switches.
 *
 * Times inside the engine are epoch milliseconds (`Millis`). Calendar dates are IST "YYYY-MM-DD",
 * wall-clock times are "HH:mm" (IST).
 */

export type Millis = number;

// ---------------------------------------------------------------------------
// Roles (§2, §3, ADM-04, ADM-08, L1/L2)
// ---------------------------------------------------------------------------

/** App users. One phone number = one role, chosen once after OTP (§2.1). */
export const USER_ROLES = ['CUSTOMER', 'OWNER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Admin-web staff roles exactly as named in the PRD (ADM-08). */
export const ADMIN_ROLES = ['SUPER_ADMIN', 'AGENT'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/** Every role that can appear in a JWT `role` claim. */
export const ROLES = [...USER_ROLES, ...ADMIN_ROLES] as const;
export type Role = (typeof ROLES)[number];

/**
 * Coarse principal family. "ADMIN" is the PRD's `SUPER_ADMIN`; "FIELD_AGENT" is the PRD's `AGENT`
 * (see docs/DECISIONS.md D-01). Guards may use either name.
 */
export const ROLE_FAMILIES = ['CUSTOMER', 'OWNER', 'ADMIN', 'FIELD_AGENT'] as const;
export type RoleFamily = (typeof ROLE_FAMILIES)[number];
export const ROLE_FAMILY: Record<Role, RoleFamily> = {
  CUSTOMER: 'CUSTOMER',
  OWNER: 'OWNER',
  SUPER_ADMIN: 'ADMIN',
  AGENT: 'FIELD_AGENT',
};

/**
 * Extra capability on a SUPER_ADMIN account: may read the sealed compliance log (ADM-09).
 * At most two accounts hold it ("two named roles").
 */
export const ADMIN_CAPABILITIES = ['COMPLIANCE_READER'] as const;
export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];

/** Who issued a queue command (BR-03: customer, owner, sweeper, admin). */
export const ACTOR_KINDS = ['CUSTOMER', 'OWNER', 'ADMIN', 'SYSTEM'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

export const USER_STATUSES = ['ACTIVE', 'BLOCKED', 'DELETED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LANGUAGES = ['bn', 'en', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Turn-alert fallback chosen by the customer (AUTH-03, BR-16). */
export const FALLBACK_CHANNELS = ['WHATSAPP', 'SMS', 'NONE'] as const;
export type FallbackChannel = (typeof FALLBACK_CHANNELS)[number];

/** Paid channels an admin can allow for the turn fallback (`notify.turn_fallback`). */
export const PAID_CHANNELS = ['WHATSAPP', 'SMS'] as const;
export type PaidChannel = (typeof PAID_CHANNELS)[number];

export const OTP_CHANNELS = ['WHATSAPP', 'SMS'] as const;
export type OtpChannel = (typeof OTP_CHANNELS)[number];

export const OTP_PURPOSES = ['LOGIN', 'PIN_RESET', 'DRAFT_ACCEPT', 'DELETION_REQUEST'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const PLATFORMS = ['android', 'ios', 'web'] as const;
export type Platform = (typeof PLATFORMS)[number];

// ---------------------------------------------------------------------------
// Salons (§5, SAL-*, BR-20)
// ---------------------------------------------------------------------------

/** MALE = barbershop, FEMALE = beauty parlour, UNISEX = unisex salon. */
export const SALON_TYPES = ['MALE', 'FEMALE', 'UNISEX'] as const;
export type SalonType = (typeof SALON_TYPES)[number];

export const SALON_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'VERIFIED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'SUSPENDED',
  'ARCHIVED',
] as const;
export type SalonStatus = (typeof SALON_STATUSES)[number];

/** Statuses whose owner may open a queue day (walk-in queue works before verification, SAL-05; BR-20). */
export const SALON_STATUSES_CAN_OPEN: readonly SalonStatus[] = ['DRAFT', 'SUBMITTED', 'VERIFIED', 'CHANGES_REQUESTED'];

export const PIN_SOURCES = ['OWNER', 'AGENT'] as const;
export type PinSource = (typeof PIN_SOURCES)[number];

// ---------------------------------------------------------------------------
// Queue day, chairs, entries (§5, §7)
// ---------------------------------------------------------------------------

export const QUEUE_DAY_STATUSES = ['OPEN', 'CLOSING', 'CLOSED'] as const;
export type QueueDayStatus = (typeof QUEUE_DAY_STATUSES)[number];

export const CLOSE_MODES = ['SERVE_REMAINING', 'NOW'] as const;
export type CloseMode = (typeof CLOSE_MODES)[number];

/** Why a queue day ended (BR-02). All but SERVE_REMAINING use Close-now semantics. */
export const CLOSE_REASONS = ['SERVE_REMAINING', 'OWNER_NOW', 'AUTO_CLOSE', 'CUTOVER', 'ADMIN'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

/** Chairs are only FREE or BUSY: a call never reserves a chair (PRD v0.5, D-40). */
export const CHAIR_STATES = ['FREE', 'BUSY'] as const;
export type ChairState = (typeof CHAIR_STATES)[number];

export const ENTRY_STATES = ['WAITING', 'NEAR', 'SERVING', 'COMPLETED', 'MISSED', 'REMOVED', 'LEFT'] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

/** The line = WAITING + NEAR ordered by sortKey (BR-05). */
export const LINE_STATES: readonly EntryState[] = ['WAITING', 'NEAR'];

export const ENTRY_SOURCES = ['APP', 'WALK_IN'] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

/** Join-time location trust (BR-18). */
export const LOCATION_TRUSTS = ['VERIFIED', 'APPROXIMATE'] as const;
export type LocationTrust = (typeof LOCATION_TRUSTS)[number];

export const TRUST_REASONS = ['OK', 'POOR_ACCURACY', 'MOCK_LOCATION', 'NO_FIX', 'STALE_FIX', 'WALK_IN'] as const;
export type TrustReason = (typeof TRUST_REASONS)[number];

/** Arrival trust ("I'm here", Confirm arrival, Start, Back in line) (BR-18). */
export const ARRIVAL_TRUSTS = ['VERIFIED', 'UNCONFIRMED', 'OWNER_CONFIRMED'] as const;
export type ArrivalTrust = (typeof ARRIVAL_TRUSTS)[number];

export const ARRIVAL_REASONS = ['OK', 'TOO_FAR', 'MOCK_LOCATION', 'NO_FIX', 'STALE_FIX'] as const;
export type ArrivalReason = (typeof ARRIVAL_REASONS)[number];

/** Remove reason categories (QUE-03 default OTHER; CUS-06 shows the category). */
export const REMOVAL_REASONS = [
  'OTHER',
  'CUSTOMER_REQUEST',
  'DUPLICATE',
  'SERVICE_UNAVAILABLE',
  'NOT_ELIGIBLE',
  'MISCONDUCT',
  'WALKED_OUT',
  'DAY_CLOSED',
  'ADMIN',
] as const;
export type RemovalReason = (typeof REMOVAL_REASONS)[number];
/** Reasons an owner may pick on Remove. WALKED_OUT, DAY_CLOSED and ADMIN are set by the system. */
export const OWNER_REMOVAL_REASONS = ['OTHER', 'CUSTOMER_REQUEST', 'DUPLICATE', 'SERVICE_UNAVAILABLE', 'NOT_ELIGIBLE', 'MISCONDUCT'] as const;
export type OwnerRemovalReason = (typeof OWNER_REMOVAL_REASONS)[number];

export const LEFT_REASONS = ['LEAVE', 'GIVE_UP', 'ACCOUNT_DELETED'] as const;
export type LeftReason = (typeof LEFT_REASONS)[number];

/** Miss finalisation causes (BR-19). */
export const MISS_FINALISE_CAUSES = ['WINDOW_END', 'GIVE_UP', 'CLOSE', 'REMOVED'] as const;
export type MissFinaliseCause = (typeof MISS_FINALISE_CAUSES)[number];

export const RESTRICTION_REASONS = ['AUTO', 'ADMIN'] as const;
export type RestrictionReason = (typeof RESTRICTION_REASONS)[number];

// ---------------------------------------------------------------------------
// Config (§4.9, BR-24)
// ---------------------------------------------------------------------------

/** New scopes (CITY, SALON_TYPE) are new enum values with no schema change. */
export const CONFIG_SCOPES = ['GLOBAL', 'SALON'] as const;
export type ConfigScope = (typeof CONFIG_SCOPES)[number];

export const CONFIG_SOURCES = ['ADMIN', 'OWNER'] as const;
export type ConfigSource = (typeof CONFIG_SOURCES)[number];

// ---------------------------------------------------------------------------
// Notifications (§8) and presence (BR-16)
// ---------------------------------------------------------------------------

export const NOTIFICATION_CHANNELS = ['PUSH', 'SILENT_PUSH', 'WHATSAPP', 'SMS'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'DELIVERED', 'ACKED', 'FAILED', 'CANCELLED'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const PRESENCE_SOURCES = ['HEARTBEAT', 'PING_ACK', 'REQUEST'] as const;
export type PresenceSource = (typeof PRESENCE_SOURCES)[number];

// ---------------------------------------------------------------------------
// Small value types
// ---------------------------------------------------------------------------

export interface LatLng {
  lat: number;
  lng: number;
}

/** A device location fix as reported by the app (BR-18). */
export interface LocationFix extends LatLng {
  /** Reported horizontal accuracy (metres, 68%). */
  accuracyM: number;
  /** When the fix was taken (epoch ms, device clock corrected by the server). */
  takenAt: Millis;
  /** Android `isMock` / iOS simulated-location signal. */
  mock: boolean;
}

/** Weekday 0 = Sunday … 6 = Saturday (IST). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
