/** geo, ETA, misses, ratings, auth helpers, errors and i18n. */
import { describe, expect, it } from 'vitest';
import { checkOtpSend, maskPhone, otpChannelOrder, resolveTurnFallback, allowedSignupRole, canConvertRole, otpSmsText } from './auth';
import { defaultConfig } from './config/resolve';
import { ERROR_CODES } from './errors';
import { etaForNewJoin, learnedMinutes, resolveDurationMin } from './eta';
import { classifyArrival, classifyJoinLocation, haversineM, isLikelyDuplicateSalon, pinFixAcceptable, travelMinutes } from './geo';
import { BUNDLES, I18N_KEYS, errorText, formatDateShortLocal, formatTimeLocal, inLineText, localDigits, notificationText, pluralCategory, translate, weekdayShortLocal } from './i18n';
import { evaluateAutoBlock, missCount, missWarning } from './misses';
import { canRate, publicRating, ratingStats, sanitizeComment } from './ratings';
import { joinRequestSchema, normalizeIndianPhone, signupRequestSchema, ownerBoardViewSchema, customerEntryViewSchema, publicQueueSummarySchema } from './schemas';
import { fixAt, Harness, SALON } from './test/kit';
import { customerEntryView, ownerBoardView, publicQueueSummary } from './engine/views';

const cfg = defaultConfig();
const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

describe('geo (BR-18)', () => {
  it('haversine is accurate to metres', () => {
    expect(Math.round(haversineM(SALON, { lat: SALON.lat + 0.01, lng: SALON.lng }))).toBe(1112);
  });
  it('refuses only when distance − accuracy > radius', () => {
    expect(classifyJoinLocation(fixAt(6500, NOW, 600), SALON, NOW, cfg).refused).toBe(false);
    expect(classifyJoinLocation(fixAt(6500, NOW, 100), SALON, NOW, cfg).refused).toBe(true);
  });
  it('VERIFIED needs accuracy ≤ 500 m, no mock, inside the radius; else APPROXIMATE', () => {
    expect(classifyJoinLocation(fixAt(2000, NOW, 50), SALON, NOW, cfg)).toMatchObject({ trust: 'VERIFIED' });
    expect(classifyJoinLocation(fixAt(2000, NOW, 900), SALON, NOW, cfg)).toMatchObject({ trust: 'APPROXIMATE', trustReason: 'POOR_ACCURACY' });
    expect(classifyJoinLocation(fixAt(2000, NOW, 20, true), SALON, NOW, cfg)).toMatchObject({ trust: 'APPROXIMATE', trustReason: 'MOCK_LOCATION' });
    expect(classifyJoinLocation(null, SALON, NOW, cfg)).toMatchObject({ trust: 'APPROXIMATE', noFix: true });
    expect(classifyJoinLocation(fixAt(100, NOW - 3 * 60_000), SALON, NOW, cfg)).toMatchObject({ trustReason: 'STALE_FIX', noFix: true });
  });
  it("I'm here: within 300 m + accuracy (accuracy capped at 300 m), no mock", () => {
    expect(classifyArrival(fixAt(550, NOW, 260), SALON, NOW, cfg).arrival).toBe('VERIFIED');
    expect(classifyArrival(fixAt(650, NOW, 900), SALON, NOW, cfg).arrival).toBe('UNCONFIRMED');
    expect(classifyArrival(fixAt(10, NOW, 5, true), SALON, NOW, cfg)).toMatchObject({ arrival: 'UNCONFIRMED', reason: 'MOCK_LOCATION' });
    expect(classifyArrival(fixAt(2000, NOW, 30), SALON, NOW, cfg).reason).toBe('TOO_FAR');
  });
  it('travel buffer 4 min/km capped at 60; pin ≤ 50 m; duplicate rule', () => {
    expect(travelMinutes(3000, cfg)).toBe(12);
    expect(travelMinutes(30_000, cfg)).toBe(60);
    expect(pinFixAcceptable(fixAt(0, NOW, 40), NOW, cfg)).toBe(true);
    expect(pinFixAcceptable(fixAt(0, NOW, 80), NOW, cfg)).toBe(false);
    const a = { ...SALON, name: 'New Style Hair Salon' };
    expect(isLikelyDuplicateSalon(a, { ...fixAt(20, NOW), name: 'New Style Saloon' }, cfg)).toBe(true);
    expect(isLikelyDuplicateSalon(a, { ...fixAt(20, NOW), name: 'Glamour Parlour' }, cfg)).toBe(false);
    expect(isLikelyDuplicateSalon(a, { ...fixAt(60, NOW), name: 'New Style Saloon' }, cfg)).toBe(false);
  });
});

describe('ETA (BR-15)', () => {
  it('work ÷ chairs, range [0.8, 1.3 + 3] rounded to 5; unconfirmed APPROXIMATE only widens the top', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    h.walkIn({ durationMin: 20 });
    h.walkIn({ durationMin: 20 });
    let e = etaForNewJoin(h.s, h.now, h.cfg);
    expect(e).toMatchObject({ etaMin: 40, lowMin: 30, highMin: 55 });
    h.join('u1', null, { durationMin: 20 });
    e = etaForNewJoin(h.s, h.now, h.cfg);
    expect(e.etaMin).toBe(40);
    expect(e.highMin).toBe(75);
  });
  it('remaining break is added; offline widens the range', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    h.walkIn({ durationMin: 20 });
    h.ok({ type: 'START_BREAK', until: h.now + 30 * 60_000 });
    expect(etaForNewJoin(h.s, h.now, h.cfg).etaMin).toBe(50);
  });
  it('durations: chosen services, else learned, else type default', () => {
    expect(resolveDurationMin({ chosenServiceMinutes: [20, 15], salonType: 'MALE' })).toBe(35);
    expect(resolveDurationMin({ learnedMin: 18, salonType: 'MALE' })).toBe(18);
    expect(resolveDurationMin({ salonType: 'FEMALE' })).toBe(25);
    expect(learnedMinutes([1, 200, 20, 22, 18, 25, 19, 21, 23], cfg)).toBeNull(); // 7 valid < 8
    expect(learnedMinutes([20, 22, 18, 25, 19, 21, 23, 24], cfg)).toBe(22);
  });
});

describe('misses (BR-19) and ratings (FBK, BR-21)', () => {
  it('30-day count excludes voided; warning at 2; auto-block only when the flag is on', () => {
    const misses = [{ at: NOW - DAY, voided: false }, { at: NOW - 2 * DAY, voided: true }, { at: NOW - 31 * DAY, voided: false }, { at: NOW - 5 * DAY, voided: false }];
    expect(missCount(misses, NOW, cfg)).toBe(2);
    expect(missWarning(2, cfg)).toBe(true);
    expect(evaluateAutoBlock(3, NOW, null, cfg).block).toBe(false);
    const on = defaultConfig({ 'abuse.auto_block.enabled': true });
    expect(evaluateAutoBlock(3, NOW, null, on)).toEqual({ block: true, until: NOW + 7 * DAY });
    expect(evaluateAutoBlock(2, NOW, null, on).block).toBe(false);
  });
  it('public rating only from 5 ratings and when the flag is on; excluded ratings ignored', () => {
    const rows = [5, 4, 4, 5].map((rating) => ({ rating, excluded: false }));
    expect(publicRating(ratingStats(rows), cfg)).toBeNull();
    rows.push({ rating: 1, excluded: true });
    expect(publicRating(ratingStats(rows), cfg)).toBeNull();
    rows.push({ rating: 3, excluded: false });
    expect(publicRating(ratingStats(rows), cfg)).toEqual({ avg: 4.2, count: 5 });
    expect(publicRating(ratingStats(rows), defaultConfig({ 'ratings.show_in_discovery': false }))).toBeNull();
  });
  it('only the holder of a completed, non-auto-completed app entry within 72 h, once', () => {
    const e = { source: 'APP' as const, state: 'COMPLETED' as const, customerUserId: 'u1', autoCompleted: false, completedAt: NOW };
    expect(canRate(e, 'u1', NOW + 71 * 3_600_000, false, cfg)).toBe(true);
    expect(canRate(e, 'u1', NOW + 73 * 3_600_000, false, cfg)).toBe(false);
    expect(canRate({ ...e, autoCompleted: true }, 'u1', NOW, false, cfg)).toBe(false);
    expect(canRate(e, 'u2', NOW, false, cfg)).toBe(false);
    expect(canRate(e, 'u1', NOW, true, cfg)).toBe(false);
    expect(sanitizeComment('Great cut! call 98300 12345 or see www.example.com', cfg)).toBe('Great cut! call or see');
  });
});

describe('auth helpers (AUTH-02, L1, L2, BR-16)', () => {
  it('OTP: 4 sends per 15 min, ≥ 30 s apart; WhatsApp first unless SMS last worked', () => {
    expect(checkOtpSend([], NOW, cfg)).toMatchObject({ allowed: true, sendsLeft: 3 });
    expect(checkOtpSend([NOW - 10_000], NOW, cfg).reason).toBe('OTP_TOO_SOON');
    expect(checkOtpSend([NOW - 600_000, NOW - 400_000, NOW - 200_000, NOW - 60_000], NOW, cfg).reason).toBe('OTP_LIMIT');
    expect(otpChannelOrder(null)).toEqual(['WHATSAPP', 'SMS']);
    expect(otpChannelOrder('SMS')).toEqual(['SMS', 'WHATSAPP']);
    expect(otpSmsText('123456', 'AbCdEfGhIjK')).toMatch(/^123456 is your QCut code/);
  });
  it('turn fallback uses the customer choice only if allowed', () => {
    expect(resolveTurnFallback(['WHATSAPP', 'SMS'], 'SMS')).toBe('SMS');
    expect(resolveTurnFallback(['WHATSAPP'], 'SMS')).toBeNull();
    expect(resolveTurnFallback([], 'WHATSAPP')).toBeNull();
    expect(resolveTurnFallback(['WHATSAPP', 'SMS'], 'NONE')).toBeNull();
  });
  it('role binding and conversion', () => {
    expect(allowedSignupRole('OWNER', { role: 'CUSTOMER', until: NOW + DAY }, NOW)).toBe(false);
    expect(allowedSignupRole('OWNER', { role: 'CUSTOMER', until: NOW - 1 }, NOW)).toBe(true);
    expect(canConvertRole({ hasActiveEntry: false, hasSalon: false, reason: 'wrong tap', ticket: 'T-1' })).toBe(true);
    expect(canConvertRole({ hasActiveEntry: true, hasSalon: false, reason: 'wrong tap', ticket: 'T-1' })).toBe(false);
    expect(maskPhone('+919830012345')).toBe('+91 •••• ••45');
  });
});

describe('schemas', () => {
  it('normalises Indian phones', () => {
    expect(normalizeIndianPhone('098300 12345')).toBe('+919830012345');
    expect(normalizeIndianPhone('+91-98300-12345')).toBe('+919830012345');
    expect(normalizeIndianPhone('12345')).toBeNull();
  });
  it('signup requires 18+ and a display name for customers', () => {
    const base = { signupToken: 't', role: 'CUSTOMER', language: 'bn', consentVersion: 'v1' };
    expect(signupRequestSchema.safeParse(base).success).toBe(false);
    expect(signupRequestSchema.safeParse({ ...base, ageConfirmed: true, displayName: 'Ama' }).success).toBe(true);
    expect(signupRequestSchema.safeParse({ ...base, role: 'OWNER' }).success).toBe(true);
  });
  it('join note ≤ 80 chars', () => {
    expect(joinRequestSchema.safeParse({ fix: null, notificationsOk: true, note: 'x'.repeat(81) }).success).toBe(false);
  });
  it('engine views satisfy their response schemas', () => {
    const h = new Harness({ chairs: 2 });
    const a = h.join('u1', 300);
    h.walkIn({ name: 'Raju' });
    h.ok({ type: 'START', entryId: a });
    expect(() => ownerBoardViewSchema.parse(ownerBoardView(h.s, h.now, h.cfg, { privacyBoard: true, displayNames: { u1: 'Ama' } }))).not.toThrow();
    expect(() => customerEntryViewSchema.parse(customerEntryView(h.s, a, h.now, h.cfg))).not.toThrow();
    expect(() => publicQueueSummarySchema.parse(publicQueueSummary(h.s, 'salon-1', 'VERIFIED', h.now, h.cfg))).not.toThrow();
    expect(ownerBoardView(h.s, h.now, h.cfg, { privacyBoard: true }).waiting[0]?.label ?? 'R.').toBe('R.');
    // Chairs are FREE / BUSY only; the BUSY chair shows who is in it; calls are listed with their grace.
    const v = ownerBoardView(h.s, h.now, h.cfg, { displayNames: { u1: 'Ama' } });
    expect(v.chairs.map((c) => [c.number, c.state, c.label])).toEqual([
      [1, 'BUSY', 'Ama'],
      [2, 'FREE', null],
    ]);
    expect(v.called.map((r) => r.label)).toEqual(['Raju']);
    expect(v.called[0].graceDeadline).not.toBeNull();
    expect(v.called[0].chairNo).toBeNull();
    expect(v.openChairs).toBe(0);
  });
});

describe('i18n (§1.6)', () => {
  it('bn and hi have every key, and are real translations (not English copies)', () => {
    const allowedSame = new Set(['app.name']);
    for (const lang of ['bn', 'hi'] as const) {
      for (const k of I18N_KEYS) {
        expect(BUNDLES[lang][k], `${lang}:${k}`).toBeTruthy();
        if (!allowedSame.has(k)) expect(BUNDLES[lang][k], `${lang}:${k}`).not.toBe(BUNDLES.en[k]);
      }
    }
  });
  it('placeholders match across languages', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of I18N_KEYS) {
      expect(ph(BUNDLES.bn[k]), `bn:${k}`).toBe(ph(BUNDLES.en[k]));
      expect(ph(BUNDLES.hi[k]), `hi:${k}`).toBe(ph(BUNDLES.en[k]));
    }
  });
  it('every error code and engine notification type has text', () => {
    for (const c of ERROR_CODES) expect(I18N_KEYS, c).toContain(`error.${c}`);
    const types = ['JOINED', 'NEAR', 'YOUR_TURN', 'CALL_WITHDRAWN', 'BACK_IN_LINE_RESTORED', 'UNDO_CORRECTION', 'NUDGE', 'MISSED', 'WELCOME_BACK', 'REMOVED', 'DAY_CLOSED', 'BREAK_STARTED', 'BREAK_ENDED', 'RATE_VISIT', 'OWNER_IM_HERE_UNCONFIRMED', 'OWNER_MISSED_CUSTOMER_BACK', 'OWNER_STALE_QUEUE', 'OWNER_OPEN_AFTER_HOURS'];
    for (const t of types) for (const lang of ['en', 'bn', 'hi']) expect(notificationText(lang, t, { token: 12 }), `${lang}:${t}`).not.toBeNull();
  });
  it('the turn alert names no chair, in all three languages (PRD v0.5: no chair is reserved)', () => {
    for (const lang of ['en', 'bn', 'hi'] as const) {
      const n = notificationText(lang, 'YOUR_TURN', { token: 14, graceMin: 5 })!;
      expect(`${n.title} ${n.body}`).not.toMatch(/chair|চেয়ার|कुर्सी/i);
      expect(translate(lang, 'state.CALLED')).not.toMatch(/\{chair\}|chair|চেয়ার|कुर्सी/i);
    }
    expect(notificationText('en', 'YOUR_TURN', { token: 14, graceMin: 5 })).toEqual({ title: "It's your turn — please come in", body: '#14: you have 5 min to reach the salon.' });
    expect(notificationText('en', 'CALL_WITHDRAWN')?.title).toBe("You're next — we'll call you when a chair is free");
    expect(notificationText('en', 'CHAIR_CHANGED')).toBeNull();
    expect(I18N_KEYS.some((k) => k === ('chair.RESERVED' as never))).toBe(false);
  });
  it('fills placeholders and falls back to English', () => {
    expect(translate('bn', 'notif.YOUR_TURN.title')).toBe('আপনার পালা — ভিতরে আসুন');
    expect(translate('bn', 'chair.label', { chair: 2 })).toBe('চেয়ার 2');
    expect(errorText('hi', 'UNDO_CHAIR_TAKEN', { token: 12 })).toBe('पूर्ववत नहीं हो सकता: कुर्सी पर #12 हैं।');
    expect(translate('xx', 'state.MISSED')).toBe('Missed');
  });
  it('plural forms: "1 person in line", never "1 people" (QA bug f)', () => {
    expect(inLineText('en', 0, 0)).toBe('No one in line');
    expect(inLineText('bn', 0, 0)).toBe('লাইনে কেউ নেই');
    expect(inLineText('hi', 0, 0)).toBe('लाइन में कोई नहीं');
    expect(inLineText('en', 1, 1)).toBe('1 person in line');
    expect(inLineText('en', 3, 3)).toBe('3 people in line');
    expect(inLineText('en', 2, 5)).toBe('2 in line (5 people)');
    expect(inLineText('hi', 1, 1)).toBe('लाइन में 1 व्यक्ति');
    expect(inLineText('hi', 4, 4)).toBe('लाइन में 4 लोग');
    expect(inLineText('bn', 1, 1)).toBe('লাইনে 1 জন'); // counts keep Western digits (like tokens); times and dates use Bengali digits
    expect(inLineText('bn', 2, 3)).toBe('লাইনে 2টি (3 জন)');
    expect(pluralCategory('en', 1)).toBe('one');
    expect(pluralCategory('en', 0)).toBe('other');
    expect(pluralCategory('hi', 0)).toBe('one');
    expect(pluralCategory('bn', 2)).toBe('other');
  });
  it('localised times and dates: Bengali digits for bn, Latin digits for hi (QA bug g)', () => {
    expect(formatTimeLocal('en', '01:00')).toBe('1 AM');
    expect(formatTimeLocal('en', '13:30')).toBe('1:30 PM');
    expect(formatTimeLocal('bn', '01:00')).toBe('রাত ১টা');
    expect(formatTimeLocal('bn', '13:30')).toBe('দুপুর ১:৩০');
    expect(formatTimeLocal('bn', '10:05')).toBe('সকাল ১০:০৫');
    expect(formatTimeLocal('hi', '01:00')).toBe('रात 1 बजे');
    expect(formatTimeLocal('hi', '18:45')).toBe('शाम 6:45 बजे');
    expect(formatDateShortLocal('en', '2026-11-25')).toBe('Wed, 25 Nov');
    expect(formatDateShortLocal('bn', '2026-11-25')).toBe('বুধ, ২৫ নভে');
    expect(formatDateShortLocal('hi', '2026-11-25')).toBe('बुध, 25 नव॰');
    expect(weekdayShortLocal('hi', 0)).toBe('रवि');
    expect(localDigits('bn', '10:30')).toBe('১০:৩০');
    expect(localDigits('hi', '10:30')).toBe('10:30');
  });
});
