# QCut API contract (v1)

This is the contract for the three builders: the NestJS API (`apps/api`), the Next.js admin web (`apps/web`) and the bare React Native app (`apps/mobile`). The source of truth for behaviour is `docs/PRD.md` (v0.4). Interpretations are in `docs/DECISIONS.md`. Types, zod schemas, the queue engine, config, i18n and error codes come from `@qcut/shared`. **Do not re-implement them.**

- **Base URL:** `http://localhost:4100/api/v1` in dev. Web runs on `3100`, Metro on `8098`, Postgres on `5434`. Android/iOS app id: `com.qcut.app`.
- **Bodies:** JSON, validated with the named zod schema from `@qcut/shared` (`schemas.ts`). "Schema" columns below give the export name without the `Schema` suffix. For example, `joinRequest` means `joinRequestSchema`.
- **Times:** epoch milliseconds (UTC) named `…At`. Business dates are IST `YYYY-MM-DD`. Wall times are `HH:mm` IST (D-37).
- **Errors:** every non-2xx response is `errorResponse` = `{ error: { code, message, details? } }`. The HTTP status comes from `ERROR_HTTP_STATUS[code]`. `message` is English, and clients localise with `errorText(lang, code, details)`.
- **Idempotency:** every queue command and join takes an `Idempotency-Key` header (UUID v4). A repeated key returns the stored response (`CommandLog`), and a key reused with a different body returns `IDEMPOTENCY_CONFLICT`.
- **Language:** clients send `Accept-Language: bn|en|hi`. Server-generated texts (pushes, WhatsApp) use the user's stored `language`.

## 1. Auth

**Phone + OTP for app users (AUTH-02).** OTPs are 6 digits and valid for 5 min. A phone gets at most 4 sends per 15 min, at least 30 s apart (`checkOtpSend`). The channel order is WhatsApp, then SMS if not delivered in 20 s; the channel that last worked for the number goes first (`otpChannelOrder`). The SMS text is English (`otpSmsText` / `SMS_TEMPLATES`) and carries the SMS Retriever hash. There are per-IP and global hourly caps (`otp.ip_hourly_cap`, `otp.global_hourly_cap`), with an alert when hit. With `OTP_DEV_ECHO=true` (dev only), the response includes `devOtp`.

**Tokens (as in Okidoc).**
- The JWT access token lasts 15 min. Claims are `jwtClaims` = `{ sub, role, sid, salonId?, caps? }`.
- The opaque refresh token rotates on every refresh and expires after 360 days idle. It is stored hashed on `Device.refreshTokenHash` (admin: `AdminSession`).
- Device limits: an owner can have 2 devices, a customer 1 (`maxDevices`). A new sign-in beyond the limit returns `DEVICE_LIMIT`, and the client offers "sign out other device".
- The role is chosen once at sign-up and is permanent (§2.1). A deleted account's phone stays bound to its role for 30 days (`RoleBinding`, `allowedSignupRole`), and a mismatch returns `ROLE_BOUND`.

**Admins (ADM-08).** Admins sign in with email + password (no second step). They have a 30-min idle timeout. The role is `SUPER_ADMIN` or `AGENT`, with an optional `COMPLIANCE_READER` capability. Sign-in is rate-limited: 10 attempts per email and IP, 30 per email and 50 per IP, each per 15 minutes (`RATE_LIMITED`).

**Staff enrolment.** `POST /admin/admin-users` creates the account with no password and returns a one-time `setupToken` (72 h, also re-issued by `POST /admin/admin-users/:id/setup-token`). The new user calls `POST /admin/auth/setup/start` (checks the token and returns the account's email), then `POST /admin/auth/setup` with a password, which signs them in. The token is single-use: it stops working once a password is set. A deactivated account (`AdminUser.active = false`) can't sign in and its sessions are revoked.

**No account enumeration.** `POST /auth/otp/send` answers identically for registered and unregistered numbers (same shape, same channel rule). The channel that last worked is taken from the number's send log, not from the account.

**Device limit.** On `DEVICE_LIMIT` the client calls `POST /auth/devices/revoke-others` with the same body (or repeats `POST /auth/otp/verify` with the extra field `signOutOtherDevices: true`): the oldest sessions are revoked (`session.revoked` on their `user:` room) and sign-in continues. The challenge is not consumed by the `DEVICE_LIMIT` refusal.

**Owner PIN (SAL-04).** Protected actions (the Salon, Feedback and More tabs, Close now, delete) need a short-lived `pinToken` from `POST /owner/pin/verify`. **Placement: the `X-Owner-Pin-Token` header** (canonical, every protected route). For compatibility the API also accepts a body `pinToken` where a schema has one (`closeRequest`, `deleteAccountRequest`, owner config writes). It lasts `OWNER_PIN_TOKEN_TTL_SECONDS` (300 s).

**Guards.** `@Roles(...)` uses the JWT role. A `@Feature(flagKey)` guard returns `FEATURE_OFF` when the effective flag is false for the salon. Config is resolved per salon on every call (NFR-09).

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| POST | `/auth/otp/send` | public | `otpSendRequest` | `otpSendResponse` | INVALID_PHONE, OTP_TOO_SOON, OTP_LIMIT, OTP_CAP_REACHED, RATE_LIMITED | AUTH-02 |
| POST | `/auth/otp/verify` | public | `otpVerifyRequest` | `otpVerifyResponse` (`SIGNED_IN` or `NEEDS_SIGNUP`) | OTP_INVALID, OTP_EXPIRED, OTP_TOO_MANY_ATTEMPTS, DEVICE_LIMIT, ACCOUNT_BLOCKED | AUTH-02 |
| POST | `/auth/devices/revoke-others` | public (the same OTP challenge) | `otpVerifyRequest` (repeat the body that got DEVICE_LIMIT) | `otpVerifyResponse` (`SIGNED_IN`) | OTP_INVALID, OTP_EXPIRED, OTP_TOO_MANY_ATTEMPTS, ACCOUNT_BLOCKED | AUTH-02 ("sign out other device") |
| POST | `/auth/signup` | signupToken | `signupRequest` | `authResult` | SIGNUP_TOKEN_INVALID, ROLE_BOUND, VALIDATION_FAILED | AUTH-03, L2, L7 |
| POST | `/auth/refresh` | refresh token | `refreshRequest` | `authTokens` | UNAUTHENTICATED, TOKEN_EXPIRED | AUTH-02 |
| POST | `/auth/logout` | any app user | `logoutRequest` | `okResponse` | — | AUTH-02 |
| POST | `/admin/auth/login` | public | `adminLoginRequest` | `adminAuthResult` | UNAUTHENTICATED, RATE_LIMITED | ADM-08 |
| POST | `/admin/auth/refresh` | admin refresh | `refreshRequest` (`deviceId` optional for admins; the web's stable `web-<uuid>` is accepted and ignored) | `authTokens` | UNAUTHENTICATED | ADM-08 |
| POST | `/admin/auth/setup/start` | setupToken | `{ setupToken }` | `{ email }` | UNAUTHENTICATED | ADM-08 (staff enrolment step 1) |
| POST | `/admin/auth/setup` | setupToken | `{ setupToken, password (10–200) }` | `adminAuthResult` (signed in) | UNAUTHENTICATED | ADM-08 (step 2) |
| POST | `/admin/auth/logout` | admin | — | `okResponse` | — | ADM-08 |

## 2. Account (customer and owner)

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| GET | `/me` | CUSTOMER, OWNER | — | `meUser` (includes the user's own `phone`, +91XXXXXXXXXX) | — | AUTH-03 |
| PATCH | `/me` | CUSTOMER, OWNER | `updateMeRequest` | `meUser` | VALIDATION_FAILED | AUTH-03 |
| PUT | `/me/push-token` | CUSTOMER, OWNER | `pushTokenRequest` | `okResponse` | — | §8 |
| DELETE | `/me` | CUSTOMER, OWNER (+PIN for owner) | `deleteAccountRequest` | `okResponse` | DELETE_BLOCKED_QUEUE_OPEN, DELETE_BLOCKED_SERVING, PIN_REQUIRED | AUTH-04 (D-07) |
| GET | `/me/misses` | CUSTOMER | — | `missSummary` | — | CUS-06, BR-19 |
| GET | `/me/stats` | CUSTOMER | — | `customerStatsResponse` (own entries, 12 months) | — | CUS-06 |
| POST | `/public/deletion-requests` | public (OTP purpose `DELETION_REQUEST`) | `publicDeletionRequest` | `okResponse` | OTP_INVALID, OTP_EXPIRED, DELETE_BLOCKED_SERVING, DELETE_BLOCKED_QUEUE_OPEN | AUTH-04, Play |
| GET | `/config/client?salonId=` | public | — | `clientConfigResponse` (`clientConfig(values)`) | — | §4.9 |
| GET | `/health` | public | — | `{ ok, version, serverTime }` | — | NFR-11 |

**Web deletion form.** After the OTP check: no account for the number → `{ ok: true }` (the same success shape, so the form never reveals whether an account exists); deleted → `{ ok: true }`; blocked right now → 409 `DELETE_BLOCKED_SERVING` (the customer is in the chair) or `DELETE_BLOCKED_QUEUE_OPEN` (the owner's queue is open). Only the verified holder of the number sees the blocked codes; they retry later.

**Deletion.** For a customer, the API first applies `LEAVE {reason: 'ACCOUNT_DELETED'}` with actor `SYSTEM` to any active entry. It then tombstones `User.phone`, writes a `RoleBinding`, anonymises feedback (`userId = null`) and deletes comments. For an owner, deletion is refused while a QueueDay is OPEN or CLOSING. Otherwise the salon is set to ARCHIVED with `purgeAfter` = now + 30 days.

## 3. Discovery and reference data (DSC, MAP, ADM-07)

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| GET | `/areas` | public | — | `areasResponse` (zones + areas, with `enabled` flags) | — | DSC-01, MAP-02 |
| GET | `/zones` | public | — | the same `areasResponse` (alias of `/areas`) | — | DSC-01 |
| GET | `/discovery/salons` | public (customer token optional) | `discoveryQuery` (query string) | `discoveryResponse` | VALIDATION_FAILED (`lat` without `lng` or the reverse) | DSC-01, DSC-02 |
| GET | `/salons/:salonId` | public (customer token gives `join`) | — | `salonDetail` | SALON_NOT_FOUND | DSC-03 |
| GET | `/salons/:salonId/reels` | public | — | `reelsResponse` (salon's own active reels, then QCut picks; empty when `engagement.reels.enabled` is off) | SALON_NOT_FOUND | Reels |
| GET | `/service-templates?type=` | OWNER, AGENT, SUPER_ADMIN | — | `serviceTemplateView[]` | — | SAL-03 |
| GET | `/feedback-tags?type=` | CUSTOMER, OWNER | — | `feedbackTagView[]` | — | FBK-01 |

Discovery works like this:
- `maxWaitMin` keeps only salons whose current wait lower bound (`waitLowMin`) is at most that many minutes; salons with no wait estimate (not open, ETA hidden) are left out.
- `salonDetail.join.reason` is an error code (`ERROR_CODES`, e.g. `QUEUE_DAY_NOT_FOUND`, `QUEUE_CLOSED`, `ALREADY_IN_QUEUE`) or null; localise it with `errorText`.
- QCut is open anywhere in India: zones and areas no longer gate discovery or joins. Only VERIFIED salons are listed (when `verification.required_before_listing` is on) that are not SUSPENDED or ARCHIVED, are pinned on site and are of enabled types.
- With `lat`/`lng`: a bounding box (`boundingBox`) plus `haversineM`, sorted by distance. Without a point (location off): every listed salon across India, best rated first, no `distanceM`, narrowed by `q` (scan capped at 500). A legacy `areaId` still centres the search on that area. `outOfArea` is always false and `areaId` null (kept for older app builds).
- `status` comes from `salonCardStatus(todayQueueDay, salonStatus, now, cfg)`. `inLine`, `people` and the wait come from `publicQueueSummary`.
- `rating` is `publicRating(...)`: shown only with the flag on and at least 5 ratings. `openTill` comes from `isOpenNow`.
- The map view needs `discovery.map.enabled`. The list always works.

## 4. Customer queue (CUS-01..06, BR-17, BR-18)

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| POST | `/salons/:salonId/queue/join` | CUSTOMER, `Idempotency-Key` | `joinRequest` | `joinResponse` | Every BR-17/BR-18 code: SALON_SUSPENDED, SALON_NOT_VERIFIED, SALON_TYPE_DISABLED, ZONE_NOT_ENABLED, QUEUE_CLOSED, QUEUE_CLOSING, ONLINE_JOINS_OFF, OWNER_NOT_RESPONDING, ALREADY_IN_QUEUE, JOIN_RESTRICTED, NOTIFICATIONS_REQUIRED, SERVICE_NOT_QUEUEABLE, JOIN_LIMIT_24H, JOIN_COOLDOWN, PARTY_TOO_LARGE, NOTE_TOO_LONG, QUEUE_FULL, PAST_LAST_JOIN, CLOSES_BEFORE_TURN, OUT_OF_RADIUS, NO_FIX_CAP, QUEUE_DAY_NOT_FOUND | CUS-01, BR-17, BR-18 |
| GET | `/me/entry` | CUSTOMER | — | `myEntryResponse` | — | CUS-02 |
| POST | `/entries/:entryId/im-here` | CUSTOMER (own) | `imHereRequest` | `customerEntryView` | NOT_OWN_ENTRY, MISS_FINALISED, INVALID_TRANSITION | CUS-02, CUS-05, BR-18 |
| POST | `/entries/:entryId/leave` | CUSTOMER (own) | — | `customerEntryView` | NOT_OWN_ENTRY, ALREADY_DONE, INVALID_TRANSITION | CUS-04 (T14) |
| POST | `/entries/:entryId/give-up` | CUSTOMER (own) | — | `customerEntryView` | MISS_FINALISED, INVALID_TRANSITION | CUS-04 (T15) |
| POST | `/notifications/ack` | CUSTOMER, OWNER | `notificationAckRequest` | `okResponse` | NOT_FOUND | CUS-03, BR-16 |
| POST | `/me/entries/:entryId/ack-turn` | CUSTOMER (own) | — | `{ ok: true, acked }` | NOT_FOUND | BR-16 (ack by entry: acks every unacknowledged YOUR_TURN push of the entry; **the app's turn ack**) |
| GET | `/me/history?cursor=` | CUSTOMER | — | `historyResponse` | — | CUS-06 |

**Join algorithm (BR-03, A25).** In one transaction:
1. `SELECT … FOR UPDATE` the `User` row, then the `QueueDay` row (always in this order).
2. Gather `JoinFacts`: salon status, type and zone enabled, any active entry in the DB, any active `JoinRestriction`, `JoinAttempt` count over 24 h, the last join at this salon, and whether the services are queueable.
3. Resolve `durationMin` with `resolveDurationMin`.
4. Call `applyCommand(snapshot, {type:'JOIN', …}, {now, config, actor:{kind:'CUSTOMER', userId}})`.
5. Persist the snapshot, events, timers, notifications and the `JoinAttempt`. Refusals are logged with their code (BR-18).

The partial unique index `QueueEntry_one_active_per_customer` is the backstop. On a unique violation, return `ALREADY_IN_QUEUE`. Join coordinates are stored rounded (`roundCoord`) and purged after 7 days.

**"I'm here" from MISSED** notifies the owner (`OWNER_MISSED_CUSTOMER_BACK`). The owner then taps Back in line.

**Turn alert ack (BR-16).** A `YOUR_TURN` push needs an ack within 60 s. The ack is sent when the notification is opened (`POST /notifications/ack` with the push's `notificationId`), or when the app shows the called state / is foregrounded on My queue (`POST /me/entries/:entryId/ack-turn`, no notification id needed). Without an ack, the worker sends the fallback on `resolveTurnFallback(cfg['notify.turn_fallback'], user.fallbackChannel)` using `wa.turnFallback` or `SMS_TEMPLATES.TURN_FALLBACK` (vars `token`, `salon`; no chair number, so the DLT template text changed and must be re-registered). Push texts render `HH:mm` vars in the reader's language (`formatTimeLocal`).

## 5. Feedback (FBK-01, FBK-02, BR-21)

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| POST | `/entries/:entryId/feedback` | CUSTOMER (own), flag `feedback.enabled` | `feedbackRequest` | `feedbackView` | FEEDBACK_NOT_ALLOWED, FEATURE_OFF | FBK-01 |
| GET | `/me/entries/:entryId/feedback` | CUSTOMER (own) | — | `feedbackView` ("Change rating" pre-fill) | NOT_FOUND (not rated) | FBK-01 |
| PATCH | `/feedback/:feedbackId` | CUSTOMER (own) | `feedbackRequest` | `feedbackView` | FEEDBACK_EDIT_EXPIRED | FBK-01 |
| GET | `/owner/feedback?cursor=` | OWNER (+PIN) | — | `ownerFeedbackResponse` | PIN_REQUIRED | FBK-02 |
| POST | `/owner/feedback/:feedbackId/report` | OWNER (+PIN) | `reportCommentRequest` | `okResponse` | — | FBK-02 |

Eligibility is checked with `canRate(...)`. Comments go through `sanitizeComment` (phone numbers and URLs stripped, at most 300 characters). Owners see a date only, never a name. After each change, `Salon.ratingAvg` and `ratingCount` are recomputed with `ratingStats` (excluded ratings left out).

## 6. Owner salon (SAL-01..05, MAP-01..03)

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| POST | `/owner/salon` | OWNER | `registerSalonRequest` | `ownerSalonView` | SALON_EXISTS, SALON_TYPE_DISABLED, VALIDATION_FAILED | SAL-01 |
| GET | `/owner/salon` | OWNER | — | `ownerSalonView` | SALON_NOT_FOUND | SAL-05 |
| PATCH | `/owner/salon` | OWNER (+PIN) | `updateSalonRequest` | `ownerSalonView` | PIN_REQUIRED | SAL-01, SAL-04 |
| POST | `/owner/salon/pin` | OWNER | `salonPinRequest` | `ownerSalonView` | PIN_FIX_REJECTED (`pinFixAcceptable`: ≤ 50 m, fresh, no mock) | SAL-01, MAP-01 |
| PUT | `/owner/salon/hours` | OWNER (+PIN) | `hoursRequest` | `ownerSalonView` | HOURS_INVALID (`validateHours` details) | SAL-02 |
| POST | `/owner/salon/closed-today` | OWNER | `closedTodayRequest` | `ownerSalonView` | — | SAL-02 |
| PUT | `/owner/salon/services` | OWNER (+PIN) | `servicesRequest` | `ownerSalonView` | — | SAL-03 |
| POST | `/owner/salon/photos` | OWNER (multipart `file`; +PIN when replacing) | — | `ownerSalonView` | VALIDATION_FAILED, PIN_REQUIRED | SAL-01 |
| DELETE | `/owner/salon/photos/:photoId` | OWNER (+PIN) | — | `ownerSalonView` | — | SAL-01 |
| GET | `/owner/salon/reels` | OWNER | — | `reelsResponse` | — | Reels |
| POST | `/owner/salon/reels` | OWNER (+PIN) | `reelAddRequest` | `reelsResponse` | VALIDATION_FAILED (`issue`: UNSUPPORTED_REEL_LINK, DUPLICATE, TOO_MANY_REELS), PIN_REQUIRED | Reels |
| DELETE | `/owner/salon/reels/:reelId` | OWNER (+PIN) | — | `reelsResponse` | NOT_FOUND, PIN_REQUIRED | Reels |
| POST | `/owner/salon/submit` | OWNER | — | `ownerSalonView` (status SUBMITTED) | VALIDATION_FAILED (shop-front photo, pin) | SAL-01, BR-20 |
| GET | `/owner/analytics?days=7\|30\|90` | OWNER (no PIN: aggregate counts only) | `analyticsQuery` | `ownerAnalyticsResponse` | VALIDATION_FAILED | Insights |
| GET | `/owner/drafts` | OWNER | — | `draftListResponse` (drafts whose `draftOwnerPhoneHash` matches) | — | SAL-01, ADM-04 |
| POST | `/owner/drafts/:draftId/accept` | OWNER (OTP on own phone) | `draftAcceptRequest` | `ownerSalonView` | NOT_FOUND, SALON_EXISTS | SAL-01, ADM-04 |
| POST | `/owner/pin` | OWNER | `ownerPinSetRequest` | `okResponse` | — | SAL-04 |
| POST | `/owner/pin/verify` | OWNER | `ownerPinVerifyRequest` | `ownerPinVerifyResponse` | PIN_INVALID, RATE_LIMITED | SAL-04 |
| POST | `/owner/pin/reset` | OWNER (OTP purpose `PIN_RESET`) | `ownerPinResetRequest` | `okResponse` | OTP_INVALID | SAL-04 |
| GET | `/owner/config` | OWNER | — | `ownerConfigResponse` (the 3 `OWNER_EDITABLE_KEYS`; each item has `adminValue`, the ceiling for lower-only keys) | — | SAL-05, §4.9 |
| PUT | `/owner/config/:key` | OWNER (+PIN) | `ownerConfigWriteRequest` | `ownerConfigResponse` | CONFIG_LOCKED ("Set by QCut"), NOT_OWNER_EDITABLE, OUT_OF_RANGE, ABOVE_ADMIN_VALUE (`validateOwnerConfigWrite`) | SAL-05, BR-24 |

Defaults: `showPhone` is off and `privacyBoard` is on for FEMALE salons (SAL-04). A salon is listed only when VERIFIED and pinned. A walk-in queue works before verification (statuses in `SALON_STATUSES_CAN_OPEN`). An owner config write also records a `ConfigChange` (source OWNER).

## 7. Owner presence (BR-16)

| Method | Path | Auth | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| POST | `/owner/presence/heartbeat` | OWNER | `heartbeatRequest` | `heartbeatResponse` | — | BR-16, QUE-08 |
| POST | `/owner/presence/ping-ack` | OWNER (works when backgrounded) | `pingAckRequest` | `okResponse` | NOT_FOUND | BR-16, A10 |

How presence works:
- The app sends a heartbeat every `presence.heartbeat_sec` (60 s) while foregrounded. Board mode keeps the tablet foregrounded.
- Presence is recorded on every authenticated owner request. The API applies the command `OWNER_PRESENCE` to today's QueueDay, and also applies it after a failed owner command (D-26). It updates `Device.lastHeartbeatAt` or `lastPingAckAt`.
- The engine schedules `PRESENCE_CHECK` timers. At 3 min of silence it emits `OWNER_PRESENCE_PING` (SILENT). The worker sends a high-priority FCM **data** message `{ type: 'PRESENCE_PING', pingId }` to each owner device, where `pingId` is the `Notification.id`. The app must ack over HTTPS even when backgrounded.
- At 5 min the day freezes: grace is backdated and calls stop. At 10 min, joins return `OWNER_NOT_RESPONDING` and the salon card shows "Salon not responding".
- Presence never depends on the socket.

## 8. Queue console (QUE-01..08) → engine commands

Every endpoint below needs role OWNER, the `Idempotency-Key` header and the salon's **current business day** QueueDay. Today's QueueDay is found with `businessDateFor(now, cutover)`, or the latest OPEN or CLOSING day whose `cutoverAt > now`. The optional `entryVersion` in the body is the optimistic check (`STALE_VERSION` → refetch). The response is `commandResponse` = `{ board: ownerBoardView, undo, entryIds, created }`: `entryIds` = entries the command created or changed (token order), `created` = `{ entryId, token }` of a new walk-in, else null. `ownerBoardView.serving` lists the entries in the chair (by chair number) with `id`, `version` (send as `entryVersion` to Done / Return to line / Walked out), `token`, `label`, `partySize`, `serviceIds` and `startedAt`. **Chairs (PRD v0.5, D-40):** `chairs[]` are `{ number, active, state: FREE | BUSY, entryId, token, label, partySize, since }`; a chair is never reserved, so only BUSY chairs carry an entry (the person in it). `called[]` lists the outstanding calls (oldest first) with `graceDeadline` / `graceRemainingMs` / `graceExpired`; called rows have `chairNo: null` (a call names no chair). `openChairs` = FREE active chairs not yet spoken for by a call (`called.length ≤ FREE chairs`, I3). `undos` holds at most one record: only the latest transition can be undone (BR-12). Missed rows carry `badges.backAfterMiss` once the customer tapped I'm here after the miss. The owner app is **online-only** (L5): no offline writes.

| Method | Path | Request | Engine command | Main errors | Req / row |
|---|---|---|---|---|---|
| POST | `/owner/queue/open` | `openQueueRequest` | `openQueueDay(...)` | QUEUE_ALREADY_OPEN, SALON_SUSPENDED, CHAIRS_OUT_OF_RANGE | QUE-01, BR-01 |
| GET | `/owner/queue` | — | (read) `ownerBoardView` + `summary` (`daySummary`). Returns today's day **even when CLOSED**, so Reopen is reachable; 404 only when no day was opened for the current business day | QUEUE_DAY_NOT_FOUND | QUE-02, QUE-07 |
| POST | `/owner/queue/walk-ins` | `walkInRequest` | `WALK_IN` | QUEUE_CLOSING, QUEUE_CLOSED, PARTY_TOO_LARGE, NAME_TOO_LONG | QUE-04, T2 |
| POST | `/owner/queue/call-next` | — | `CALL_NEXT` | AUTO_CALL_ON, ON_BREAK, NO_FREE_CHAIR, NO_CALLABLE_ENTRY | QUE-03, T4 |
| POST | `/owner/queue/entries/:id/start` | `startRequest` (`chairNo?`: pick a FREE chair; default the lowest-numbered FREE chair) | `START` | ALREADY_DONE, ALL_CHAIRS_BUSY, CHAIR_BUSY, CHAIR_INACTIVE, CHAIR_NOT_FOUND, INVALID_TRANSITION | T6, T7, BR-07 (serve-now: an expired call goes MISSED, else the most recently called is un-called with CALL_WITHDRAWN) |
| POST | `/owner/queue/entries/:id/done` | `entryCommandRequest` | `DONE` | ALREADY_DONE, STALE_VERSION | T8 |
| POST | `/owner/queue/entries/:id/return-to-line` | `entryCommandRequest` | `RETURN_TO_LINE` | INVALID_TRANSITION | T9 |
| POST | `/owner/queue/entries/:id/walked-out` | `entryCommandRequest` | `WALKED_OUT` | INVALID_TRANSITION | T10 |
| POST | `/owner/queue/entries/:id/not-here` | `entryCommandRequest` | `NOT_HERE` | ALREADY_DONE, INVALID_TRANSITION | T11 |
| POST | `/owner/queue/entries/:id/back-in-line` | `entryCommandRequest` | `BACK_IN_LINE` | REJOIN_USED, MISS_FINALISED, QUEUE_CLOSED | T12, BR-10 |
| POST | `/owner/queue/entries/:id/recall` | `entryCommandRequest` | `RECALL_NOW` (+`customerActiveElsewhere` fact) | CUSTOMER_HAS_ACTIVE_ENTRY, QUEUE_CLOSED | T13 |
| POST | `/owner/queue/entries/:id/remove` | `removeRequest` | `REMOVE` | ALREADY_DONE, INVALID_TRANSITION | T16 |
| POST | `/owner/queue/entries/:id/restore` | `entryCommandRequest` | `RESTORE` (+fact) | RESTORE_NOT_ALLOWED, CUSTOMER_HAS_ACTIVE_ENTRY, QUEUE_CLOSED | T22 |
| POST | `/owner/queue/entries/:id/confirm-arrival` | `entryCommandRequest` | `CONFIRM_ARRIVAL` | ALREADY_CONFIRMED | BR-18 |
| POST | `/owner/queue/entries/:id/nudge` | `entryCommandRequest` | `NUDGE` | NUDGE_TOO_SOON, NUDGE_WALK_IN | QUE-03 |
| POST | `/owner/queue/undo` | `undoRequest` | `UNDO` (+fact) | UNDO_NOT_AVAILABLE (`{reason: 'NOT_LATEST'}` when a newer undoable transition exists), UNDO_EXPIRED, UNDO_CHAIR_TAKEN `{token, chairNo}` (the person the action auto-called has Started) | QUE-05, T18–T21, BR-12 (latest only, D-39) |
| PUT | `/owner/queue/chairs` | `chairsRequest` | `SET_CHAIRS` (switches off FREE chairs only, highest number first; excess calls un-called most-recent-first with CALL_WITHDRAWN) | CHAIRS_OUT_OF_RANGE, CHAIRS_IN_USE | QUE-01, BR-04 |
| POST | `/owner/queue/break` | `breakRequest` | `START_BREAK` | BREAK_INVALID, QUEUE_CLOSED | QUE-06 |
| DELETE | `/owner/queue/break` | — | `END_BREAK` | NOT_ON_BREAK | QUE-06 |
| PUT | `/owner/queue/online-joins` | `onlineJoinsRequest` | `SET_ONLINE_JOINS` | QUEUE_CLOSED | QUE-06 |
| POST | `/owner/queue/close` | `closeRequest` (`NOW` needs PIN) | `CLOSE` | QUEUE_CLOSED, ALREADY_DONE, PIN_REQUIRED | QUE-07, BR-02 |
| POST | `/owner/queue/reopen` | `reopenRequest` | `REOPEN` (+salonStatus, closesAt) | REOPEN_NOT_ALLOWED, SALON_SUSPENDED | QUE-07 |
| GET | `/owner/queue/summary?date=` | — | (read) `daySummary` | QUEUE_DAY_NOT_FOUND | QUE-07 |

The Close confirmation (A13) lists `daySummary.appOnTheWay` tokens. Board names come from `ownerBoardView(snapshot, now, cfg, { displayNames, missCounts, privacyBoard, activeElsewhere })`. Phone numbers are never included (BR-22). `missCounts` is the count-only 30-day badge (`missCount`, L3).

### 8.1 Command transaction (BR-03), for every queue write

```ts
// inside prisma.$transaction (ReadCommitted is fine because of the row lock)
// 1. Lock: SELECT … FROM "QueueDay" WHERE id = $1 FOR UPDATE   (joins lock "User" first)
// 2. If CommandLog(queueDayId, idempotencyKey) exists → return its stored response.
// 3. snapshot = loadSnapshot(queueDay, chairs, entries)      // rows → engine JSON (§10)
// 4. cfg = resolveConfig(globalVals, globalLocks, salonAdminVals, salonOwnerVals, { now }).values
// 5. r = applyCommand(snapshot, command, { now, config: cfg, actor })
// 6. if (!r.ok) throw ApiError(r.code, r.details)             // HTTP via ERROR_HTTP_STATUS
// 7. if (!r.noop) persist r.snapshot (changed rows only; QueueDay.version = r.snapshot.version),
//    QueueDay.nextTimerAt = nextTimerAt(r.timers); insert QueueEvent rows (dayVersion = version);
//    insert Notification rows from r.notifications (resolve user language, channel PUSH/SILENT_PUSH,
//    sendAfter = notBefore ?? now, fallbackDueAt = now + 60 s when ackRequired);
//    on MISS_RECORDED insert Miss (+ evaluateAutoBlock → JoinRestriction AUTO);
//    on MISS_UNRECORDED void that Miss; on PII_PURGED write SealedRecord first, then null the columns;
//    on ENTRY_COMPLETED with serviceMin update learning samples.
// 8. insert CommandLog(response)
// 9. COMMIT, then publish sockets (§9) and kick the notification worker (pushes go out after commit, A8)
```

**Sweeper.** There is one leader, chosen with `pg_try_advisory_lock(<const>)`. Every `sweeper.interval_sec` (5 s) it selects `QueueDay WHERE status <> 'CLOSED' AND nextTimerAt <= now()`. For each day it runs `dueTimers(computeTimers(snapshot, cfg), now)` and applies each as `{ type: 'TIMER', timer, entryId }` with actor `SYSTEM`, using the same transaction (no idempotency key; timers are idempotent). Config changes trigger `{ type: 'SYNC' }` for the affected open days. The same sweeper runs the purge jobs (§10.2, `RETENTION_DAYS`) and the notification fallback (`fallbackDueAt`).

## 9. Realtime: Socket.IO

**Namespace `/rt`.** Connect with `auth: { token: <access JWT> }`. The token is optional for public rooms. Transports are websocket, then polling. In production, use the Redis adapter (`REDIS_URL`). Clients **re-sync over REST on reconnect** and poll every 15 s without the socket (NFR-01). Every payload carries `version`. If a client sees a gap or a lower version, it refetches.

| Room | Who can join | Server → client events |
|---|---|---|
| `salon:<salonId>:owner` | OWNER of that salon; SUPER_ADMIN read-only | `board` → `boardEvent` (full `ownerBoardView` after each committed change); `notice` → `noticeEvent` (owner pushes mirrored in-app: I'm here unconfirmed, missed customer back, stale) |
| `salon:<salonId>:public` | anyone | `public` → `publicEvent` (`publicQueueSummary`) |
| `entry:<entryId>` | the entry's CUSTOMER | `entry` → `entryEvent` (`customerEntryView`); `notice` → `noticeEvent` (corrections: CALL_WITHDRAWN, UNDO_CORRECTION, BACK_IN_LINE_RESTORED; these are also always pushed) |
| `user:<userId>` | that user | `session.revoked` `{ deviceId }` (force logout, ADM-05); `config` → `configEvent`; `salon.status` `{ salonId, status }` (owner: an admin verified / changed the salon, so the app updates with push off) |
| `admin` | SUPER_ADMIN | `admin.tiles` → `adminTilesEvent` (ADM-01, at most every 10 s) |

- **Client → server:** `subscribe` `{ room }` (`socketSubscribe`) with an ack of `{ ok: true }` or `{ ok: false, code }`, and `unsubscribe` `{ room }`.
- **Board events:** publish only when the command emitted events (D-26). Heartbeats alone don't broadcast.
- **Customer views:** recompute each entry view server-side with `customerEntryView(snapshot, entryId, now, cfg)`.
- **Versions:** `boardEvent.version`, `publicEvent.version` and `entryEvent.version` are the QueueDay version. `entry.version` inside the view is the entry's own version (send it back as `entryVersion`). Presence-only commits (heartbeats, ping acks) bump the day version without a broadcast (D-26), so **version gaps are normal**: apply any payload with a newer version (it is a full view, not a diff), ignore older ones, and refetch over REST on reconnect.
- **`admin.tiles`** = `adminDashboardResponse` + `zoneId` (null = all zones).

### 9.1 Push payloads (FCM HTTP v1)

Device tokens are the raw FCM registration tokens (`PUT /me/push-token`, no prefix). Title and body are rendered server-side from `notif.<TYPE>.title/body` in the user's stored language. Every visible push carries this **data** payload (all FCM data values are strings):

`{ type, notificationId, entryId?, salonId?, channelId, ...vars }`

Android channel: **`qcut_turn`** (high importance: YOUR_TURN, NEAR, CALL_WITHDRAWN, UNDO_CORRECTION, BACK_IN_LINE_RESTORED, BREAK_ENDED, NUDGE), **`qcut_default`** for everything else. `collapseKey` replaces an older push for the same entry (turn / rate).

| type | To | vars |
|---|---|---|
| JOINED | customer | token, arriveBy (HH:mm IST) |
| NEAR | customer | token |
| YOUR_TURN | customer | token, graceMin (needs an ack, BR-16). No chair number: a call never reserves a chair ("It's your turn — please come in") |
| CALL_WITHDRAWN | customer | token ("You're next — we'll call you when a chair is free"; serve-now, chair reduction or Undo un-called them; no miss) |
| UNDO_CORRECTION | customer | token |
| BACK_IN_LINE_RESTORED | customer | token |
| NUDGE | customer | token |
| MISSED | customer | token, rejoinUntil (HH:mm) |
| WELCOME_BACK | customer | token, position |
| REMOVED | customer | token, reason (REMOVAL_REASONS) |
| DAY_CLOSED | customer | token |
| BREAK_STARTED | customer | token, until (HH:mm) |
| BREAK_ENDED | customer | token |
| RATE_VISIT | customer | token (sent 20 min after Done; cancelled once rated) |
| MISS_WARNING | customer | count |
| COOL_OFF | customer | until (YYYY-MM-DD) |
| OWNER_IM_HERE_UNCONFIRMED | owner | token |
| OWNER_MISSED_CUSTOMER_BACK | owner | token |
| OWNER_STALE_QUEUE | owner | waiting |
| OWNER_OPEN_AFTER_HOURS | owner | — |
| SALON_VERIFIED, SALON_CHANGES_REQUESTED, SALON_SUSPENDED | owner | code (VERIFIED and SUSPENDED also go by SMS) |

**Presence ping** (silent, data-only, high priority, no notification block): `{ type: 'PRESENCE_PING', pingId }` per owner device. Ack with `POST /owner/presence/ping-ack { deviceId, pingId }`. Paid turn fallbacks (WhatsApp/SMS) are not pushes.

## 10. Admin (ADM-01..09) and field agent (ADM-04)

All admin routes are under `/admin`. Every write is audited (`AuditLog` with personal-data fields as `{field: HMAC-SHA256}` only, BR-22). Notes are required where a schema has `note`.

| Method | Path | Role | Request | Response | Errors | Req |
|---|---|---|---|---|---|---|
| GET | `/admin/me` | SUPER_ADMIN | — | `adminMe` | — | ADM-08 |
| GET | `/admin/dashboard?zoneId=` | SUPER_ADMIN | `adminDashboardQuery` | `adminDashboardResponse` (incl. `completedToday`) | — | ADM-01 |
| GET | `/admin/salons` | SUPER_ADMIN | `adminSalonListQuery` | `adminSalonListResponse` | — | ADM-03 |
| GET | `/admin/salons/:id` | SUPER_ADMIN | — | `adminSalonDetail` (incl. `isLikelyDuplicateSalon` candidates) | SALON_NOT_FOUND | ADM-03, BR-20 |
| GET | `/admin/salons/:id/queue` | SUPER_ADMIN | — | `ownerBoardView` (read-only; find entry ids for the admin Remove) | SALON_NOT_FOUND, QUEUE_DAY_NOT_FOUND | ADM-03 |
| POST | `/admin/salons/:id/actions` | SUPER_ADMIN | `salonAdminActionRequest` | `adminSalonDetail` | INVALID_TRANSITION | ADM-03, BR-20 (pushes SALON_VERIFIED / CHANGES_REQUESTED / SUSPENDED) |
| POST | `/admin/salons/:id/force-close` | SUPER_ADMIN | `forceCloseRequest` | `okResponse` | QUEUE_DAY_NOT_FOUND | ADM-03, A24 (`CLOSE {mode:'NOW'}` as ADMIN) |
| POST | `/admin/salons/:id/transfer` | SUPER_ADMIN | `transferSalonRequest` | `adminSalonDetail` | — | ADM-03 |
| DELETE | `/admin/queue/entries/:entryId` | SUPER_ADMIN | `adminNoteRequest` | `okResponse` | INVALID_TRANSITION | T16 (admin Remove) |
| GET | `/admin/customers?phone=` | SUPER_ADMIN (audited search) | `adminCustomerSearchQuery` | `adminCustomerView` | NOT_FOUND | ADM-05 (searches **all app users**, owners included; `role` tells them apart) |
| GET | `/admin/customers/:id` | SUPER_ADMIN | — | `adminCustomerView` | NOT_FOUND | ADM-05 |
| POST | `/admin/customers/:id/misses/:missId/void` | SUPER_ADMIN | `adminNoteRequest` | `adminCustomerView` | — | ADM-05, BR-19 |
| POST | `/admin/customers/:id/block` | SUPER_ADMIN | `adminBlockRequest` | `adminCustomerView` | — | ADM-05 (restriction ADMIN) |
| POST | `/admin/customers/:id/restrictions/:rid/lift` | SUPER_ADMIN | `adminNoteRequest` | `adminCustomerView` | — | ADM-05 |
| POST | `/admin/users/:id/force-logout` | SUPER_ADMIN | `adminNoteRequest` | `okResponse` | — | ADM-05 |
| POST | `/admin/users/:id/convert-role` | SUPER_ADMIN | `roleConversionRequest` | `adminCustomerView` | ROLE_CONVERSION_NOT_ALLOWED (`canConvertRole`) | ADM-05, L1 |
| GET | `/admin/feedback` | SUPER_ADMIN | `adminFeedbackQuery` | `adminFeedbackListResponse` | — | ADM-06 |
| POST | `/admin/feedback/:id/hide-comment` | SUPER_ADMIN | `adminNoteRequest` | `adminFeedbackItem` | — | ADM-06 |
| POST | `/admin/feedback/:id/exclude` | SUPER_ADMIN | `excludeRatingRequest` | `adminFeedbackItem` | — | ADM-06 |
| GET | `/admin/zones`, `/admin/areas`, `/admin/service-templates`, `/admin/feedback-tags` | SUPER_ADMIN | — | `{ items: …View[] }` | — | ADM-07 |
| POST | same paths | SUPER_ADMIN | `zoneUpsertRequest`, `areaUpsertRequest`, `serviceTemplateUpsertRequest`, `feedbackTagUpsertRequest` | the matching `…View` | VALIDATION_FAILED (`reason: DUPLICATE`) | ADM-07 |
| PATCH | `/admin/{zones,areas,service-templates,feedback-tags}/:id` | SUPER_ADMIN | the upsert schema, every field optional | the matching `…View` | NOT_FOUND, VALIDATION_FAILED | ADM-07 |
| GET / POST | `/admin/reels` | SUPER_ADMIN | — / `reelAddRequest` | `reelsResponse` / `reelView` (QCut picks, `salonId` null) | VALIDATION_FAILED (UNSUPPORTED_REEL_LINK, DUPLICATE) | Reels |
| PATCH / DELETE | `/admin/reels/:id` | SUPER_ADMIN | `reelUpdateRequest` (title, active, sortOrder) / — | `reelView` / `{ ok }` | NOT_FOUND | Reels |
| GET | `/admin/cities` | SUPER_ADMIN | — | `{ items: { id, name, nameBn, center, radiusKm, enabled }[] }` (for `zoneUpsert.cityId`) | — | ADM-07 |
| GET | `/admin/notification-templates` | SUPER_ADMIN | — | `{ items: notificationTemplateView[] }` (read-only) | — | ADM-07 |
| GET | `/admin/config/catalogue` | SUPER_ADMIN | — | `configCatalogueResponse` (`CONFIG_CATALOGUE`, exposed keys; `?all=1` for tunables) | — | ADM-02 |
| GET | `/admin/config/global` | SUPER_ADMIN | — | `configEffectiveResponse` | — | ADM-02 |
| PUT | `/admin/config/global/:key` | SUPER_ADMIN | `configWriteRequest` | `configEffectiveItem` | UNKNOWN_CONFIG_KEY, CONFIG_INVALID, OUT_OF_RANGE, SCOPE_NOT_ALLOWED (`validateAdminConfigWrite`) | ADM-02, BR-24 |
| DELETE | `/admin/config/global/:key` | SUPER_ADMIN | `configDeleteRequest` | `configEffectiveItem` | — | ADM-02 |
| GET | `/admin/config/salons/:salonId` | SUPER_ADMIN | — | `configEffectiveResponse` (value plus source for each key) | — | ADM-02 |
| PUT / DELETE | `/admin/config/salons/:salonId/:key` | SUPER_ADMIN | `configWriteRequest` / `configDeleteRequest` | `configEffectiveItem` | as above | ADM-02 |
| GET | `/admin/config/history` | SUPER_ADMIN | `configHistoryQuery` | `configHistoryResponse` | — | ADM-02 |
| POST | `/admin/config/history/:changeId/revert` | SUPER_ADMIN | `configDeleteRequest` | `configEffectiveItem` | — | ADM-02 |
| GET | `/admin/audit` | SUPER_ADMIN | `auditQuery` | `auditListResponse` | — | ADM-08 |
| GET | `/admin/admin-users` | SUPER_ADMIN | — | `{ items: staffView[] }` (`adminMe` + `active`, `setupPending`, `lastLoginAt`, `createdAt`) | — | ADM-08 |
| POST | `/admin/admin-users` | SUPER_ADMIN | `adminUserCreateRequest` | `staffView` + `{ setupToken, setupExpiresAt }` | VALIDATION_FAILED (≤ 2 compliance readers, SUPER_ADMIN only) | ADM-08 |
| POST | `/admin/admin-users/:id/setup-token` | SUPER_ADMIN | `adminNoteRequest` | `staffView` + `{ setupToken, setupExpiresAt }` (password cleared, sessions revoked) | NOT_FOUND | ADM-08 |
| POST | `/admin/admin-users/:id/deactivate` | SUPER_ADMIN | `adminNoteRequest` | `staffView` (`active: false`, sessions revoked) | FORBIDDEN (self), NOT_FOUND | ADM-08 |
| GET | `/admin/compliance/requests` | COMPLIANCE_READER | — | `{ items: complianceRequestView[] }` (newest first) | FORBIDDEN | ADM-09 |
| POST | `/admin/compliance/requests` | SUPER_ADMIN + COMPLIANCE_READER | `complianceRequestCreate` | `complianceRequestView` | — | ADM-09 |
| POST | `/admin/compliance/requests/:id/approve` | the **other** COMPLIANCE_READER | `adminNoteRequest` | `complianceRequestView` | FORBIDDEN (same person) | ADM-09 |
| GET | `/admin/compliance/records` | COMPLIANCE_READER | `sealedRecordQuery` | `{ items: sealedRecordView[] }` | COMPLIANCE_REQUEST_REQUIRED (refused **and alerted** without an APPROVED request) | ADM-09 |
| GET | `/agent/drafts` | AGENT (own only) | — | `draftListResponse` | — | ADM-04 |
| GET | `/agent/drafts/:id` | AGENT (own) | — | `draftSalonView` | NOT_FOUND, AGENT_SCOPE | ADM-04 |
| POST | `/agent/drafts` | AGENT | `draftSalonCreateRequest` | `draftSalonView` | SALON_TYPE_DISABLED | ADM-04 |
| PATCH | `/agent/drafts/:id` | AGENT (own) | `draftSalonUpdateRequest` | `draftSalonView` | AGENT_SCOPE | ADM-04 |
| POST | `/agent/drafts/:id/pin` | AGENT (own) | `salonPinRequest` | `draftSalonView` | PIN_FIX_REJECTED, AGENT_SCOPE | ADM-04 |
| POST | `/agent/drafts/:id/photos` | AGENT (own; multipart fields `file`, `isShopFront` = `true`/`false`) | — | `draftSalonView` | AGENT_SCOPE, VALIDATION_FAILED | ADM-04 |
| DELETE | `/agent/drafts/:id/photos/:photoId` | AGENT (own) | — | `draftSalonView` | NOT_FOUND, AGENT_SCOPE | ADM-04 |

**List shape.** Every admin list returns `{ items: [...] }` (paginated lists add `total`, `page`, `pageSize`). The public `/service-templates` and `/feedback-tags` keep plain arrays.

**Rates** (`appMissedRate7d`, `missedRate7d`, `removalRate7d`) are fractions from 0 to 1 over the last `stats.missed_rate_days` days.

**Config writes (ADM-02).**
- Upsert `ConfigValue(key, scope, scopeId, source='ADMIN')` with `locked` and `note`, and insert a `ConfigChange`.
- For `effective: 'next_day'` keys, set `effectiveFrom = nextBusinessDayStart(now, currentCutover)` and `prevValue` = the old value (D-18).
- Then emit `config` to affected users and `SYNC` to open days.
- Error codes: the shared validators' `UNKNOWN_KEY` → `UNKNOWN_CONFIG_KEY` (404) and `INVALID_VALUE` → `CONFIG_INVALID` (400); `OUT_OF_RANGE`, `SCOPE_NOT_ALLOWED`, `CONFIG_LOCKED`, `NOT_OWNER_EDITABLE`, `ABOVE_ADMIN_VALUE` keep their names. `details.key` names the key.
- Admin and agent passwords are hashed with argon2 (`@node-rs/argon2`). Agents can't search users, see config or customers, or verify (`AGENT_SCOPE` / FORBIDDEN).

## 11. Engine public API (from `@qcut/shared`)

```ts
openQueueDay(input: OpenQueueDayInput, ctx: EngineContext): CommandResult
applyCommand(snapshot: QueueDaySnapshot, command: QueueCommand, ctx: EngineContext): CommandResult
//   CommandResult = CommandOk { ok: true, snapshot, events, timers, notifications, undo?, noop } | QueueError { ok: false, code, details? }
//   EngineContext = { now: Millis, config: ConfigValues, actor: Actor }
//   Actor = CUSTOMER{userId} | OWNER{userId, deviceId?} | ADMIN{adminId} | SYSTEM
checkInvariants(snapshot): InvariantViolation[]              // I1–I8 + structural
checkTransitionInvariants(prev, next): InvariantViolation[]  // tokens immutable, table-only moves, Near sticky
computeTimers(snapshot, config): TimerSpec[]; nextTimerAt(timers); dueTimers(timers, now)
ownerBoardView(snapshot, now, config, opts) / customerEntryView(snapshot, entryId, now, config)
publicQueueSummary(day | null, salonId, salonStatus, now, config) / salonCardStatus(day | null, salonStatus, now, config)
checkJoinGuards(snapshot, joinCommand, now, config)          // used by JOIN; also for the salon-detail "join" hint
COMMAND_ACTORS                                               // allowed actor kinds per command type
```

`QueueCommand.type` is one of JOIN, WALK_IN, CALL_NEXT, START, DONE, RETURN_TO_LINE, WALKED_OUT, NOT_HERE, BACK_IN_LINE, RECALL_NOW, LEAVE, GIVE_UP, REMOVE, RESTORE, UNDO, IM_HERE, CONFIRM_ARRIVAL, NUDGE, SET_CHAIRS, START_BREAK, END_BREAK, SET_ONLINE_JOINS, CLOSE, REOPEN, OWNER_PRESENCE, TIMER and SYNC. Anything not in the transition table returns a typed `QueueErrorCode`, never an exception.

## 12. DB mapping (engine snapshot ↔ Prisma rows)

| Engine | Rows |
|---|---|
| `QueueDaySnapshot` | `QueueDay` (same field names). `updatedAt` ↔ `engineUpdatedAt`, `salonLocation` ↔ `salonLat` / `salonLng`, `undos` ↔ `undos` (Json), `lastCommitCalls` ↔ `String[]`. All `Millis` ↔ `DateTime`. |
| `chairs[]` | `Chair` (`number`, `active`, `state` FREE / BUSY, `entryId` = occupant while BUSY), unique `(queueDayId, number)`. Migration `20261125190000_chairs_free_busy` mapped RESERVED rows to FREE, cleared `chairNo` on non-serving entries, dropped open days' undo records and removed the enum value (D-40). `QueueEntry.chairNo` is set only while SERVING. |
| `entries[]` | `QueueEntry` (same names). `params` ↔ Json. Extra row-only columns: `salonId`, `joinLat` / `joinLng` / `joinAccuracyM` (rounded, 7-day purge), `learnEligible`, `anonymisedAt` |
| `events[]` | `QueueEvent` (`payload` = `event.data`, IDs only) |
| `notifications[]` | `Notification` outbox |
| idempotency | `CommandLog` unique `(queueDayId, idempotencyKey)` |

The **partial unique index** `QueueEntry_one_active_per_customer` (`customerUserId WHERE activeLock AND customerUserId IS NOT NULL`) and the **SealedRecord append-only triggers** are raw SQL at the end of `apps/api/prisma/migrations/20261125065800_init/migration.sql`. Prisma can't express them, and `prisma migrate diff` won't show them, so never drop them in a later migration.

## 13. Error-code catalogue

The source is `ERROR_HTTP_STATUS` and `ERROR_CODES` in `packages/shared/src/errors.ts`, with texts in `i18n.ts` (`error.<CODE>`, en/bn/hi).

| HTTP | Codes |
|---|---|
| 400 | VALIDATION_FAILED, INVALID_PHONE, OTP_INVALID, OTP_EXPIRED, HOURS_INVALID, CONFIG_INVALID, SCOPE_NOT_ALLOWED, OUT_OF_RANGE, ABOVE_ADMIN_VALUE, CHAIRS_OUT_OF_RANGE, BREAK_INVALID, PARTY_TOO_LARGE, NOTE_TOO_LONG, NAME_TOO_LONG |
| 401 | UNAUTHENTICATED, TOKEN_EXPIRED, SIGNUP_TOKEN_INVALID |
| 403 | FORBIDDEN, FORBIDDEN_ACTOR, NOT_OWN_ENTRY, FEATURE_OFF, ACCOUNT_BLOCKED, PIN_REQUIRED, PIN_INVALID, FEEDBACK_NOT_ALLOWED, FEEDBACK_EDIT_EXPIRED, CONFIG_LOCKED, NOT_OWNER_EDITABLE, COMPLIANCE_REQUEST_REQUIRED, AGENT_SCOPE, SALON_SUSPENDED, JOIN_RESTRICTED |
| 404 | NOT_FOUND, SALON_NOT_FOUND, QUEUE_DAY_NOT_FOUND, ENTRY_NOT_FOUND, CHAIR_NOT_FOUND, UNKNOWN_CONFIG_KEY |
| 409 | IDEMPOTENCY_CONFLICT, ROLE_BOUND, ROLE_ALREADY_SET, DEVICE_LIMIT, PIN_NOT_SET, SALON_EXISTS, QUEUE_ALREADY_OPEN, DELETE_BLOCKED_QUEUE_OPEN, DELETE_BLOCKED_SERVING, ROLE_CONVERSION_NOT_ALLOWED, INVALID_TRANSITION, STALE_VERSION, ALREADY_DONE, QUEUE_NOT_OPEN, QUEUE_CLOSING, QUEUE_CLOSED, ON_BREAK, OWNER_OFFLINE_FROZEN, AUTO_CALL_ON, NO_FREE_CHAIR, NO_CALLABLE_ENTRY, ALL_CHAIRS_BUSY, CHAIR_INACTIVE, CHAIR_BUSY, CHAIRS_IN_USE, NOT_ON_BREAK, REJOIN_USED, MISS_FINALISED, RESTORE_NOT_ALLOWED, UNDO_NOT_AVAILABLE, UNDO_EXPIRED, UNDO_CHAIR_TAKEN, NUDGE_WALK_IN, ALREADY_CONFIRMED, DUPLICATE_ENTRY_ID, CUSTOMER_HAS_ACTIVE_ENTRY, REOPEN_NOT_ALLOWED, ALREADY_IN_QUEUE |
| 422 | PIN_FIX_REJECTED, SALON_NOT_VERIFIED, SALON_TYPE_DISABLED, ZONE_NOT_ENABLED, ONLINE_JOINS_OFF, OWNER_NOT_RESPONDING, QUEUE_FULL, PAST_LAST_JOIN, CLOSES_BEFORE_TURN, NOTIFICATIONS_REQUIRED, SERVICE_NOT_QUEUEABLE, OUT_OF_RADIUS, NO_FIX_CAP |
| 429 | RATE_LIMITED, OTP_TOO_MANY_ATTEMPTS, OTP_TOO_SOON, OTP_LIMIT, NUDGE_TOO_SOON, JOIN_LIMIT_24H, JOIN_COOLDOWN |
| 500 / 503 | INTERNAL, INVARIANT_VIOLATION (a bug: log it and alert) / OTP_CAP_REACHED |

Notable `details` (non-personal):
- `UNDO_CHAIR_TAKEN {token, chairNo}`
- `OUT_OF_RADIUS {radiusKm}`
- `QUEUE_FULL {limit}`
- `JOIN_COOLDOWN {retryAt}`
- `NUDGE_TOO_SOON {retryAt}`
- `CHAIRS_IN_USE {busy}`
- `STALE_VERSION {version, state}`
- `INVALID_TRANSITION {from, command}`

## 14. Environment variables (placeholders only; real values come from CI secrets or env)

**API (`apps/api/.env.example`, already written).**
- Core: `PORT=4100`, `API_PREFIX=/api/v1`, `DATABASE_URL`, `CORS_ORIGINS`, `PUBLIC_BASE_URL`, `TZ=Asia/Kolkata`.
- Auth: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_SIGNUP_SECRET`, `ACCESS_TOKEN_TTL_SECONDS=900`, `REFRESH_TOKEN_IDLE_DAYS=360`, `ADMIN_SESSION_IDLE_MINUTES=30`, `OTP_DEV_ECHO` (false in prod), `PII_HASH_KEY`, `OWNER_PIN_TOKEN_TTL_SECONDS`.
- Messaging: `SMS_PROVIDER`, `WHATSAPP_PROVIDER`, `MSG91_*`, `WHATSAPP_*`, `SMS_RETRIEVER_APP_HASH`.
- Push and storage: `PUSH_PROVIDER`, `FCM_SERVICE_ACCOUNT_JSON`, `STORAGE_DRIVER`, `STORAGE_DIR`, `S3_*`.
- Sealed log: `SEALED_LOG_KEY`, `SEALED_LOG_KEY_ID`.
- Sweeper and realtime: `SWEEPER_ENABLED`, `SWEEPER_INTERVAL_MS`, `REDIS_URL` (prod).

**Admin web (`apps/web/.env.example`, to be created by the web builder).**
- `NEXT_PUBLIC_API_BASE_URL=http://localhost:4100/api/v1`
- `NEXT_PUBLIC_SOCKET_URL=http://localhost:4100`
- `NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY=` (the HTTP-referrer-restricted key, Maps JavaScript API only)
- `PORT=3100`

**Mobile (as built; no react-native-config).**
- `apps/mobile/src/env.ts` (Okidoc-style): `API_URL_OVERRIDE` (null in development: debug builds use the computer serving the JS bundle — emulator `10.0.2.2`, USB phone via `adb reverse`, or the PC's LAN IP; set it for release builds), `SUPPORT` contacts (email, WhatsApp; owner-supplied, never personal numbers) and `CONSENT_VERSION`. The socket uses the same host on port 4100.
- Android Maps key: `QCUT_MAPS_API_KEY`, read in this order from `android/local.properties` (git-ignored), a Gradle property (`~/.gradle/gradle.properties` or `-PQCUT_MAPS_API_KEY=…`), or the environment (`QCUT_MAPS_API_KEY` / `GOOGLE_MAPS_ANDROID_KEY`, CI secrets); injected into `AndroidManifest` via a manifest placeholder; restricted to package `com.qcut.app` + SHA-1.
- iOS Maps key: `ios/QCut/Config/Maps.local.xcconfig` (git-ignored; copy `Maps.local.xcconfig.example`); restricted to bundle `com.qcut.app`.
- Metro: port 8098 (`reactNativeDevServerPort` in `android/gradle.properties`, `RCT_METRO_PORT` for iOS).
- FCM config files (`google-services.json`, `GoogleService-Info.plist`) come from CI secrets and are never committed.

**Root `.env` (local only, git-ignored).** It holds `DATABASE_URL` so that `npx prisma … --schema apps/api/prisma/schema.prisma` works from the repo root. See the `.env.example` next to it.

Google Maps keys are **env only** (MAP-02, §11.3). There are 3 keys, each restricted, with quotas and budget alerts. They are never committed or written into docs.

## 15. API implementation notes (apps/api)

These clarify behaviour the tables above leave open. They are implemented and covered by `apps/api/scripts/smoke.mjs`.

- **Client config:** `queue.day_cutover` (the effective value) is client-visible, so owners can show the business-day boundary.
- **Query booleans** (`openNow`, `reported`) accept `true`/`false`/`1`/`0` (`queryBooleanSchema`); `"false"` is false.
- **Discovery:** `view=map` additionally requires `discovery.map.enabled` (FEATURE_OFF). `maxKm` defaults to 10. `outOfArea` is always false (open across India). `cursor` is an opaque offset string.
- **`GET /me/entry`** returns the active entry, or else the most recent entry updated in the last 6 hours (so the app can show Done / Removed / Day closed outcomes).
- **Idempotency-Key** is required on `/owner/queue/*` writes and on joins; optional on `/entries/:id/im-here|leave|give-up`.
- **Owner salon `PATCH`, hours, services, photo delete, config writes, feedback reads/reports and Close now** need the PIN token (`X-Owner-Pin-Token` header or body `pinToken`). Changing an existing PIN (`POST /owner/pin`) also needs it.
- **Submit** (`POST /owner/salon/submit`) fails with VALIDATION_FAILED `details.issue` = `SHOP_FRONT_PHOTO_REQUIRED` or `PIN_REQUIRED`.
- **HOURS_INVALID** `details` = `{ code, day, problems }` where `problems` is `CODE@weekday;…` from `validateHours`.
- **Owner presence:** heartbeat and ping-ack always record presence; other owner requests (and failed queue commands, D-26) record it at most once per 30 s per salon.
- **Turn fallback** rows are `Notification` rows with `type: TURN_FALLBACK`, channel WHATSAPP or SMS, `fallbackOfId` → the unacknowledged YOUR_TURN push.
- **Sealed log kinds:** `QUEUE_PII` (walk-in names and notes at close), `ACCOUNT_DELETED`, `JOIN_LOCATION` (7-day purge), `OTP_SEND_LOG`, `SALON_PROFILE` (30 days after archive).

**Salon photo (one per salon).** An owner's salon has a single shop-front photo. Uploading when it already exists replaces it; that removes a photo, so it needs the owner PIN token like DELETE. The new photo is always the shop front. Salons have no required area or PIN code (`areaId` / `pinCode` are nullable legacy fields).

**Insights.** `GET /owner/analytics` returns totals (joined, served by source, people, missed, removed, left, unique / repeat app customers, days open), the app miss rate, average wait (join → serving start) and service time (serving start → done, auto-completed excluded; values over 6 h ignored), one row per business date, joins per IST hour, served per weekday, the top 5 services and the rating. No personal data, so no PIN.

**Reels while you wait.** Customers on My Queue (Waiting, or Near and not yet called) see a strip of short videos: the salon's own reels first (up to 10, added by the owner with the PIN), then up to 20 QCut picks (web admin, Reference data → QCut reels, audited). Only individual public videos are accepted, parsed by `parseReelUrl` in `@qcut/shared`: YouTube (`/shorts/`, `/watch?v=`, `youtu.be/`, `/embed/`, `/live/`), Instagram (`/reel/`, `/reels/`, `/p/`, `/tv/`) and Facebook (`/reel/`, `/watch?v=`, `/<page>/videos/`, `fb.watch/`). The link is stored in canonical form. Each video plays in the provider's own embed (`reelEmbedUrl`); provider feeds are never shown, because there is no sanctioned way to embed them. Nothing loads until the customer taps a reel, and the player closes when the customer is called. Global and per-salon switch: `engagement.reels.enabled`.

**Salon response buffer.** How long the owner app may stay silent (no heartbeat) before each step, admin-set globally or per salon (`PUT /admin/config/{global | salons/:salonId}/:key`): `presence.ping_after_min` (default 3: silent push ping to the owner), `presence.freeze_after_min` (default 5: customers see "Salon not responding"; calls and grace timers pause), `presence.join_block_after_min` (default 10: online joins blocked, OWNER_NOT_RESPONDING). The steps must stay ping ≤ not responding ≤ joins blocked for the values in force at the written scope; a write or reset that breaks the order returns 400 CONFIG_ORDER_INVALID (details: `key`, `ping`, `notResponding`, `joinsBlocked`). The web editor saves several step changes in an order that never breaks the rule (lowered steps first, from ping; raised steps after, from joins blocked).

**Info-only salons.** `GET | POST /admin/info-salons`, `POST /admin/info-salons/import`, `DELETE /admin/info-salons/:id` (SUPER_ADMIN, all listings) and the same under `/agent/info-salons` (AGENT, own listings only). Body `infoSalonInput` (name, type, address, lat, lng inside India, optional phone); import takes `{ rows }` (up to 500, parsed from a CSV in the browser) and returns `infoSalonImportResult` with a reason for every skipped row (validation, or `already listed as …` when a salon with a very similar name exists within 150 m). Listings are stored VERIFIED with `infoOnly: true`, no owner and no queue: discovery cards carry `infoOnly`, `GET /salons/:id` returns `join.reason = SALON_NOT_ONBOARDED`, and `POST /salons/:id/queue/join` returns 422 SALON_NOT_ONBOARDED. DELETE archives the listing (audited). An admin onboards one by transferring it to the owner's phone (`POST /admin/salons/:id/transfer`), which clears `infoOnly`.
