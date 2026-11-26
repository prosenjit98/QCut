/**
 * Queue engine types (PRD §7). The engine is a pure reducer over a QueueDay snapshot:
 *
 *   applyCommand(snapshot, command, ctx) → CommandResult | QueueError
 *
 * The snapshot is plain JSON (epoch-ms numbers, no Dates) so it survives a restart by
 * serialisation, and maps 1:1 onto the QueueDay / Chair / QueueEntry rows (see docs/API.md §DB mapping).
 */
import type { ConfigValues } from '../config/catalogue';
import type {
  ActorKind,
  ArrivalTrust,
  ChairState,
  CloseMode,
  CloseReason,
  EntrySource,
  EntryState,
  LatLng,
  LeftReason,
  LocationFix,
  LocationTrust,
  Millis,
  MissFinaliseCause,
  PresenceSource,
  QueueDayStatus,
  RemovalReason,
  SalonStatus,
  SalonType,
  TrustReason,
} from '../types';

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

/** Customer promises snapshotted on the entry at join (BR-24 "paramsSnapshot"). */
export interface EntryParams {
  graceMin: number;
  rejoinAfter: number;
  rejoinWindowMin: number;
}

export interface QueueEntry {
  id: string;
  source: EntrySource;
  customerUserId: string | null;
  /** Walk-in first name (≤ 20 chars). PII: purged when the day closes (BR-22). */
  walkInName: string | null;
  /** Immutable token (I6). */
  tokenNo: number;
  /** Line order; ties broken by tokenNo (fractional ranks, BR-05). */
  sortKey: number;
  state: EntryState;
  joinedAt: Millis;

  // ---- location trust (BR-18) ----
  trust: LocationTrust;
  trustReason: TrustReason;
  noFix: boolean;
  joinDistanceM: number | null;
  /** min(cap, 4 min × km). 0 for walk-ins and no-fix joins. */
  travelMin: number;
  /** joinedAt + travelMin (BR-06). */
  earliestCallAt: Millis;
  arrivedAt: Millis | null;
  arrivalTrust: ArrivalTrust | null;

  // ---- call / chair ----
  calledAt: Millis | null;
  /** Chair number while SERVING (the BUSY chair); null otherwise. A call never binds a chair. */
  chairNo: number | null;
  /** Running grace deadline. Null while paused (see graceRemainingMs) or not called. */
  graceDeadline: Millis | null;
  /** Remaining grace while frozen / on break (BR-09). */
  graceRemainingMs: number | null;
  /** Set once the GRACE_EXPIRY timer has been processed for the current call. */
  graceExpiredAt: Millis | null;
  /** Return-to-line hold (T9): not callable before this. */
  holdUntil: Millis | null;
  servingStartedAt: Millis | null;
  completedAt: Millis | null;
  serveNow: boolean;

  // ---- miss (BR-19) ----
  missedAt: Millis | null;
  rejoinUntil: Millis | null;
  finalisedAt: Millis | null;
  ownerInitiatedMiss: boolean;
  missRecorded: boolean;
  rejoinCount: number;

  // ---- end states ----
  endedAt: Millis | null;
  removalReason: RemovalReason | null;
  leftReason: LeftReason | null;
  lateCancel: boolean;
  autoCompleted: boolean;
  /** For Restore (T22) and Undo Remove (T21). */
  prevState: EntryState | null;
  prevSortKey: number | null;

  // ---- near / nudge ----
  nearAt: Millis | null;
  nearAlerted: boolean;
  lastNudgeAt: Millis | null;

  // ---- party & services ----
  partySize: number;
  serviceIds: string[];
  /** Per-person service minutes d (chosen services, else learned, else type default; BR-15). */
  durationMin: number;
  /** PII: purged when the day closes. */
  note: string | null;
  params: EntryParams;

  /** True while active (WAITING, NEAR, SERVING, or MISSED before finalisation); backs I5 / BR-11. */
  activeLock: boolean;
  version: number;
}

export interface Chair {
  /** Stable physical number 1…chairsTotal (BR-04). */
  number: number;
  active: boolean;
  state: ChairState;
  entryId: string | null;
}

export type UndoKind = 'START' | 'DONE' | 'NOT_HERE' | 'REMOVE';

/**
 * An undoable owner transition (BR-12): Start, Done, Not here or Remove, for 10 s, from any owner
 * device. Valid only while it is the latest undoable transition of the day (the newest record) and its
 * entry is unchanged since (entry.version).
 */
export interface UndoRecord {
  id: string;
  kind: UndoKind;
  entryId: string;
  at: Millis;
  expiresAt: Millis;
  /** entry.version right after the action; Undo is refused if the entry has changed since. */
  entryVersion: number;
  /** The chair the action occupied or freed (if any). */
  chairNo: number | null;
  /** Saved entry fields from before the action. */
  before: Partial<QueueEntry>;
  /**
   * START (serve-now) only (BR-07): FREE = a free chair beyond the outstanding calls; EXPIRED = a
   * called entry past grace went MISSED to make room; DISPLACED = the most recently called entry was
   * un-called (T5) to make room.
   */
  serveNow?: {
    victim: 'FREE' | 'EXPIRED' | 'DISPLACED';
    victimEntryId: string | null;
    victimBefore: Partial<QueueEntry> | null;
    victimVersion: number | null;
  };
  /** NOT_HERE / REMOVE: the action released the one-entry lock. */
  releasedLock: boolean;
  /** Entries fillChairs called in the same commit (BR-12 chair guard for Undo Done / Not here). */
  autoCalled?: string[];
}

export interface QueueDaySnapshot {
  id: string;
  salonId: string;
  salonType: SalonType;
  salonLocation: LatLng;
  businessDate: string;
  status: QueueDayStatus;
  /** Daily "Stop online joins" toggle (QUE-06). */
  onlineJoins: boolean;
  /** Break end; non-null = on Break (QUE-06). */
  breakUntil: Millis | null;
  chairsTotal: number;
  activeChairs: number;
  chairs: Chair[];
  entries: QueueEntry[];
  nextTokenNo: number;

  // ---- presence (BR-16) ----
  ownerLastPresenceAt: Millis;
  frozenSince: Millis | null;
  presencePingSentAt: Millis | null;
  lastOwnerActionAt: Millis;
  staleNotifiedAt: Millis | null;

  // ---- lifecycle (BR-01, BR-02) ----
  openedAt: Millis;
  /** Scheduled closing time from the salon's hours (null = none known). */
  closesAt: Millis | null;
  afterHoursNotifiedAt: Millis | null;
  /** End of this business day (next cutover). Forced close at this instant. */
  cutoverAt: Millis;
  closingDeadline: Millis | null;
  closedAt: Millis | null;
  closeReason: CloseReason | null;

  /** Recent undo records (expired ones are pruned). */
  undos: UndoRecord[];
  /** Entries called during the last committed command (for I8). */
  lastCommitCalls: string[];
  /** `queue.auto_call` in force at the last commit (for I7 and the Call next button). */
  autoCall: boolean;
  /** Time of the last committed command (the "now" invariants are evaluated at). */
  updatedAt: Millis;
  version: number;
}

// ---------------------------------------------------------------------------
// Context, actors, commands
// ---------------------------------------------------------------------------

export type Actor =
  | { kind: 'CUSTOMER'; userId: string }
  | { kind: 'OWNER'; userId: string; deviceId?: string }
  | { kind: 'ADMIN'; adminId: string }
  | { kind: 'SYSTEM' };

export interface EngineContext {
  now: Millis;
  /** Effective config for the salon (resolveConfig(...).values). */
  config: ConfigValues;
  actor: Actor;
}

/** Facts the API gathers (under the User + QueueDay row locks) for BR-17 join guards. */
export interface JoinFacts {
  salonStatus: SalonStatus;
  salonTypeEnabled: boolean;
  zoneEnabled: boolean;
  /** The customer has an active entry anywhere (DB, under the User row lock). */
  customerHasActiveEntry: boolean;
  /** Active JoinRestriction end (AUTO or ADMIN), if any. */
  restrictedUntil: Millis | null;
  /** Joins by this customer in the rolling 24 h before now. */
  joinsLast24h: number;
  /** Last join by this customer at this salon (5-min cooldown). */
  lastJoinAtThisSalon: Millis | null;
  /** Every chosen service is queueable. */
  servicesQueueable: boolean;
}

export type TimerKind =
  | 'EARLIEST_CALL'
  | 'HOLD_END'
  | 'GRACE_EXPIRY'
  | 'REJOIN_WINDOW_END'
  | 'BREAK_END'
  | 'PRESENCE_CHECK'
  | 'STALE_CHECK'
  | 'CLOSING_DEADLINE'
  | 'AFTER_HOURS'
  | 'AUTO_CLOSE'
  | 'CUTOVER';

export interface TimerSpec {
  kind: TimerKind;
  dueAt: Millis;
  entryId?: string;
}

interface EntryRef {
  entryId: string;
  /** Optional optimistic check: the entry version the client saw. Mismatch → STALE_VERSION. */
  entryVersion?: number;
}

export type QueueCommand =
  | {
      type: 'JOIN';
      entryId: string;
      customerUserId: string;
      partySize: number;
      serviceIds: string[];
      durationMin: number;
      note?: string | null;
      fix: LocationFix | null;
      /** Notifications are on, or the customer ticked "I'll keep QCut open" (CUS-01). */
      notificationsOk: boolean;
      facts: JoinFacts;
    }
  | { type: 'WALK_IN'; entryId: string; name?: string | null; partySize?: number; serviceIds?: string[]; durationMin: number }
  | { type: 'CALL_NEXT' }
  | ({ type: 'START'; chairNo?: number } & EntryRef)
  | ({ type: 'DONE' } & EntryRef)
  | ({ type: 'RETURN_TO_LINE' } & EntryRef)
  | ({ type: 'WALKED_OUT' } & EntryRef)
  | ({ type: 'NOT_HERE' } & EntryRef)
  | ({ type: 'BACK_IN_LINE' } & EntryRef)
  | ({ type: 'RECALL_NOW'; customerActiveElsewhere?: boolean } & EntryRef)
  | ({ type: 'LEAVE'; reason?: Extract<LeftReason, 'LEAVE' | 'ACCOUNT_DELETED'> } & EntryRef)
  | ({ type: 'GIVE_UP' } & EntryRef)
  | ({ type: 'REMOVE'; reason?: RemovalReason } & EntryRef)
  | ({ type: 'RESTORE'; customerActiveElsewhere?: boolean } & EntryRef)
  | { type: 'UNDO'; undoId: string; customerActiveElsewhere?: boolean }
  | ({ type: 'IM_HERE'; fix: LocationFix | null } & EntryRef)
  | ({ type: 'CONFIRM_ARRIVAL' } & EntryRef)
  | ({ type: 'NUDGE' } & EntryRef)
  | { type: 'SET_CHAIRS'; count: number }
  | { type: 'START_BREAK'; until: Millis }
  | { type: 'END_BREAK' }
  | { type: 'SET_ONLINE_JOINS'; enabled: boolean }
  | { type: 'CLOSE'; mode: CloseMode }
  | { type: 'REOPEN'; activeChairs?: number; salonStatus: SalonStatus; closesAt?: Millis | null }
  | { type: 'OWNER_PRESENCE'; source: PresenceSource }
  | { type: 'TIMER'; timer: TimerKind; entryId?: string }
  | { type: 'SYNC' };

export type QueueCommandType = QueueCommand['type'];

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type QueueEventType =
  | 'DAY_OPENED'
  | 'DAY_REOPENED'
  | 'DAY_CLOSING'
  | 'DAY_CLOSED'
  | 'ENTRY_JOINED'
  | 'WALK_IN_ADDED'
  | 'ENTRY_NEAR'
  | 'ENTRY_CALLED'
  | 'CALL_WITHDRAWN'
  | 'ENTRY_STARTED'
  | 'SERVE_NOW'
  | 'ENTRY_COMPLETED'
  | 'ENTRY_AUTO_COMPLETED'
  | 'RETURNED_TO_LINE'
  | 'WALKED_OUT'
  | 'GRACE_EXPIRED'
  | 'ENTRY_MISSED'
  | 'BACK_IN_LINE'
  | 'RECALLED'
  | 'ENTRY_LEFT'
  | 'LATE_CANCEL'
  | 'ENTRY_REMOVED'
  | 'ENTRY_RESTORED'
  | 'UNDONE'
  | 'IM_HERE'
  | 'ARRIVAL_CONFIRMED'
  | 'NUDGED'
  | 'MISS_FINALISED'
  | 'MISS_RECORDED'
  | 'MISS_UNRECORDED'
  | 'CHAIRS_CHANGED'
  | 'BREAK_STARTED'
  | 'BREAK_ENDED'
  | 'ONLINE_JOINS_CHANGED'
  | 'OWNER_PRESENT'
  | 'OWNER_FROZEN'
  | 'OWNER_UNFROZEN'
  | 'PRESENCE_PING'
  | 'STALE'
  | 'AFTER_HOURS'
  | 'PII_PURGED';

/** Append-only QueueEvent. `data` holds IDs and non-personal values only (BR-22). */
export interface QueueEvent {
  type: QueueEventType;
  at: Millis;
  actor: ActorKind;
  entryId?: string;
  data?: Record<string, string | number | boolean | null | string[]>;
}

export type NotificationType =
  | 'JOINED'
  | 'NEAR'
  | 'YOUR_TURN'
  | 'CALL_WITHDRAWN'
  | 'BACK_IN_LINE_RESTORED'
  | 'UNDO_CORRECTION'
  | 'NUDGE'
  | 'MISSED'
  | 'WELCOME_BACK'
  | 'REMOVED'
  | 'DAY_CLOSED'
  | 'BREAK_STARTED'
  | 'BREAK_ENDED'
  | 'RATE_VISIT'
  | 'RATE_VISIT_CANCEL'
  | 'OWNER_IM_HERE_UNCONFIRMED'
  | 'OWNER_MISSED_CUSTOMER_BACK'
  | 'OWNER_PRESENCE_PING'
  | 'OWNER_STALE_QUEUE'
  | 'OWNER_OPEN_AFTER_HOURS';

/** A notification to send AFTER commit (A8). The API resolves recipients, language and channel. */
export interface NotificationIntent {
  type: NotificationType;
  to: { kind: 'CUSTOMER'; userId: string; entryId: string } | { kind: 'OWNER'; salonId: string };
  /** HIGH for Near / Your turn / corrections; SILENT for presence pings. */
  priority: 'HIGH' | 'NORMAL' | 'SILENT';
  /** Template variables (non-personal: token, grace minutes, times). */
  vars: Record<string, string | number>;
  /** YOUR_TURN: needs an ack; after notify.turn_ack_timeout_sec use the fallback channel (BR-16). */
  ackRequired?: boolean;
  /** Earliest send time (RATE_VISIT is sent 20 min after Done). */
  notBefore?: Millis;
  /** Collapse/replace key (e.g. `entry:<id>:rate`). */
  collapseKey?: string;
}

export interface CommandOk {
  ok: true;
  snapshot: QueueDaySnapshot;
  events: QueueEvent[];
  /** All pending deadlines after commit (persist as DB columns; the sweeper fires due ones). */
  timers: TimerSpec[];
  notifications: NotificationIntent[];
  /** Set when the command is undoable (Start, Done, Not here, Remove). */
  undo?: { id: string; expiresAt: Millis };
  /** True when nothing changed (e.g. a timer that was not yet due). Version is not bumped. */
  noop: boolean;
}

export type QueueErrorCode =
  | 'INVALID_TRANSITION'
  | 'FORBIDDEN_ACTOR'
  | 'NOT_OWN_ENTRY'
  | 'ENTRY_NOT_FOUND'
  | 'STALE_VERSION'
  | 'ALREADY_DONE'
  | 'QUEUE_NOT_OPEN'
  | 'QUEUE_CLOSING'
  | 'QUEUE_CLOSED'
  | 'ON_BREAK'
  | 'OWNER_OFFLINE_FROZEN'
  | 'AUTO_CALL_ON'
  | 'NO_FREE_CHAIR'
  | 'NO_CALLABLE_ENTRY'
  | 'ALL_CHAIRS_BUSY'
  | 'CHAIR_NOT_FOUND'
  | 'CHAIR_INACTIVE'
  | 'CHAIR_BUSY'
  | 'CHAIRS_OUT_OF_RANGE'
  | 'CHAIRS_IN_USE'
  | 'BREAK_INVALID'
  | 'NOT_ON_BREAK'
  | 'REJOIN_USED'
  | 'MISS_FINALISED'
  | 'RESTORE_NOT_ALLOWED'
  | 'UNDO_NOT_AVAILABLE'
  | 'UNDO_EXPIRED'
  | 'UNDO_CHAIR_TAKEN'
  | 'NUDGE_TOO_SOON'
  | 'NUDGE_WALK_IN'
  | 'ALREADY_CONFIRMED'
  | 'DUPLICATE_ENTRY_ID'
  | 'CUSTOMER_HAS_ACTIVE_ENTRY'
  | 'REOPEN_NOT_ALLOWED'
  | 'SALON_SUSPENDED'
  // ---- BR-17 / BR-18 join guards ----
  | 'SALON_NOT_VERIFIED'
  | 'SALON_TYPE_DISABLED'
  | 'ZONE_NOT_ENABLED'
  | 'ONLINE_JOINS_OFF'
  | 'OWNER_NOT_RESPONDING'
  | 'QUEUE_FULL'
  | 'PAST_LAST_JOIN'
  | 'CLOSES_BEFORE_TURN'
  | 'ALREADY_IN_QUEUE'
  | 'JOIN_RESTRICTED'
  | 'NOTIFICATIONS_REQUIRED'
  | 'SERVICE_NOT_QUEUEABLE'
  | 'JOIN_LIMIT_24H'
  | 'JOIN_COOLDOWN'
  | 'PARTY_TOO_LARGE'
  | 'NOTE_TOO_LONG'
  | 'NAME_TOO_LONG'
  | 'OUT_OF_RADIUS'
  | 'NO_FIX_CAP'
  | 'INVARIANT_VIOLATION';

export interface QueueError {
  ok: false;
  code: QueueErrorCode;
  /** Non-personal details for the message (e.g. `{ token: 12 }` for "Can't undo: #12 is in the chair"). */
  details?: Record<string, string | number | boolean | null>;
}

export type CommandResult = CommandOk | QueueError;

/** Parameters to open a queue day (QUE-01). */
export interface OpenQueueDayInput {
  id: string;
  salonId: string;
  salonType: SalonType;
  salonLocation: LatLng;
  salonStatus: SalonStatus;
  businessDate: string;
  chairsTotal: number;
  activeChairs: number;
  /** Scheduled close from hours (null if none / closed day; the UI warns, QUE-01). */
  closesAt: Millis | null;
  /** End of this business day. */
  cutoverAt: Millis;
}

export type { CloseMode, MissFinaliseCause };
