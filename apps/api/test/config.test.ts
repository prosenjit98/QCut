/** Config writes (ADM-02, SAL-05, BR-24 vectors a–c, D-18, D-19). */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { businessDateFor, nextBusinessDayStart } from '@qcut/shared';
import { ApiError } from '../src/common/http';
import { fixture, Fixture, reset, services } from './helpers';

const s = services();
let f: Fixture;
const ADMIN = 'admin-1';
const codeOf = async (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e instanceof ApiError ? e.code : String(e)));

beforeEach(async () => {
  await reset(s.prisma);
  f = await fixture(s, 0);
});
afterAll(() => s.prisma.$disconnect());

describe('admin write validation', () => {
  it('maps the shared validation codes to the API codes', async () => {
    expect(await codeOf(s.configWrite.adminWrite('GLOBAL', null, 'no.such.key', 1, false, 'note', ADMIN))).toBe('UNKNOWN_CONFIG_KEY');
    expect(await codeOf(s.configWrite.adminWrite('GLOBAL', null, 'queue.missed_grace_min', 'abc', false, 'note', ADMIN))).toBe('CONFIG_INVALID');
    expect(await codeOf(s.configWrite.adminWrite('GLOBAL', null, 'queue.missed_grace_min', 99, false, 'note', ADMIN))).toBe('OUT_OF_RANGE');
    expect(await codeOf(s.configWrite.adminWrite('SALON', f.salon.id, 'abuse.miss_limit', 3, false, 'note', ADMIN))).toBe('SCOPE_NOT_ALLOWED');
    expect(await codeOf(s.configWrite.adminWrite('SALON', 'missing-salon', 'queue.missed_grace_min', 5, false, 'note', ADMIN))).toBe('SALON_NOT_FOUND');
    expect(await s.prisma.configValue.count()).toBe(0);
  });

  it('records a ConfigChange and an audit row per write', async () => {
    await s.configWrite.adminWrite('GLOBAL', null, 'queue.missed_grace_min', 7, false, 'Pilot grace', ADMIN);
    expect(await s.prisma.configChange.count({ where: { key: 'queue.missed_grace_min' } })).toBe(1);
    expect(await s.prisma.auditLog.count({ where: { action: 'CONFIG_WRITE' } })).toBe(1);
    expect((await s.cfg.forSalon(f.salon.id))['queue.missed_grace_min']).toBe(7);
  });
});

describe('owner writes and locks (BR-24)', () => {
  it('(a) a global lock masks the owner value and refuses owner writes', async () => {
    await s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.auto_call', true);
    await s.configWrite.adminWrite('GLOBAL', null, 'queue.auto_call', false, true, 'Manual calls', ADMIN);
    const eff = await s.configWrite.effectiveItem('SALON', f.salon.id, 'queue.auto_call');
    expect(eff).toMatchObject({ value: false, source: 'GLOBAL_LOCKED', locked: true, ownerMasked: true });
    expect(await codeOf(s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.auto_call', true))).toBe('CONFIG_LOCKED');
  });

  it('(b) lower-only key: owner 8, global lowered to 6 → 6 and clamped', async () => {
    await s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.max_per_chair', 8);
    expect(await codeOf(s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.max_per_chair', 12))).toBe('ABOVE_ADMIN_VALUE');
    await s.configWrite.adminWrite('GLOBAL', null, 'queue.max_per_chair', 6, false, 'Shorter lines', ADMIN);
    const items = (await s.configWrite.ownerItems(f.salon.id)).items;
    expect(items.find((x) => x.key === 'queue.max_per_chair')).toMatchObject({ value: 6, clamped: true });
  });

  it('(c) a salon-admin lock refuses the owner ("Set by QCut")', async () => {
    await s.configWrite.adminWrite('SALON', f.salon.id, 'queue.missed_grace_min', 8, true, 'Slow starts', ADMIN);
    expect(await codeOf(s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.missed_grace_min', 3))).toBe('CONFIG_LOCKED');
    expect(await codeOf(s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.join_radius_km', 3))).toBe('NOT_OWNER_EDITABLE');
    expect(await codeOf(s.configWrite.ownerWrite(f.salon.id, f.owner.id, 'queue.auto_call', 'maybe'))).toBe('CONFIG_INVALID');
  });

  it('revert restores the previous value', async () => {
    await s.configWrite.adminWrite('GLOBAL', null, 'eta.show', false, false, 'Hide ETA', ADMIN);
    const change = await s.prisma.configChange.findFirstOrThrow({ where: { key: 'eta.show' } });
    const r = await s.configWrite.revert(change.id, 'Undo', ADMIN);
    expect(r).toMatchObject({ value: true, source: 'DEFAULT' });
  });
});

describe('next-day keys (D-18)', () => {
  it('a cutover change is pending until the next business day', async () => {
    const now = Date.now();
    await s.configWrite.adminWrite('GLOBAL', null, 'queue.day_cutover', '03:00', false, 'Late salons', ADMIN);
    const row = await s.prisma.configValue.findFirstOrThrow({ where: { key: 'queue.day_cutover' } });
    expect(row.effectiveFrom!.getTime()).toBe(nextBusinessDayStart(now, '04:00'));
    const item = await s.configWrite.effectiveItem('GLOBAL', null, 'queue.day_cutover');
    expect(item.value).toBe('04:00');
    expect(item.pending).toMatchObject({ value: '03:00' });
    // In force from the next business day.
    const later = await s.cfg.forSalon(null, s.prisma, row.effectiveFrom!.getTime() + 1000);
    expect(later['queue.day_cutover']).toBe('03:00');
    expect(businessDateFor(row.effectiveFrom!.getTime(), '04:00')).not.toBe(businessDateFor(now, '04:00'));
  });
});
