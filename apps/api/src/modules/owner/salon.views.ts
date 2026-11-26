import type { Prisma } from '@prisma/client';
import { businessDateFor, HoursRange, maskPhone, OwnerSalonView } from '@qcut/shared';
import type { StorageService } from '../storage/storage.service';

export const SALON_INCLUDE = {
  photos: { orderBy: [{ isShopFront: 'desc' }, { sortOrder: 'asc' }] },
  services: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
  area: { include: { zone: true } },
} satisfies Prisma.SalonInclude;

export type SalonFull = Prisma.SalonGetPayload<{ include: typeof SALON_INCLUDE }>;

export function photoViews(s: Pick<SalonFull, 'photos'>, storage: StorageService) {
  return s.photos.map((p) => ({ id: p.id, url: storage.publicUrl(p.storageKey), isShopFront: p.isShopFront }));
}

export function serviceViews(s: Pick<SalonFull, 'services'>) {
  return s.services.map((x) => ({ id: x.id, name: x.name, durationMin: x.durationMin, priceFrom: x.priceFrom, queueable: x.queueable }));
}

/** Listed in Explore: VERIFIED, pinned on site, zone enabled (BR-20, SAL-01). */
export function isListed(s: Pick<SalonFull, 'status' | 'lat' | 'lng' | 'area'>): boolean {
  return s.status === 'VERIFIED' && s.lat !== null && s.lng !== null && s.area.zone.enabled;
}

export function ownerSalonView(s: SalonFull, storage: StorageService, cutover: string, now = Date.now()): OwnerSalonView {
  return {
    id: s.id,
    code: s.code,
    status: s.status,
    statusNote: s.statusNote,
    name: s.name,
    type: s.type,
    address: s.address,
    areaId: s.areaId,
    pinCode: s.pinCode,
    lat: s.lat,
    lng: s.lng,
    pinAccuracyM: s.pinAccuracyM,
    pinSource: s.pinSource,
    chairsTotal: s.chairsTotal,
    phone: s.phone,
    showPhone: s.showPhone,
    privacyBoard: s.privacyBoard,
    womenKidsOnly: s.womenKidsOnly,
    hours: (s.hours as unknown as HoursRange[]) ?? [],
    closedToday: s.closedTodayDate === businessDateFor(now, cutover),
    closedTodayReason: s.closedTodayDate === businessDateFor(now, cutover) ? s.closedTodayReason : null,
    photos: photoViews(s, storage),
    services: serviceViews(s),
    listed: isListed(s),
  };
}

export function draftView(s: SalonFull, storage: StorageService) {
  return {
    id: s.id,
    code: s.code,
    status: s.status,
    name: s.name,
    type: s.type,
    address: s.address,
    areaId: s.areaId,
    pinCode: s.pinCode,
    chairsTotal: s.chairsTotal,
    lat: s.lat,
    lng: s.lng,
    pinAccuracyM: s.pinAccuracyM,
    photos: photoViews(s, storage),
    ownerPhoneMasked: maskPhone(`00${s.draftOwnerPhoneLast2 ?? '00'}`),
    acceptedAt: s.acceptedAt ? s.acceptedAt.getTime() : null,
    createdAt: s.createdAt.getTime(),
  };
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newSalonCode(): string {
  let s = 'QC-';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}
