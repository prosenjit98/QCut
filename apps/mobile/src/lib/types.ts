/**
 * Response types for schemas that @qcut/shared exports without a ready-made type alias. Type-only (zod comes with
 * @qcut/shared); the app never re-validates server responses at runtime (keeps the JS light on 2 GB phones).
 */
import type { z } from 'zod';
import type {
  areasResponseSchema,
  daySummarySchema,
  feedbackTagViewSchema,
  feedbackViewSchema,
  historyResponseSchema,
  missSummarySchema,
  myEntryResponseSchema,
  noticeEventSchema,
  ownerConfigResponseSchema,
  ownerFeedbackResponseSchema,
  serviceTemplateViewSchema,
  draftListResponseSchema,
} from '@qcut/shared';

export type AreasResponse = z.infer<typeof areasResponseSchema>;
export type MyEntryResponse = z.infer<typeof myEntryResponseSchema>;
export type HistoryResponse = z.infer<typeof historyResponseSchema>;
export type HistoryItem = HistoryResponse['items'][number];
export type MissSummary = z.infer<typeof missSummarySchema>;
export type FeedbackTag = z.infer<typeof feedbackTagViewSchema>;
export type FeedbackView = z.infer<typeof feedbackViewSchema>;
export type OwnerFeedbackResponse = z.infer<typeof ownerFeedbackResponseSchema>;
export type OwnerConfigResponse = z.infer<typeof ownerConfigResponseSchema>;
export type OwnerConfigItem = OwnerConfigResponse['items'][number];
export type ServiceTemplate = z.infer<typeof serviceTemplateViewSchema>;
export type DaySummary = z.infer<typeof daySummarySchema>;
export type NoticeEvent = z.infer<typeof noticeEventSchema>;
export type DraftList = z.infer<typeof draftListResponseSchema>;
