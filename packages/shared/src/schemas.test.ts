import { describe, expect, it } from 'vitest';
import { adminDashboardResponseSchema, adminFeedbackQuerySchema, adminTilesEventSchema, closeRequestSchema, discoveryQuerySchema, queryBooleanSchema } from './schemas';

describe('query-string booleans (z.coerce.boolean() turned "false" into true)', () => {
  it('parses "true"/"false"/"1"/"0" and real booleans', () => {
    expect(queryBooleanSchema.parse('true')).toBe(true);
    expect(queryBooleanSchema.parse('false')).toBe(false);
    expect(queryBooleanSchema.parse('1')).toBe(true);
    expect(queryBooleanSchema.parse('0')).toBe(false);
    expect(queryBooleanSchema.parse(false)).toBe(false);
    expect(queryBooleanSchema.safeParse('maybe').success).toBe(false);
  });
  it('discoveryQuery.openNow=false is false', () => {
    expect(discoveryQuerySchema.parse({ areaId: 'a1', openNow: 'false' }).openNow).toBe(false);
    expect(discoveryQuerySchema.parse({ areaId: 'a1', openNow: 'true' }).openNow).toBe(true);
    expect(discoveryQuerySchema.parse({ areaId: 'a1' }).openNow).toBeUndefined();
  });
  it('adminFeedbackQuery.reported=false is false', () => {
    expect(adminFeedbackQuerySchema.parse({ reported: 'false' }).reported).toBe(false);
    expect(adminFeedbackQuerySchema.parse({ reported: 'true' }).reported).toBe(true);
  });
});

describe('admin dashboard', () => {
  const tiles = { salonsOpen: 1, peopleWaiting: 2, entriesToday: { app: 1, walkIn: 1 }, appMissedRate7d: 0.25, verificationBacklog: 0, completedToday: 3 };
  it('rates are fractions 0..1 and completedToday is required', () => {
    expect(adminDashboardResponseSchema.safeParse(tiles).success).toBe(true);
    expect(adminDashboardResponseSchema.safeParse({ ...tiles, appMissedRate7d: 25 }).success).toBe(false);
    const { completedToday: _c, ...without } = tiles;
    expect(adminDashboardResponseSchema.safeParse(without).success).toBe(false);
  });
  it('admin.tiles carries the zone filter', () => {
    expect(adminTilesEventSchema.parse({ ...tiles, zoneId: null }).zoneId).toBeNull();
  });
});

describe('closeRequest', () => {
  it('Close now parses without a body pinToken (the PIN travels in the X-Owner-Pin-Token header)', () => {
    expect(closeRequestSchema.parse({ mode: 'NOW' })).toEqual({ mode: 'NOW' });
    expect(closeRequestSchema.parse({ mode: 'NOW', pinToken: 't' }).pinToken).toBe('t');
  });
});
