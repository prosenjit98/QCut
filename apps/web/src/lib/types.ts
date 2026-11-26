/**
 * Response/request types inferred from the @qcut/shared zod schemas (the API contract). Inferred via the
 * schema's `_output` so the web app needs no direct zod dependency.
 */
import type {
  adminAuthResultSchema,
  adminCustomerViewSchema,
  adminDashboardResponseSchema,
  adminFeedbackItemSchema,
  adminFeedbackListResponseSchema,
  adminMeSchema,
  adminSalonDetailSchema,
  adminSalonListItemSchema,
  adminSalonListResponseSchema,
  areaUpsertRequestSchema,
  areaViewSchema,
  areasResponseSchema,
  auditItemSchema,
  auditListResponseSchema,
  authTokensSchema,
  clientConfigResponseSchema,
  complianceRequestViewSchema,
  configChangeViewSchema,
  configEffectiveItemSchema,
  configEffectiveResponseSchema,
  configHistoryResponseSchema,
  draftListResponseSchema,
  draftSalonViewSchema,
  feedbackTagViewSchema,
  notificationTemplateViewSchema,
  otpSendResponseSchema,
  ownerBoardViewSchema,
  publicQueueSummarySchema,
  salonDetailSchema,
  sealedRecordViewSchema,
  serviceTemplateViewSchema,
  zoneViewSchema,
} from '@qcut/shared';

type Infer<T> = T extends { _output: infer O } ? O : never;

export type AuthTokens = Infer<typeof authTokensSchema>;
export type AdminMe = Infer<typeof adminMeSchema>;
export type AdminAuthResult = Infer<typeof adminAuthResultSchema>;
export type AdminDashboard = Infer<typeof adminDashboardResponseSchema>;
export type AdminSalonListItem = Infer<typeof adminSalonListItemSchema>;
export type AdminSalonList = Infer<typeof adminSalonListResponseSchema>;
export type AdminSalonDetail = Infer<typeof adminSalonDetailSchema>;
export type AdminCustomerView = Infer<typeof adminCustomerViewSchema>;
export type AdminFeedbackItem = Infer<typeof adminFeedbackItemSchema>;
export type AdminFeedbackList = Infer<typeof adminFeedbackListResponseSchema>;
export type ZoneView = Infer<typeof zoneViewSchema>;
export type AreaView = Infer<typeof areaViewSchema>;
export type AreaUpsert = Infer<typeof areaUpsertRequestSchema>;
export type AreasResponse = Infer<typeof areasResponseSchema>;
export type ServiceTemplateView = Infer<typeof serviceTemplateViewSchema>;
export type FeedbackTagView = Infer<typeof feedbackTagViewSchema>;
export type NotificationTemplateView = Infer<typeof notificationTemplateViewSchema>;
export type ConfigEffectiveItem = Infer<typeof configEffectiveItemSchema>;
export type ConfigEffectiveResponse = Infer<typeof configEffectiveResponseSchema>;
export type ConfigChangeView = Infer<typeof configChangeViewSchema>;
export type ConfigHistoryResponse = Infer<typeof configHistoryResponseSchema>;
export type AuditItem = Infer<typeof auditItemSchema>;
export type AuditList = Infer<typeof auditListResponseSchema>;
export type ComplianceRequestView = Infer<typeof complianceRequestViewSchema>;
export type SealedRecordView = Infer<typeof sealedRecordViewSchema>;
export type DraftSalonView = Infer<typeof draftSalonViewSchema>;
export type DraftList = Infer<typeof draftListResponseSchema>;
export type PublicQueueSummary = Infer<typeof publicQueueSummarySchema>;
export type SalonDetail = Infer<typeof salonDetailSchema>;
export type ClientConfigResponse = Infer<typeof clientConfigResponseSchema>;
export type OtpSendResponse = Infer<typeof otpSendResponseSchema>;
export type OwnerBoardView = Infer<typeof ownerBoardViewSchema>;

/* ---- Shapes defined in API.md §1/§10 that have no @qcut/shared schema (typed from the contract). ---- */

/** `staffView` = `adminMe` + `active`, `setupPending`, `lastLoginAt`, `createdAt` (GET/POST /admin/admin-users). */
export interface StaffView extends AdminMe {
  active: boolean;
  setupPending: boolean;
  lastLoginAt: number | null;
  createdAt: number;
}
/** POST /admin/admin-users and /admin/admin-users/:id/setup-token: `staffView` + the one-time token (72 h). */
export interface SetupTokenResult extends StaffView {
  setupToken: string;
  setupExpiresAt: number;
}
/** POST /admin/auth/login. `devTotp` only with OTP_DEV_ECHO=true (dev). */
export interface AdminLoginResult {
  challengeToken: string;
  devTotp?: string;
}
/** POST /admin/auth/setup/start. */
export interface AdminSetupStart {
  email: string;
  totpSecret: string;
  otpauthUrl: string;
  devTotp?: string;
}
/** GET /admin/cities items. */
export interface CityView {
  id: string;
  name: string;
  nameBn: string | null;
  center: { lat: number; lng: number };
  radiusKm: number;
  enabled: boolean;
}
/** Every admin list returns `{ items }` (API.md §10 "List shape"). */
export interface Items<T> {
  items: T[];
}

/** Paginated list shape used by every admin list endpoint (`paginated(...)` in schemas.ts). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
