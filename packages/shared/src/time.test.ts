import { describe, expect, it } from 'vitest';
import {
  businessDateFor,
  businessDayEnd,
  businessDayStart,
  formatHm12,
  HoursRange,
  hoursForBusinessDate,
  istDate,
  istHm,
  istInstant,
  isOpenNow,
  nextBusinessDayStart,
  scheduledCloseAt,
  validateHours,
  weekdayOf,
} from './time';

describe('IST', () => {
  it('converts with a fixed +05:30 offset (no DST)', () => {
    expect(new Date(istInstant('2027-01-15', '00:00')).toISOString()).toBe('2027-01-14T18:30:00.000Z');
    expect(new Date(istInstant('2027-07-15', '00:00')).toISOString()).toBe('2027-07-14T18:30:00.000Z');
    expect(istDate(Date.parse('2027-03-07T19:00:00Z'))).toBe('2027-03-08');
    expect(istHm(Date.parse('2027-03-07T19:05:00Z'))).toBe('00:35');
    expect(weekdayOf('2027-03-07')).toBe(0); // Sunday
  });
});

describe('BR-01 business day and cutover', () => {
  it('runs from the cutover to the next cutover', () => {
    expect(businessDateFor(istInstant('2027-03-08', '03:59'), '04:00')).toBe('2027-03-07');
    expect(businessDateFor(istInstant('2027-03-08', '04:00'), '04:00')).toBe('2027-03-08');
    expect(businessDateFor(istInstant('2027-03-08', '02:30'), '02:00')).toBe('2027-03-08');
    expect(businessDayStart('2027-03-07', '04:00')).toBe(istInstant('2027-03-07', '04:00'));
    expect(businessDayEnd('2027-03-07', '04:00')).toBe(istInstant('2027-03-08', '04:00'));
  });
  it('a cutover change takes effect from the next business day', () => {
    const now = istInstant('2027-03-08', '03:00'); // still business day 7 Mar under 04:00
    expect(nextBusinessDayStart(now, '04:00')).toBe(istInstant('2027-03-08', '04:00'));
    // Day 8 Mar then starts at 04:00 (old) and ends at 02:00 on 9 Mar (new): 22 h long.
    expect(businessDayEnd('2027-03-08', '02:00') - istInstant('2027-03-08', '04:00')).toBe(22 * 3_600_000);
  });
});

describe('SAL-02 hours, including past midnight', () => {
  const hours: HoursRange[] = [
    { day: 0, open: '09:00', close: '13:00' },
    { day: 0, open: '17:00', close: '01:00' }, // Sunday evening till 1 AM Monday
    { day: 1, open: '10:00', close: '20:00' },
    // Thursday: weekly off (no ranges)
    { day: 5, open: '10:00', close: '14:00' }, // Friday half-day
  ];
  it('validates against the cutover', () => {
    expect(validateHours(hours, '04:00')).toEqual([]);
    expect(validateHours([{ day: 2, open: '18:00', close: '05:00' }], '04:00')[0].code).toBe('ENDS_AFTER_CUTOVER');
    expect(validateHours([{ day: 2, open: '03:00', close: '09:00' }], '04:00')[0].code).toBe('OPENS_BEFORE_CUTOVER');
    expect(validateHours([{ day: 2, open: '10:00', close: '14:00' }, { day: 2, open: '13:00', close: '15:00' }]).map((p) => p.code)).toContain('OVERLAP');
    expect(validateHours([1, 2, 3].map(() => ({ day: 3 as const, open: '10:00', close: '11:00' }))).map((p) => p.code)).toContain('TOO_MANY_RANGES');
    expect(validateHours([{ day: 2, open: '10:00', close: '24:00' }])).toEqual([]);
  });
  it('a range past midnight belongs to the business day it started on', () => {
    const iv = hoursForBusinessDate(hours, '2027-03-07'); // Sunday
    expect(iv).toHaveLength(2);
    expect(iv[1].end).toBe(istInstant('2027-03-08', '01:00'));
    expect(scheduledCloseAt(hours, '2027-03-07')).toBe(istInstant('2027-03-08', '01:00'));
  });
  it('open now at 00:30 Monday is Sunday’s late range', () => {
    const r = isOpenNow(hours, istInstant('2027-03-08', '00:30'), '04:00');
    expect(r).toMatchObject({ open: true, businessDate: '2027-03-07', closesAt: istInstant('2027-03-08', '01:00') });
    expect(formatHm12('01:00')).toBe('1 AM');
  });
  it('closed between ranges, on the weekly off, and when "Closed today"', () => {
    expect(isOpenNow(hours, istInstant('2027-03-07', '14:00')).open).toBe(false);
    expect(isOpenNow(hours, istInstant('2027-03-07', '14:00')).opensAt).toBe(istInstant('2027-03-07', '17:00'));
    expect(isOpenNow(hours, istInstant('2027-03-11', '12:00')).open).toBe(false); // Thursday off
    expect(isOpenNow(hours, istInstant('2027-03-08', '12:00'), '04:00', { closedTodayDate: '2027-03-08' }).open).toBe(false);
    expect(isOpenNow(hours, istInstant('2027-03-08', '02:00')).open).toBe(false); // after 1 AM, before cutover
  });
});
