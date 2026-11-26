/** Test wiring: real services against `qcut_test`, a recording stub for sockets, small fixtures. */
import 'reflect-metadata';
import type { Actor, QueueCommand } from '@qcut/shared';
import { randomUUID } from 'node:crypto';
import { AuditService, SealedService } from '../src/common/audit.service';
import { AppConfigService } from '../src/common/config.service';
import { PrismaService } from '../src/common/prisma.service';
import { AdminStatsService } from '../src/modules/admin/admin-stats.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ConfigWriteService } from '../src/modules/config/config-write.service';
import { JobsService } from '../src/modules/jobs/jobs.service';
import { AccountService } from '../src/modules/me/account.service';
import { PushService, SmsService, WhatsAppService } from '../src/modules/notifications/adapters';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { QueueService } from '../src/modules/queue/queue.service';
import { ViewsService } from '../src/modules/queue/views.service';
import type { RealtimeService } from '../src/modules/realtime/realtime.gateway';
import { StorageService } from '../src/modules/storage/storage.service';

export interface Emitted {
  room: string;
  event: string;
  payload: unknown;
}

export function services() {
  const prisma = new PrismaService();
  const emitted: Emitted[] = [];
  const realtime = {
    emit: (room: string, event: string, payload: unknown) => emitted.push({ room, event, payload }),
    emitAll: (event: string, payload: unknown) => emitted.push({ room: '*', event, payload }),
    roomSize: async () => 0,
    revokeSession: (userId: string, deviceId: string) => emitted.push({ room: `user:${userId}`, event: 'session.revoked', payload: { deviceId } }),
  } as unknown as RealtimeService;
  const cfg = new AppConfigService(prisma);
  const audit = new AuditService(prisma);
  const sealed = new SealedService(prisma);
  const notifications = new NotificationsService(prisma, cfg, new PushService(), new SmsService(), new WhatsAppService());
  notifications.kick = () => undefined; // no background sends in tests
  const views = new ViewsService(prisma);
  const queue = new QueueService(prisma, cfg, views, notifications, realtime, sealed);
  const configWrite = new ConfigWriteService(prisma, cfg, audit, queue, realtime);
  const auth = new AuthService(prisma, cfg, new SmsService(), new WhatsAppService(), realtime);
  const account = new AccountService(prisma, cfg, queue, sealed, realtime);
  const jobs = new JobsService(prisma, queue, notifications, realtime, new AdminStatsService(prisma, cfg), sealed, new StorageService());
  return { prisma, cfg, audit, sealed, notifications, views, queue, configWrite, auth, account, jobs, emitted };
}
export type Services = ReturnType<typeof services>;

export async function reset(prisma: PrismaService) {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export const SALON_PT = { lat: 22.5186, lng: 88.3657 };
let phoneSeq = 0;
export const nextPhone = () => `+9199${String(Date.now() % 1e6).padStart(6, '0')}${String(phoneSeq++ % 100).padStart(2, '0')}`;

/** Zone + area + an owner with a VERIFIED, pinned 2-chair MALE salon, plus customers. */
export async function fixture(s: Services, customers = 3) {
  const { prisma } = s;
  const city = await prisma.city.create({ data: { name: 'Kolkata', centerLat: 22.57, centerLng: 88.36, radiusKm: 30 } });
  const zone = await prisma.zone.create({ data: { cityId: city.id, code: `Z${randomUUID().slice(0, 6)}`, name: 'South Kolkata', enabled: true } });
  const area = await prisma.area.create({ data: { zoneId: zone.id, name: 'Gariahat', pinCode: '700019', centroidLat: SALON_PT.lat, centroidLng: SALON_PT.lng } });
  const owner = await prisma.user.create({ data: { phone: nextPhone(), role: 'OWNER', language: 'en' } });
  const salon = await prisma.salon.create({
    data: { code: `QC-${randomUUID().slice(0, 5).toUpperCase()}`, ownerUserId: owner.id, name: 'Test Cuts', type: 'MALE', address: '1 Test Road', areaId: area.id, pinCode: '700019', lat: SALON_PT.lat, lng: SALON_PT.lng, chairsTotal: 2, status: 'VERIFIED' },
  });
  const custs = [];
  for (let i = 0; i < customers; i++) custs.push(await prisma.user.create({ data: { phone: nextPhone(), role: 'CUSTOMER', displayName: `C${i}`, language: 'en' } }));
  const ownerActor: Actor = { kind: 'OWNER', userId: owner.id, deviceId: 'dev-1' };
  return { city, zone, area, owner, salon, customers: custs, ownerActor };
}

export type Fixture = Awaited<ReturnType<typeof fixture>>;

export async function openDay(s: Services, f: Fixture, now = Date.now()) {
  return s.queue.openDay({ salonId: f.salon.id, actor: f.ownerActor, activeChairs: 2, idempotency: null, now, respond: async (_tx, snap) => snap });
}

/** Run an owner command and return the resulting snapshot (as the CommandLog response). */
export function ownerCmd(s: Services, f: Fixture, dayId: string, command: QueueCommand, idem: { key: string; hash: string } | null = null, now?: number) {
  return s.queue.run({ dayId, actor: f.ownerActor, idempotency: idem, now, build: () => command, respond: (c) => ({ version: c.snapshot.version, entries: c.snapshot.entries.map((e) => ({ id: e.id, token: e.tokenNo, state: e.state, chairNo: e.chairNo })) }) });
}
