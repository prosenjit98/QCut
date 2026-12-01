import { describe, expect, it } from 'vitest';
import { CONFIG_CATALOGUE, CONFIG_DEFAULTS, EXPOSED_CONFIG_KEYS, FEATURE_FLAG_KEYS, OWNER_EDITABLE_KEYS } from './catalogue';
import { clientConfig, PRESENCE_STEP_KEYS, presenceStepsInOrder, resolveConfig, validateAdminConfigWrite, validateOwnerConfigWrite } from './resolve';

describe('§4.9 catalogue', () => {
  it('has exactly the 25 admin-exposed keys with PRD defaults', () => {
    // 21 from the PRD, engagement.reels.enabled, and the 3 salon response buffer steps (presence.*).
    expect(EXPOSED_CONFIG_KEYS).toHaveLength(25);
    expect(EXPOSED_CONFIG_KEYS).toEqual(expect.arrayContaining(['presence.ping_after_min', 'presence.freeze_after_min', 'presence.join_block_after_min']));
    expect(CONFIG_DEFAULTS['queue.join_radius_km']).toBe(6);
    expect(CONFIG_DEFAULTS['queue.missed_grace_min']).toBe(5);
    expect(CONFIG_DEFAULTS['queue.day_cutover']).toBe('04:00');
    expect(CONFIG_DEFAULTS['abuse.auto_block.enabled']).toBe(false);
    expect(CONFIG_DEFAULTS['ratings.show_in_discovery']).toBe(true);
    expect(CONFIG_DEFAULTS['notify.turn_fallback']).toEqual(['WHATSAPP', 'SMS']);
  });
  it('exactly 3 owner-editable keys; max_per_chair is lower-only', () => {
    expect(OWNER_EDITABLE_KEYS.sort()).toEqual(['queue.auto_call', 'queue.max_per_chair', 'queue.missed_grace_min']);
    expect(CONFIG_CATALOGUE.find((d) => d.key === 'queue.max_per_chair')!.ownerDirection).toBe('lower');
  });
  it('next-day keys and feature flags are marked', () => {
    const nextDay = CONFIG_CATALOGUE.filter((d) => d.effective === 'next_day').map((d) => d.key);
    expect(nextDay.sort()).toEqual(['queue.day_cutover', 'salon_types.enabled']);
    expect(FEATURE_FLAG_KEYS).toContain('discovery.map.enabled');
    expect(FEATURE_FLAG_KEYS).toContain('feedback.enabled');
    expect(FEATURE_FLAG_KEYS).toContain('engagement.reels.enabled');
  });
  it('salon response buffer: per-salon allowed, defaults in order, out-of-order rejected', () => {
    for (const k of PRESENCE_STEP_KEYS) expect(validateAdminConfigWrite(k, 'SALON', 7).ok, k).toBe(true);
    expect(presenceStepsInOrder(CONFIG_DEFAULTS)).toBe(true);
    expect(presenceStepsInOrder({ ...CONFIG_DEFAULTS, 'presence.freeze_after_min': 3 })).toBe(true);
    expect(presenceStepsInOrder({ ...CONFIG_DEFAULTS, 'presence.freeze_after_min': 2 })).toBe(false);
    expect(presenceStepsInOrder({ ...CONFIG_DEFAULTS, 'presence.join_block_after_min': 4 })).toBe(false);
  });
  it('every default is inside its own bounds', () => {
    for (const d of CONFIG_CATALOGUE) expect(validateAdminConfigWrite(d.key, 'GLOBAL', d.default).ok, d.key).toBe(true);
  });
});

describe('BR-24 resolution test vectors', () => {
  it('(a) Global auto_call=false locked, owner true → false (owner value masked, kept)', () => {
    const r = resolveConfig({ 'queue.auto_call': false }, { 'queue.auto_call': true }, {}, { 'queue.auto_call': true });
    expect(r.values['queue.auto_call']).toBe(false);
    expect(r.meta['queue.auto_call']).toMatchObject({ source: 'GLOBAL_LOCKED', locked: true, ownerMasked: true, ownerValue: true });
  });
  it('(b) Global max_per_chair 10, owner 8, then Global 6 → 6 and the owner is notified', () => {
    let r = resolveConfig({ 'queue.max_per_chair': 10 }, {}, {}, { 'queue.max_per_chair': 8 });
    expect(r.values['queue.max_per_chair']).toBe(8);
    expect(r.meta['queue.max_per_chair'].ownerClamped).toBe(false);
    r = resolveConfig({ 'queue.max_per_chair': 6 }, {}, {}, { 'queue.max_per_chair': 8 });
    expect(r.values['queue.max_per_chair']).toBe(6);
    expect(r.meta['queue.max_per_chair']).toMatchObject({ source: 'SALON_OWNER', ownerClamped: true });
  });
  it('(c) Salon admin grace=8 locked, owner tries 3 → rejected with "Set by QCut"', () => {
    const salonAdmin = { 'queue.missed_grace_min': { value: 8, locked: true } };
    expect(validateOwnerConfigWrite('queue.missed_grace_min', 3, {}, {}, salonAdmin)).toEqual({ ok: false, code: 'CONFIG_LOCKED' });
    const r = resolveConfig({}, {}, salonAdmin, { 'queue.missed_grace_min': 3 });
    expect(r.values['queue.missed_grace_min']).toBe(8);
    expect(r.meta['queue.missed_grace_min'].source).toBe('SALON_ADMIN_LOCKED');
  });
});

describe('BR-24 order and semantics', () => {
  it('owner beats salon admin (unlocked) which beats global which beats default', () => {
    expect(resolveConfig().values['queue.missed_grace_min']).toBe(5);
    expect(resolveConfig({ 'queue.missed_grace_min': 7 }).values['queue.missed_grace_min']).toBe(7);
    expect(resolveConfig({ 'queue.missed_grace_min': 7 }, {}, { 'queue.missed_grace_min': 9 }).values['queue.missed_grace_min']).toBe(9);
    const r = resolveConfig({ 'queue.missed_grace_min': 7 }, {}, { 'queue.missed_grace_min': 9 }, { 'queue.missed_grace_min': 4 });
    expect(r.values['queue.missed_grace_min']).toBe(4);
    expect(r.meta['queue.missed_grace_min'].source).toBe('SALON_OWNER');
  });
  it('global lock beats a salon admin lock', () => {
    const r = resolveConfig({ 'queue.near_minutes': 20 }, { 'queue.near_minutes': true }, { 'queue.near_minutes': { value: 40, locked: true } });
    expect(r.values['queue.near_minutes']).toBe(20);
  });
  it('a lock with no global value locks the code default', () => {
    const r = resolveConfig({}, { 'queue.auto_call': true }, {}, { 'queue.auto_call': false });
    expect(r.values['queue.auto_call']).toBe(true);
    expect(r.meta['queue.auto_call'].source).toBe('GLOBAL_LOCKED');
  });
  it('owner values are clamped to bounds; owner rows are ignored for non-owner keys', () => {
    const r = resolveConfig({}, {}, {}, { 'queue.missed_grace_min': 99, 'queue.join_radius_km': 1 } as never);
    expect(r.values['queue.missed_grace_min']).toBe(30);
    expect(r.meta['queue.missed_grace_min'].ownerClamped).toBe(true);
    expect(r.values['queue.join_radius_km']).toBe(6);
  });
  it('salon values are ignored for global-only keys', () => {
    expect(resolveConfig({}, {}, { 'abuse.miss_limit': 9 }).values['abuse.miss_limit']).toBe(3);
  });
  it('next-day rows resolve to the previous value until effectiveFrom', () => {
    const row = { value: ['MALE'], prevValue: ['MALE', 'FEMALE', 'UNISEX'], effectiveFrom: 1000 };
    expect(resolveConfig({ 'salon_types.enabled': row }, {}, {}, {}, { now: 999 }).values['salon_types.enabled']).toEqual(['MALE', 'FEMALE', 'UNISEX']);
    expect(resolveConfig({ 'salon_types.enabled': row }, {}, {}, {}, { now: 1000 }).values['salon_types.enabled']).toEqual(['MALE']);
  });
  it('owner write validation: not editable, out of range, above admin value', () => {
    expect(validateOwnerConfigWrite('queue.join_radius_km', 3).ok).toBe(false);
    expect(validateOwnerConfigWrite('queue.missed_grace_min', 1)).toEqual({ ok: false, code: 'OUT_OF_RANGE' });
    expect(validateOwnerConfigWrite('queue.max_per_chair', 12, { 'queue.max_per_chair': 10 })).toEqual({ ok: false, code: 'ABOVE_ADMIN_VALUE' });
    expect(validateOwnerConfigWrite('queue.max_per_chair', 8, { 'queue.max_per_chair': 10 })).toEqual({ ok: true, value: 8 });
    expect(validateAdminConfigWrite('abuse.miss_limit', 'SALON', 4)).toEqual({ ok: false, code: 'SCOPE_NOT_ALLOWED' });
    expect(validateAdminConfigWrite('queue.day_cutover', 'GLOBAL', '06:00')).toEqual({ ok: false, code: 'OUT_OF_RANGE' });
  });
  it('client config exposes only clientVisible keys', () => {
    const c = clientConfig(resolveConfig().values);
    expect(c['queue.auto_call']).toBe(true);
    expect('abuse.miss_limit' in c).toBe(false);
  });
});
