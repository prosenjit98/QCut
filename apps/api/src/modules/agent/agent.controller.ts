import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { draftSalonCreateRequestSchema, draftSalonUpdateRequestSchema, pinFixAcceptable, salonPinRequestSchema } from '@qcut/shared';
import { AuditService } from '../../common/audit.service';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { piiHash } from '../../common/crypto';
import { fail, isUniqueViolation, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { draftView, newSalonCode, SALON_INCLUDE } from '../owner/salon.views';
import { StorageService, UploadedFile as Upload } from '../storage/storage.service';

/**
 * Field agent (ADM-04): least-privilege. An agent creates draft salons for an owner's phone,
 * captures the on-site pin (≤ 50 m) and photos, and sees only their own drafts. Anything else under
 * /admin answers AGENT_SCOPE.
 */
@Roles('AGENT')
@Controller('agent/drafts')
export class AgentController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private async own(a: Principal, id: string) {
    const s = await this.prisma.salon.findUnique({ where: { id } });
    if (!s) throw fail('NOT_FOUND');
    // Own drafts only, and only until the owner accepts them.
    if (s.createdByAgentId !== a.id || s.ownerUserId !== null || s.status !== 'DRAFT') throw fail('AGENT_SCOPE');
    return s;
  }

  private async view(id: string) {
    return draftView(await this.prisma.salon.findUniqueOrThrow({ where: { id }, include: SALON_INCLUDE }), this.storage);
  }

  @Get()
  async list(@CurrentUser() a: Principal) {
    const rows = await this.prisma.salon.findMany({ where: { createdByAgentId: a.id }, include: SALON_INCLUDE, orderBy: { createdAt: 'desc' } });
    return { items: rows.map((s) => draftView(s, this.storage)) };
  }

  @Get(':id')
  async get(@CurrentUser() a: Principal, @Param('id') id: string) {
    const s = await this.prisma.salon.findUnique({ where: { id }, select: { createdByAgentId: true } });
    if (!s) throw fail('NOT_FOUND');
    if (s.createdByAgentId !== a.id) throw fail('AGENT_SCOPE');
    return this.view(id);
  }

  @Post()
  @HttpCode(200)
  async create(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(draftSalonCreateRequestSchema, raw);
    const cfg = await this.cfg.forSalon(null);
    if (!cfg['salon_types.enabled'].includes(b.type)) throw fail('SALON_TYPE_DISABLED');
    const area = await this.prisma.area.findUnique({ where: { id: b.areaId } });
    if (!area || !area.enabled) throw fail('VALIDATION_FAILED', { path: 'areaId', issue: 'Unknown area' });
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const s = await this.prisma.salon.create({
          data: {
            code: newSalonCode(),
            createdByAgentId: a.id,
            draftOwnerPhoneHash: piiHash(b.ownerPhone),
            draftOwnerPhoneLast2: b.ownerPhone.slice(-2),
            name: b.name,
            type: b.type,
            address: b.address,
            areaId: b.areaId,
            pinCode: b.pinCode,
            chairsTotal: b.chairsTotal,
            privacyBoard: b.type === 'FEMALE',
            status: 'DRAFT',
          },
        });
        await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'DRAFT_CREATE', targetType: 'Salon', targetId: s.id, pii: { ownerPhone: b.ownerPhone } });
        return this.view(s.id);
      } catch (e) {
        if (!isUniqueViolation(e, 'code')) throw e;
      }
    }
    throw fail('INTERNAL');
  }

  @Patch(':id')
  async update(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(draftSalonUpdateRequestSchema, raw);
    await this.own(a, id);
    if (b.type) {
      const cfg = await this.cfg.forSalon(null);
      if (!cfg['salon_types.enabled'].includes(b.type)) throw fail('SALON_TYPE_DISABLED');
    }
    const { ownerPhone, ...rest } = b;
    await this.prisma.salon.update({
      where: { id },
      data: { ...rest, ...(ownerPhone ? { draftOwnerPhoneHash: piiHash(ownerPhone), draftOwnerPhoneLast2: ownerPhone.slice(-2) } : {}) },
    });
    await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'DRAFT_UPDATE', targetType: 'Salon', targetId: id, pii: ownerPhone ? { ownerPhone } : undefined });
    return this.view(id);
  }

  @Post(':id/pin')
  @HttpCode(200)
  async pin(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(salonPinRequestSchema, raw);
    await this.own(a, id);
    const cfg = await this.cfg.forSalon(id);
    const fix = { ...b.fix, mock: b.fix.mock ?? false };
    if (!pinFixAcceptable(fix, Date.now(), cfg)) throw fail('PIN_FIX_REJECTED', { maxAccuracyM: cfg['location.pin_accuracy_m'] });
    await this.prisma.salon.update({ where: { id }, data: { lat: fix.lat, lng: fix.lng, pinAccuracyM: fix.accuracyM, pinSource: 'AGENT', pinCapturedAt: new Date() } });
    await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'DRAFT_PIN', targetType: 'Salon', targetId: id });
    return this.view(id);
  }

  @Delete(':id/photos/:photoId')
  async deletePhoto(@CurrentUser() a: Principal, @Param('id') id: string, @Param('photoId') photoId: string) {
    await this.own(a, id);
    const p = await this.prisma.salonPhoto.findFirst({ where: { id: photoId, salonId: id } });
    if (!p) throw fail('NOT_FOUND');
    await this.prisma.salonPhoto.delete({ where: { id: p.id } });
    await this.storage.remove(p.storageKey);
    return this.view(id);
  }

  @Post(':id/photos')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  async photo(@CurrentUser() a: Principal, @Param('id') id: string, @UploadedFile() file: Upload | undefined, @Body() body: { isShopFront?: string | boolean }) {
    await this.own(a, id);
    const count = await this.prisma.salonPhoto.count({ where: { salonId: id } });
    if (count >= 6) throw fail('VALIDATION_FAILED', { path: 'file', issue: 'At most 6 photos' });
    const key = await this.storage.saveImage(file, `salons/${id}`);
    const shopFront = body?.isShopFront === true || body?.isShopFront === 'true';
    if (shopFront) await this.prisma.salonPhoto.updateMany({ where: { salonId: id }, data: { isShopFront: false } });
    await this.prisma.salonPhoto.create({ data: { salonId: id, storageKey: key, isShopFront: shopFront, sortOrder: count } });
    return this.view(id);
  }
}
