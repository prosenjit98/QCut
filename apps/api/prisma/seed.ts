/**
 * QCut demo data for local development (Kolkata pilot). Resets every app table, then creates:
 *   - Kolkata, the three pilot zones (+ one disabled zone) and their areas with real-ish coordinates
 *   - service templates and feedback tags per salon type
 *   - admin web accounts (super-admin ×2 with the compliance capability, one field agent)
 *   - owners with MALE / FEMALE / UNISEX salons (verified, one unverified, one suspended, one agent draft)
 *   - customers, an OPEN queue day at "Classic Cuts" with entries in several states, and yesterday's
 *     closed day with ratings
 * All phone numbers are fake 9000000xxx numbers; names are generic. Development only.
 *
 *   npm run db:seed
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { hash as argonHash } from '@node-rs/argon2';
import {
  Actor,
  addDays,
  businessDateFor,
  businessDayEnd,
  computeTimers,
  defaultConfig,
  HoursRange,
  istInstant,
  nextTimerAt,
  openQueueDay,
  applyCommand,
  QueueCommand,
  QueueDaySnapshot,
  QueueEvent,
  ratingStats,
  scheduledCloseAt,
  SalonType,
} from '@qcut/shared';
import { randomUUID } from 'node:crypto';
import { aesEncrypt, newTotpSecret, piiHash } from '../src/common/crypto';
import { dayToRow, entryToRow } from '../src/modules/queue/snapshot';
import { AREAS, KOLKATA, TAGS, TEMPLATES, ZONES } from '../src/reference-data';

const prisma = new PrismaClient();
const MIN = 60_000;
const cfg = defaultConfig();

const allDays = (open: string, close: string, off: number[] = []): HoursRange[] =>
  ([0, 1, 2, 3, 4, 5, 6] as const).filter((d) => !off.includes(d)).map((day) => ({ day, open, close }));

interface SalonSeed {
  key: string;
  owner: string | null;
  name: string;
  type: SalonType;
  area: string;
  address: string;
  status: 'VERIFIED' | 'SUBMITTED' | 'SUSPENDED' | 'DRAFT';
  chairs: number;
  /** Offset of the pin from the area centroid, metres north/east. */
  offset: [number, number];
  hours: HoursRange[];
  womenKidsOnly?: boolean;
  agentDraftFor?: string;
}

const SALONS: SalonSeed[] = [
  { key: 'classic', owner: '9000000101', name: 'Classic Cuts', type: 'MALE', area: 'gariahat', address: '12 Gariahat Road (near the market gate), Kolkata', status: 'VERIFIED', chairs: 3, offset: [120, 80], hours: allDays('08:00', '22:30') },
  { key: 'glow', owner: '9000000102', name: 'Glow Beauty Parlour', type: 'FEMALE', area: 'jadavpur', address: '3B Station Road, Jadavpur, Kolkata', status: 'VERIFIED', chairs: 2, offset: [-150, 60], hours: allDays('10:00', '20:00', [2]), womenKidsOnly: true },
  { key: 'urban', owner: '9000000103', name: 'Urban Unisex Salon', type: 'UNISEX', area: 'saltlake5', address: 'Block EP, Sector V, Salt Lake, Kolkata', status: 'VERIFIED', chairs: 4, offset: [90, -110], hours: allDays('09:30', '21:00') },
  { key: 'lounge', owner: '9000000104', name: 'New Town Style Lounge', type: 'UNISEX', area: 'newtown', address: 'Street 151, Action Area I, New Town, Kolkata', status: 'VERIFIED', chairs: 3, offset: [200, 150], hours: allDays('11:00', '01:00') },
  { key: 'corner', owner: '9000000105', name: 'Hatibagan Gents Corner', type: 'MALE', area: 'hatibagan', address: '45 Bidhan Sarani, Hatibagan, Kolkata', status: 'VERIFIED', chairs: 2, offset: [-80, -60], hours: allDays('07:30', '21:30') },
  { key: 'trim', owner: '9000000106', name: 'Kalighat Trim Point', type: 'MALE', area: 'kalighat', address: '8 Kalighat Road, Kolkata', status: 'VERIFIED', chairs: 1, offset: [60, 40], hours: allDays('08:00', '20:00', [4]) },
  { key: 'ladies', owner: '9000000107', name: 'Shobhabazar Ladies Parlour', type: 'FEMALE', area: 'shobhabazar', address: '21 Rabindra Sarani, Shobhabazar, Kolkata', status: 'SUBMITTED', chairs: 2, offset: [40, 90], hours: allDays('10:00', '19:30') },
  { key: 'barber', owner: '9000000108', name: 'Tollygunge Barber House', type: 'MALE', area: 'tollygunge', address: '77 NSC Bose Road, Tollygunge, Kolkata', status: 'SUSPENDED', chairs: 2, offset: [-60, 140], hours: allDays('08:00', '21:00') },
  { key: 'smart', owner: null, name: 'Baguiati Smart Salon', type: 'UNISEX', area: 'baguiati', address: 'VIP Road, Baguiati, Kolkata', status: 'DRAFT', chairs: 2, offset: [0, 0], hours: [], agentDraftFor: '9000000109' },
];

const CUSTOMERS = Array.from({ length: 10 }, (_, i) => ({ phone: `+919000000${201 + i}`, name: `Customer ${String.fromCharCode(65 + i)}` }));

const shift = (lat: number, lng: number, north: number, east: number) => ({ lat: lat + north / 111_320, lng: lng + east / (111_320 * Math.cos((lat * Math.PI) / 180)) });

// ---------------------------------------------------------------------------- engine replay

interface Replay {
  s: QueueDaySnapshot;
  events: (QueueEvent & { dayVersion: number })[];
  joins: { userId: string; at: number; trust: string; noFix: boolean; distanceM: number | null }[];
}

function run(r: Replay, cmd: QueueCommand, now: number, actor: Actor) {
  const res = applyCommand(r.s, cmd, { now, config: cfg, actor });
  if (!res.ok) throw new Error(`seed command ${cmd.type} failed: ${res.code} ${JSON.stringify(res.details ?? {})}`);
  r.s = res.snapshot;
  r.events.push(...res.events.map((e) => ({ ...e, dayVersion: res.snapshot.version })));
  return res;
}

async function persistDay(r: Replay, salonId: string, rowExtras: Map<string, Partial<Prisma.QueueEntryUncheckedCreateInput>>) {
  const s = r.s;
  const timers = computeTimers(s, cfg);
  const nextAt = nextTimerAt(timers);
  await prisma.queueDay.create({ data: { id: s.id, ...dayToRow(s), nextTimerAt: nextAt === null ? null : new Date(nextAt) } });
  for (const e of s.entries) await prisma.queueEntry.create({ data: { ...entryToRow(e), ...(rowExtras.get(e.id) ?? {}), id: e.id, queueDayId: s.id, salonId } });
  await prisma.chair.createMany({ data: s.chairs.map((c) => ({ queueDayId: s.id, number: c.number, active: c.active, state: c.state, entryId: c.entryId })) });
  await prisma.queueEvent.createMany({
    data: r.events.map((e) => ({ queueDayId: s.id, entryId: e.entryId ?? null, dayVersion: e.dayVersion, type: e.type, actorType: e.actor, payload: (e.data ?? undefined) as Prisma.InputJsonValue | undefined, at: new Date(e.at) })),
  });
  for (const j of r.joins) await prisma.joinAttempt.create({ data: { userId: j.userId, salonId, at: new Date(j.at), outcome: 'JOINED', trust: j.trust as 'VERIFIED', noFix: j.noFix, distanceM: j.distanceM } });
}

function openReplay(salon: { id: string; type: SalonType; lat: number; lng: number; chairsTotal: number }, businessDate: string, activeChairs: number, now: number, closesAt: number | null): Replay {
  const res = openQueueDay(
    { id: randomUUID(), salonId: salon.id, salonType: salon.type, salonLocation: { lat: salon.lat, lng: salon.lng }, salonStatus: 'VERIFIED', businessDate, chairsTotal: salon.chairsTotal, activeChairs, closesAt, cutoverAt: businessDayEnd(businessDate, '04:00') },
    { now, config: cfg, actor: { kind: 'OWNER', userId: 'seed' } },
  );
  if (!res.ok) throw new Error(`open failed: ${res.code}`);
  return { s: res.snapshot, events: res.events.map((e) => ({ ...e, dayVersion: res.snapshot.version })), joins: [] };
}

// ---------------------------------------------------------------------------- main

async function reset() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  // TRUNCATE skips the SealedRecord row-level delete trigger (dev reset only).
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

async function main() {
  const now = Date.now();
  await reset();

  const city = await prisma.city.create({ data: KOLKATA });
  const zoneIds = new Map<string, string>();
  for (const z of ZONES) zoneIds.set(z.code, (await prisma.zone.create({ data: { ...z, cityId: city.id } })).id);
  const areas = new Map<string, { id: string; lat: number; lng: number }>();
  for (const a of AREAS) {
    const row = await prisma.area.create({ data: { zoneId: zoneIds.get(a.zone)!, name: a.name, nameBn: a.nameBn, pinCode: a.pinCode, centroidLat: a.lat, centroidLng: a.lng } });
    areas.set(a.key, { id: row.id, lat: a.lat, lng: a.lng });
  }
  for (const [type, list] of Object.entries(TEMPLATES) as [SalonType, (typeof TEMPLATES)['MALE']][]) {
    for (const [i, t] of list.entries()) await prisma.serviceTemplate.create({ data: { ...t, queueable: t.queueable ?? true, salonType: type, sortOrder: i } });
  }
  for (const t of TAGS) await prisma.feedbackTag.create({ data: t });

  // ---- admin web (ADM-08): password + TOTP. With OTP_DEV_ECHO=true the login response carries devTotp.
  const admins = [
    { email: 'super@qcut.local', password: 'Admin@1234', role: 'SUPER_ADMIN' as const, capabilities: ['COMPLIANCE_READER' as const] },
    { email: 'compliance@qcut.local', password: 'Admin@1234', role: 'SUPER_ADMIN' as const, capabilities: ['COMPLIANCE_READER' as const] },
    { email: 'agent@qcut.local', password: 'Agent@1234', role: 'AGENT' as const, capabilities: [] },
  ];
  const adminIds = new Map<string, string>();
  const totp: Record<string, string> = {};
  for (const a of admins) {
    const secret = newTotpSecret();
    totp[a.email] = secret;
    const row = await prisma.adminUser.create({
      data: { email: a.email, passwordHash: await argonHash(a.password), role: a.role, capabilities: a.capabilities, totpSecretEnc: aesEncrypt(secret, 'totp').toString('base64') },
    });
    adminIds.set(a.email, row.id);
  }

  // ---- app users
  const consent = { consentVersion: '2026-11', consentAt: new Date(now) };
  const ownerIds = new Map<string, string>();
  for (const s of SALONS) {
    if (!s.owner) continue;
    const u = await prisma.user.create({ data: { phone: `+91${s.owner}`, role: 'OWNER', language: 'bn', ...consent } });
    ownerIds.set(s.owner, u.id);
  }
  // An owner who has signed up but not registered a salon yet (the agent draft below is for this phone).
  await prisma.user.create({ data: { phone: '+919000000109', role: 'OWNER', language: 'en', ...consent } });
  const customers: { id: string; phone: string }[] = [];
  for (const [i, c] of CUSTOMERS.entries()) {
    const u = await prisma.user.create({
      data: { phone: c.phone, role: 'CUSTOMER', displayName: c.name, language: i % 3 === 0 ? 'en' : 'bn', ageConfirmedAt: new Date(now), fallbackChannel: i % 2 ? 'WHATSAPP' : 'NONE', ...consent },
    });
    customers.push({ id: u.id, phone: c.phone });
  }

  // ---- salons
  const salonRows = new Map<string, { id: string; type: SalonType; lat: number; lng: number; chairsTotal: number; services: { id: string; durationMin: number }[]; hours: HoursRange[] }>();
  for (const [i, s] of SALONS.entries()) {
    const area = areas.get(s.area)!;
    const pin = shift(area.lat, area.lng, s.offset[0], s.offset[1]);
    const pinned = s.status !== 'DRAFT';
    const row = await prisma.salon.create({
      data: {
        code: `QC-${['CLC01', 'GLW02', 'URB03', 'NTS04', 'HGC05', 'KTP06', 'SLP07', 'TBH08', 'BSS09'][i]}`,
        ownerUserId: s.owner ? ownerIds.get(s.owner)! : null,
        createdByAgentId: s.agentDraftFor ? adminIds.get('agent@qcut.local')! : null,
        draftOwnerPhoneHash: s.agentDraftFor ? piiHash(`+91${s.agentDraftFor}`) : null,
        draftOwnerPhoneLast2: s.agentDraftFor ? s.agentDraftFor.slice(-2) : null,
        name: s.name,
        type: s.type,
        address: s.address,
        areaId: area.id,
        pinCode: AREAS.find((a) => a.key === s.area)!.pinCode,
        lat: pinned ? pin.lat : null,
        lng: pinned ? pin.lng : null,
        pinAccuracyM: pinned ? 12 : null,
        pinSource: pinned ? 'OWNER' : null,
        pinCapturedAt: pinned ? new Date(now - 20 * 86_400_000) : null,
        phone: s.owner ? `+91${s.owner}` : null,
        showPhone: s.type !== 'FEMALE',
        privacyBoard: s.type === 'FEMALE',
        womenKidsOnly: !!s.womenKidsOnly,
        hours: s.hours as unknown as Prisma.InputJsonValue,
        chairsTotal: s.chairs,
        ownerPinHash: s.owner ? await argonHash('1234') : null,
        status: s.status,
        statusNote: s.status === 'SUSPENDED' ? 'Repeated complaints under review' : null,
        submittedAt: s.status === 'DRAFT' ? null : new Date(now - 15 * 86_400_000),
        verifiedAt: s.status === 'VERIFIED' || s.status === 'SUSPENDED' ? new Date(now - 14 * 86_400_000) : null,
        suspendedAt: s.status === 'SUSPENDED' ? new Date(now - 86_400_000) : null,
      },
    });
    const services = [];
    for (const [j, t] of TEMPLATES[s.type].entries()) {
      services.push(await prisma.service.create({ data: { salonId: row.id, templateCode: t.code, name: t.name, durationMin: t.durationMin, priceFrom: 50 + j * 40, queueable: t.queueable ?? true, sortOrder: j } }));
    }
    salonRows.set(s.key, { id: row.id, type: s.type, lat: pin.lat, lng: pin.lng, chairsTotal: s.chairs, services, hours: s.hours });
  }

  // ---- config examples (BR-24): a locked salon-admin grace at Glow (vector c), an owner line limit at Urban.
  const superId = adminIds.get('super@qcut.local')!;
  const glow = salonRows.get('glow')!;
  await prisma.configValue.create({ data: { key: 'queue.missed_grace_min', scope: 'SALON', scopeId: glow.id, source: 'ADMIN', value: 8, locked: true, note: 'Parlour services start slower', byType: 'ADMIN', byId: superId } });
  await prisma.configChange.create({ data: { key: 'queue.missed_grace_min', scope: 'SALON', scopeId: glow.id, source: 'ADMIN', newValue: 8, newLocked: true, note: 'Parlour services start slower', byType: 'ADMIN', byId: superId } });
  const urban = salonRows.get('urban')!;
  const urbanOwner = ownerIds.get('9000000103')!;
  await prisma.configValue.create({ data: { key: 'queue.max_per_chair', scope: 'SALON', scopeId: urban.id, source: 'OWNER', value: 8, byType: 'OWNER', byId: urbanOwner } });
  await prisma.configChange.create({ data: { key: 'queue.max_per_chair', scope: 'SALON', scopeId: urban.id, source: 'OWNER', newValue: 8, note: 'Owner setting', byType: 'OWNER', byId: urbanOwner } });

  // ---- yesterday at Classic Cuts: a closed day with five rated visits (rating shown from 5, L6)
  const classic = salonRows.get('classic')!;
  const classicOwner = ownerIds.get('9000000101')!;
  const owner: Actor = { kind: 'OWNER', userId: classicOwner, deviceId: 'seed-device' };
  const todayBd = businessDateFor(now, '04:00');
  const yBd = addDays(todayBd, -1);
  const fixFor = (lat: number, lng: number, metresNorth: number, at: number, accuracyM = 25) => ({ ...shift(lat, lng, metresNorth, 0), accuracyM, takenAt: at, mock: false });
  {
    let t = istInstant(yBd, '11:00');
    const r = openReplay(classic, yBd, 2, t, scheduledCloseAt(classic.hours, yBd));
    const extras = new Map<string, Partial<Prisma.QueueEntryUncheckedCreateInput>>();
    const haircut = classic.services[0];
    const ids: string[] = [];
    for (const c of customers.slice(5, 10)) {
      t += 2 * MIN;
      const id = randomUUID();
      ids.push(id);
      const fix = fixFor(classic.lat, classic.lng, 300, t);
      run(r, { type: 'JOIN', entryId: id, customerUserId: c.id, partySize: 1, serviceIds: [haircut.id], durationMin: haircut.durationMin, note: null, fix, notificationsOk: true, facts: { salonStatus: 'VERIFIED', salonTypeEnabled: true, zoneEnabled: true, customerHasActiveEntry: false, restrictedUntil: null, joinsLast24h: 0, lastJoinAtThisSalon: null, servicesQueueable: true } }, t, { kind: 'CUSTOMER', userId: c.id });
      r.joins.push({ userId: c.id, at: t, trust: 'VERIFIED', noFix: false, distanceM: 300 });
      extras.set(id, { joinLat: Math.round(fix.lat * 1000) / 1000, joinLng: Math.round(fix.lng * 1000) / 1000, joinAccuracyM: 25 });
    }
    for (const id of ids) {
      t += 3 * MIN;
      run(r, { type: 'START', entryId: id }, t, owner);
      t += 18 * MIN;
      run(r, { type: 'DONE', entryId: id }, t, owner);
    }
    t += 5 * MIN;
    run(r, { type: 'WALK_IN', entryId: randomUUID(), name: 'Guest Y', partySize: 1, serviceIds: [], durationMin: 20 }, t, owner);
    run(r, { type: 'CLOSE', mode: 'NOW' }, t + MIN, owner);
    await persistDay(r, classic.id, extras);
    const ratings = [5, 4, 5, 4, 5];
    const comments = ['Quick and neat haircut.', 'Called right on time.', null, 'A bit crowded but fair.', 'Friendly staff.'];
    for (const [i, id] of ids.entries()) {
      const e = r.s.entries.find((x) => x.id === id)!;
      await prisma.feedback.create({ data: { entryId: id, salonId: classic.id, userId: e.customerUserId, rating: ratings[i], tags: i % 2 ? ['on_time', 'great_cut'] : ['clean'], comment: comments[i], createdAt: new Date(e.completedAt! + 25 * MIN) } });
    }
    const st = ratingStats(ratings.map((rating) => ({ rating, excluded: false })));
    await prisma.salon.update({ where: { id: classic.id }, data: { ratingAvg: st.avg, ratingCount: st.count } });
  }

  // ---- today at Classic Cuts: an OPEN day with entries in several states (QUE-02 board demo)
  {
    let t = now - 75 * MIN;
    const close = scheduledCloseAt(classic.hours, todayBd);
    const r = openReplay(classic, todayBd, 2, t, close !== null && close > now + 60 * MIN ? close : null);
    const extras = new Map<string, Partial<Prisma.QueueEntryUncheckedCreateInput>>();
    const [haircut, shave, combo] = classic.services;
    const facts = { salonStatus: 'VERIFIED' as const, salonTypeEnabled: true, zoneEnabled: true, customerHasActiveEntry: false, restrictedUntil: null, joinsLast24h: 0, lastJoinAtThisSalon: null, servicesQueueable: true };
    const join = (i: number, distM: number | null, svc: { id: string; durationMin: number }, party = 1) => {
      t += 3 * MIN;
      const c = customers[i];
      const id = randomUUID();
      const fix = distM === null ? null : fixFor(classic.lat, classic.lng, distM, t);
      run(r, { type: 'JOIN', entryId: id, customerUserId: c.id, partySize: party, serviceIds: [svc.id], durationMin: svc.durationMin * 1, note: i === 2 ? 'Short on the sides please' : null, fix, notificationsOk: true, facts }, t, { kind: 'CUSTOMER', userId: c.id });
      const e = r.s.entries.find((x) => x.id === id)!;
      r.joins.push({ userId: c.id, at: t, trust: e.trust, noFix: e.noFix, distanceM: e.joinDistanceM });
      if (fix) extras.set(id, { joinLat: Math.round(fix.lat * 1000) / 1000, joinLng: Math.round(fix.lng * 1000) / 1000, joinAccuracyM: 25 });
      return id;
    };
    const walkIn = (name: string | null) => {
      t += 2 * MIN;
      const id = randomUUID();
      run(r, { type: 'WALK_IN', entryId: id, name, partySize: 1, serviceIds: [], durationMin: 20 }, t, owner);
      return id;
    };
    const w1 = walkIn('Guest A'); // #1 → called (2 free chairs)
    const a1 = join(0, 400, haircut); // #2 → called (verified, close by)
    run(r, { type: 'START', entryId: w1 }, (t += MIN), owner);
    run(r, { type: 'START', entryId: a1 }, (t += 2 * MIN), owner);
    const a2 = join(1, 1500, combo); // #3
    const w2 = walkIn(null); // #4
    const a3 = join(2, 800, haircut); // #5 (with a note)
    const a4 = join(3, null, shave); // #6 no fix → APPROXIMATE
    const a5 = join(4, 600, haircut); // #7
    const w3 = walkIn('Guest B'); // #8
    // Calls never reserve a chair (PRD v0.5): check who is called, not which chair they hold.
    const called = (id: string) => r.s.entries.some((e) => e.id === id && e.state === 'NEAR' && e.calledAt !== null);
    const expect = (cond: boolean, what: string) => {
      if (!cond) throw new Error(`seed: unexpected board state (${what})`);
    };
    run(r, { type: 'DONE', entryId: w1 }, (t += 10 * MIN), owner); // a chair frees → auto-call #3
    expect(called(a2), 'the free chair should call #3');
    run(r, { type: 'START', entryId: a2 }, (t += 2 * MIN), owner);
    run(r, { type: 'DONE', entryId: a1 }, (t += 6 * MIN), owner); // a chair frees → auto-call walk-in #4
    expect(called(w2), 'the free chair should call #4');
    run(r, { type: 'IM_HERE', entryId: a5, fix: fixFor(classic.lat, classic.lng, 40, t) }, (t += MIN), { kind: 'CUSTOMER', userId: customers[4].id });
    run(r, { type: 'REMOVE', entryId: w2, reason: 'DUPLICATE' }, (t += MIN), owner); // → auto-call #5
    expect(called(a3), 'the free chair should call #5');
    run(r, { type: 'NOT_HERE', entryId: a3 }, (t += MIN), owner); // #5 MISSED (owner-initiated: no miss counted)
    expect(called(a5), 'the free chair should call #7 (arrived; #6 has no location fix)');
    const a6 = join(5, 2500, haircut); // #9 joins and then leaves
    run(r, { type: 'LEAVE', entryId: a6, reason: 'LEAVE' }, (t += 2 * MIN), { kind: 'CUSTOMER', userId: customers[5].id });
    void a4;
    void w3;
    run(r, { type: 'OWNER_PRESENCE', source: 'HEARTBEAT' }, now - 30_000, owner);
    await persistDay(r, classic.id, extras);
  }

  // ---- an agent-created draft waiting for its owner (ADM-04): visible at GET /owner/drafts for 9000000109
  console.log('Seed complete.');
  console.log('  Admin web (TOTP shown as devTotp on login when OTP_DEV_ECHO=true):');
  for (const a of admins) console.log(`    ${a.role.padEnd(11)} ${a.email.padEnd(24)} ${a.password}   TOTP secret ${totp[a.email]}`);
  console.log('  App (OTP echoed as devOtp): owners 9000000101-9000000109 (PIN 1234), customers 9000000201-9000000210');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
