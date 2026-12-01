import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import {
  businessDateFor,
  closedTodayRequestSchema,
  draftAcceptRequestSchema,
  HoursRange,
  hoursRequestSchema,
  ownerConfigWriteRequestSchema,
  ownerPinResetRequestSchema,
  ownerPinSetRequestSchema,
  ownerPinVerifyRequestSchema,
  pinFixAcceptable,
  registerSalonRequestSchema,
  salonPinRequestSchema,
  servicesRequestSchema,
  updateSalonRequestSchema,
  validateHours,
} from '@qcut/shared';
import type { Request } from 'express';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { piiHash } from '../../common/crypto';
import { fail, isUniqueViolation, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { ownerSalonId, requirePin, signPinToken } from '../../common/request';
import { AuthService } from '../auth/auth.service';
import { ConfigWriteService } from '../config/config-write.service';
import { StorageService, UploadedFile as Upload } from '../storage/storage.service';
import { draftView, newSalonCode, ownerSalonView, SALON_INCLUDE } from './salon.views';

/** One shop-front photo per salon (owner app and agent drafts alike). */
const MAX_PHOTOS = 1;

/** Owner salon setup (SAL-01..05, MAP-01), owner PIN (SAL-04) and owner config (SAL-05, BR-24). */
@Roles('OWNER')
@Controller('owner')
export class OwnerController {
  private readonly pinFails = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly storage: StorageService,
    private readonly auth: AuthService,
    private readonly configWrite: ConfigWriteService,
  ) {}

  private async view(salonId: string) {
    const s = await this.prisma.salon.findUnique({ where: { id: salonId }, include: SALON_INCLUDE });
    if (!s) throw fail('SALON_NOT_FOUND');
    const cfg = await this.cfg.forSalon(salonId);
    return ownerSalonView(s, this.storage, cfg['queue.day_cutover']);
  }

  private async salonOrThrow(u: Principal) {
    const s = await this.prisma.salon.findUnique({ where: { id: ownerSalonId(u) } });
    if (!s) throw fail('SALON_NOT_FOUND');
    return s;
  }

  // ------------------------------------------------------------------ salon

  @Post('salon')
  @HttpCode(200)
  async register(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(registerSalonRequestSchema, raw);
    if (u.salonId) throw fail('SALON_EXISTS');
    const cfg = await this.cfg.forSalon(null);
    if (!cfg['salon_types.enabled'].includes(b.type)) throw fail('SALON_TYPE_DISABLED');
    const pinHash = await argonHash(b.ownerPin);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const s = await this.prisma.salon.create({
          data: {
            code: newSalonCode(),
            ownerUserId: u.id,
            name: b.name,
            type: b.type,
            address: b.address,
            chairsTotal: b.chairsTotal,
            ownerPinHash: pinHash,
            phone: b.phone ?? null,
            // SAL-04: phone hidden by default (always for FEMALE), privacy board on by default for FEMALE.
            showPhone: b.showPhone ?? false,
            privacyBoard: b.privacyBoard ?? b.type === 'FEMALE',
            womenKidsOnly: b.womenKidsOnly,
            status: 'DRAFT',
          },
        });
        return this.view(s.id);
      } catch (e) {
        if (isUniqueViolation(e, 'ownerUserId')) throw fail('SALON_EXISTS');
        if (!isUniqueViolation(e, 'code')) throw e;
      }
    }
    throw fail('INTERNAL');
  }

  @Get('salon')
  get(@CurrentUser() u: Principal) {
    return this.view(ownerSalonId(u));
  }

  @Patch('salon')
  async update(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(updateSalonRequestSchema, raw);
    requirePin(req, u);
    const s = await this.salonOrThrow(u);
    await this.prisma.salon.update({ where: { id: s.id }, data: { ...b } });
    return this.view(s.id);
  }

  /** MAP-01: "I'm at my shop now" — a fresh, non-mock fix with accuracy ≤ 50 m. */
  @Post('salon/pin')
  @HttpCode(200)
  async pin(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(salonPinRequestSchema, raw);
    const s = await this.salonOrThrow(u);
    const cfg = await this.cfg.forSalon(s.id);
    const fix = { ...b.fix, mock: b.fix.mock ?? false };
    if (!pinFixAcceptable(fix, Date.now(), cfg)) throw fail('PIN_FIX_REJECTED', { maxAccuracyM: cfg['location.pin_accuracy_m'] });
    await this.prisma.salon.update({ where: { id: s.id }, data: { lat: fix.lat, lng: fix.lng, pinAccuracyM: fix.accuracyM, pinSource: 'OWNER', pinCapturedAt: new Date() } });
    return this.view(s.id);
  }

  @Put('salon/hours')
  async hours(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(hoursRequestSchema, raw);
    requirePin(req, u);
    const s = await this.salonOrThrow(u);
    const cfg = await this.cfg.forSalon(s.id);
    const problems = validateHours(b.hours as HoursRange[], cfg['queue.day_cutover']);
    if (problems.length) {
      throw fail('HOURS_INVALID', { code: problems[0].code, day: problems[0].day, problems: problems.map((p) => `${p.code}@${p.day}`).join(';') });
    }
    await this.prisma.salon.update({ where: { id: s.id }, data: { hours: b.hours } });
    return this.view(s.id);
  }

  @Post('salon/closed-today')
  @HttpCode(200)
  async closedToday(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(closedTodayRequestSchema, raw);
    const s = await this.salonOrThrow(u);
    const cfg = await this.cfg.forSalon(s.id);
    await this.prisma.salon.update({
      where: { id: s.id },
      data: b.closed ? { closedTodayDate: businessDateFor(Date.now(), cfg['queue.day_cutover']), closedTodayReason: b.reason ?? null } : { closedTodayDate: null, closedTodayReason: null },
    });
    return this.view(s.id);
  }

  /** SAL-03: replace the service list (missing services are deactivated; entries keep their ids). */
  @Put('salon/services')
  async services(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(servicesRequestSchema, raw);
    requirePin(req, u);
    const s = await this.salonOrThrow(u);
    await this.prisma.$transaction(async (tx) => {
      const keep: string[] = [];
      for (const [i, x] of b.services.entries()) {
        const data = { templateCode: x.templateCode ?? null, name: x.name, durationMin: x.durationMin, priceFrom: x.priceFrom ?? null, queueable: x.queueable, sortOrder: i, active: true };
        const existing = x.id ? await tx.service.findFirst({ where: { id: x.id, salonId: s.id } }) : null;
        const row = existing ? await tx.service.update({ where: { id: existing.id }, data }) : await tx.service.create({ data: { ...data, salonId: s.id } });
        keep.push(row.id);
      }
      await tx.service.updateMany({ where: { salonId: s.id, id: { notIn: keep } }, data: { active: false } });
    });
    return this.view(s.id);
  }

  @Post('salon/photos')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  async addPhoto(@CurrentUser() u: Principal, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    const s = await this.salonOrThrow(u);
    const existing = await this.prisma.salonPhoto.findMany({ where: { salonId: s.id }, orderBy: { sortOrder: 'asc' } });
    // At the limit the upload replaces the oldest photo(s); that removes a photo, so it needs the PIN like DELETE does.
    const replaced = existing.length >= MAX_PHOTOS ? existing.slice(0, existing.length - MAX_PHOTOS + 1) : [];
    if (replaced.length) requirePin(req, u);
    const key = await this.storage.saveImage(file, `salons/${s.id}`);
    const kept = existing.filter((p) => !replaced.includes(p));
    // With a single photo allowed, the one photo is always the shop front (SAL-01 submit check).
    const shopFront = !kept.some((p) => p.isShopFront);
    await this.prisma.$transaction([
      this.prisma.salonPhoto.deleteMany({ where: { id: { in: replaced.map((p) => p.id) } } }),
      this.prisma.salonPhoto.create({ data: { salonId: s.id, storageKey: key, isShopFront: shopFront, sortOrder: existing.length } }),
    ]);
    for (const p of replaced) await this.storage.remove(p.storageKey);
    return this.view(s.id);
  }

  @Delete('salon/photos/:photoId')
  async deletePhoto(@CurrentUser() u: Principal, @Param('photoId') photoId: string, @Req() req: Request) {
    requirePin(req, u);
    const s = await this.salonOrThrow(u);
    const p = await this.prisma.salonPhoto.findFirst({ where: { id: photoId, salonId: s.id } });
    if (!p) throw fail('NOT_FOUND');
    await this.prisma.salonPhoto.delete({ where: { id: p.id } });
    await this.storage.remove(p.storageKey);
    return this.view(s.id);
  }

  /** SAL-01, BR-20: needs the shop-front photo and the on-site pin. */
  @Post('salon/submit')
  @HttpCode(200)
  async submit(@CurrentUser() u: Principal) {
    const s = await this.salonOrThrow(u);
    if (s.status !== 'DRAFT' && s.status !== 'CHANGES_REQUESTED') throw fail('INVALID_TRANSITION', { from: s.status, command: 'SUBMIT' });
    const shopFront = await this.prisma.salonPhoto.count({ where: { salonId: s.id, isShopFront: true } });
    if (!shopFront) throw fail('VALIDATION_FAILED', { path: 'photos', issue: 'SHOP_FRONT_PHOTO_REQUIRED' });
    if (s.lat === null || s.lng === null) throw fail('VALIDATION_FAILED', { path: 'pin', issue: 'PIN_REQUIRED' });
    await this.prisma.salon.update({ where: { id: s.id }, data: { status: 'SUBMITTED', submittedAt: new Date(), statusNote: null } });
    return this.view(s.id);
  }

  // ------------------------------------------------------------------ agent drafts (ADM-04)

  private async phoneHashOf(u: Principal) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { phone: true } });
    return piiHash(user.phone);
  }

  @Get('drafts')
  async drafts(@CurrentUser() u: Principal) {
    const rows = await this.prisma.salon.findMany({ where: { draftOwnerPhoneHash: await this.phoneHashOf(u), ownerUserId: null, status: 'DRAFT' }, include: SALON_INCLUDE, orderBy: { createdAt: 'desc' } });
    return { items: rows.map((s) => draftView(s, this.storage)) };
  }

  /** The owner signed in with OTP on the phone the agent entered; that is the acceptance proof (SAL-01). */
  @Post('drafts/:draftId/accept')
  @HttpCode(200)
  async accept(@CurrentUser() u: Principal, @Param('draftId') draftId: string, @Body() raw: Record<string, unknown>) {
    const b = parse(draftAcceptRequestSchema, { draftId, ...(raw ?? {}) });
    if (u.salonId) throw fail('SALON_EXISTS');
    const d = await this.prisma.salon.findFirst({ where: { id: b.draftId, draftOwnerPhoneHash: await this.phoneHashOf(u), ownerUserId: null, status: 'DRAFT' } });
    if (!d) throw fail('NOT_FOUND');
    try {
      await this.prisma.salon.update({ where: { id: d.id }, data: { ownerUserId: u.id, acceptedAt: new Date(), ownerPinHash: await argonHash(b.ownerPin), privacyBoard: d.type === 'FEMALE' ? true : d.privacyBoard } });
    } catch (e) {
      if (isUniqueViolation(e, 'ownerUserId')) throw fail('SALON_EXISTS');
      throw e;
    }
    return this.view(d.id);
  }

  // ------------------------------------------------------------------ PIN (SAL-04)

  @Post('pin')
  @HttpCode(200)
  async setPin(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(ownerPinSetRequestSchema, raw);
    const s = await this.salonOrThrow(u);
    if (s.ownerPinHash) requirePin(req, u, (raw as { pinToken?: string })?.pinToken);
    await this.prisma.salon.update({ where: { id: s.id }, data: { ownerPinHash: await argonHash(b.pin) } });
    return { ok: true };
  }

  @Post('pin/verify')
  @HttpCode(200)
  async verifyPin(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(ownerPinVerifyRequestSchema, raw);
    const s = await this.salonOrThrow(u);
    if (!s.ownerPinHash) throw fail('PIN_NOT_SET');
    const now = Date.now();
    const fails = (this.pinFails.get(u.id) ?? []).filter((t) => t > now - 15 * 60_000);
    if (fails.length >= 5) throw fail('RATE_LIMITED');
    if (!(await argonVerify(s.ownerPinHash, b.pin).catch(() => false))) {
      this.pinFails.set(u.id, [...fails, now]);
      throw fail('PIN_INVALID');
    }
    this.pinFails.delete(u.id);
    return signPinToken(u.id, s.id);
  }

  @Post('pin/reset')
  @HttpCode(200)
  async resetPin(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(ownerPinResetRequestSchema, raw);
    const s = await this.salonOrThrow(u);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { phone: true } });
    await this.auth.useChallenge(b.challengeId, b.code, 'PIN_RESET', user.phone);
    await this.prisma.salon.update({ where: { id: s.id }, data: { ownerPinHash: await argonHash(b.newPin) } });
    this.pinFails.delete(u.id);
    return { ok: true };
  }

  // ------------------------------------------------------------------ config (SAL-05)

  @Get('config')
  config(@CurrentUser() u: Principal) {
    return this.configWrite.ownerItems(ownerSalonId(u));
  }

  @Put('config/:key')
  writeConfig(@CurrentUser() u: Principal, @Param('key') key: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(ownerConfigWriteRequestSchema, raw);
    requirePin(req, u, (raw as { pinToken?: string })?.pinToken);
    return this.configWrite.ownerWrite(ownerSalonId(u), u.id, key, b.value);
  }
}
