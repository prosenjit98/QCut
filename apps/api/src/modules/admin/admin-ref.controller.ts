import { Body, Controller, Delete, Get, HttpCode, Logger, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  adminNoteRequestSchema,
  adminUserCreateRequestSchema,
  areaUpsertRequestSchema,
  auditQuerySchema,
  BUNDLES,
  complianceRequestCreateSchema,
  configDeleteRequestSchema,
  configHistoryQuerySchema,
  configWriteRequestSchema,
  feedbackTagUpsertRequestSchema,
  LANGUAGES,
  SMS_TEMPLATES,
  sealedRecordQuerySchema,
  serviceTemplateUpsertRequestSchema,
  zoneUpsertRequestSchema,
} from '@qcut/shared';
import { AuditService, SealedService } from '../../common/audit.service';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { fail, isUniqueViolation, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { adminSetupToken } from '../auth/auth.service';
import { ConfigWriteService } from '../config/config-write.service';

/** Notification types with push texts in the shared i18n bundles (read-only templates, ADM-07). */
const PUSH_TYPES = [...new Set(Object.keys(BUNDLES.en).filter((k) => k.startsWith('notif.') && k.endsWith('.title')).map((k) => k.slice(6, -6)))];

/** Reference data (ADM-07), config (ADM-02), audit and admin users (ADM-08), compliance (ADM-09). */
@Roles('SUPER_ADMIN')
@Controller('admin')
export class AdminRefController {
  private readonly log = new Logger('Admin');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sealed: SealedService,
    private readonly configWrite: ConfigWriteService,
  ) {}

  private async write<T>(adminId: string, action: string, targetType: string, fn: (tx: Prisma.TransactionClient) => Promise<T & { id: string }>) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const r = await fn(tx);
        await this.audit.log(tx, { actorType: 'ADMIN', actorId: adminId, action, targetType, targetId: r.id });
        return r;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw fail('VALIDATION_FAILED', { reason: 'DUPLICATE' });
      throw e;
    }
  }

  // ------------------------------------------------------------------ cities, zones, areas

  @Get('cities')
  async cities() {
    return { items: (await this.prisma.city.findMany({ orderBy: { name: 'asc' } })).map((c) => ({ id: c.id, name: c.name, nameBn: c.nameBn, center: { lat: c.centerLat, lng: c.centerLng }, radiusKm: c.radiusKm, enabled: c.enabled })) };
  }

  private zoneView = (z: { id: string; code: string; name: string; enabled: boolean; cityId: string }) => ({ id: z.id, code: z.code, name: z.name, enabled: z.enabled, cityId: z.cityId });

  @Get('zones')
  async zones() {
    return { items: (await this.prisma.zone.findMany({ orderBy: { name: 'asc' } })).map(this.zoneView) };
  }

  @Post('zones')
  @HttpCode(200)
  async createZone(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(zoneUpsertRequestSchema, raw);
    return this.zoneView(await this.write(a.id, 'ZONE_CREATE', 'Zone', (tx) => tx.zone.create({ data: b })));
  }

  @Patch('zones/:id')
  async updateZone(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(zoneUpsertRequestSchema.partial(), raw);
    if (!(await this.prisma.zone.findUnique({ where: { id } }))) throw fail('NOT_FOUND');
    return this.zoneView(await this.write(a.id, 'ZONE_UPDATE', 'Zone', (tx) => tx.zone.update({ where: { id }, data: b })));
  }

  private areaView = (x: { id: string; name: string; nameBn: string | null; pinCode: string; zoneId: string; centroidLat: number; centroidLng: number; enabled: boolean }) => ({
    id: x.id,
    name: x.name,
    nameBn: x.nameBn,
    pinCode: x.pinCode,
    zoneId: x.zoneId,
    centroid: { lat: x.centroidLat, lng: x.centroidLng },
    enabled: x.enabled,
  });

  @Get('areas')
  async areas() {
    return { items: (await this.prisma.area.findMany({ orderBy: { name: 'asc' } })).map(this.areaView) };
  }

  @Post('areas')
  @HttpCode(200)
  async createArea(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(areaUpsertRequestSchema, raw);
    return this.areaView(
      await this.write(a.id, 'AREA_CREATE', 'Area', (tx) =>
        tx.area.create({ data: { name: b.name, nameBn: b.nameBn ?? null, pinCode: b.pinCode, zoneId: b.zoneId, centroidLat: b.centroid.lat, centroidLng: b.centroid.lng, enabled: b.enabled } }),
      ),
    );
  }

  @Patch('areas/:id')
  async updateArea(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(areaUpsertRequestSchema.partial(), raw);
    if (!(await this.prisma.area.findUnique({ where: { id } }))) throw fail('NOT_FOUND');
    const data: Prisma.AreaUncheckedUpdateInput = {
      ...(b.name !== undefined ? { name: b.name } : {}),
      ...(b.nameBn !== undefined ? { nameBn: b.nameBn } : {}),
      ...(b.pinCode !== undefined ? { pinCode: b.pinCode } : {}),
      ...(b.zoneId !== undefined ? { zoneId: b.zoneId } : {}),
      ...(b.centroid ? { centroidLat: b.centroid.lat, centroidLng: b.centroid.lng } : {}),
      ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
    };
    return this.areaView(await this.write(a.id, 'AREA_UPDATE', 'Area', (tx) => tx.area.update({ where: { id }, data })));
  }

  // ------------------------------------------------------------------ service templates, feedback tags

  private templateView = (r: { id: string; code: string; salonType: 'MALE' | 'FEMALE' | 'UNISEX'; name: string; nameBn: string | null; nameHi: string | null; durationMin: number; queueable: boolean }) => ({
    id: r.id,
    code: r.code,
    salonType: r.salonType,
    name: r.name,
    nameBn: r.nameBn,
    nameHi: r.nameHi,
    durationMin: r.durationMin,
    queueable: r.queueable,
  });

  @Get('service-templates')
  async templates() {
    return { items: (await this.prisma.serviceTemplate.findMany({ orderBy: [{ salonType: 'asc' }, { sortOrder: 'asc' }] })).map(this.templateView) };
  }

  @Post('service-templates')
  @HttpCode(200)
  async createTemplate(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(serviceTemplateUpsertRequestSchema, raw);
    return this.templateView(await this.write(a.id, 'SERVICE_TEMPLATE_CREATE', 'ServiceTemplate', (tx) => tx.serviceTemplate.create({ data: b })));
  }

  @Patch('service-templates/:id')
  async updateTemplate(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(serviceTemplateUpsertRequestSchema.partial(), raw);
    if (!(await this.prisma.serviceTemplate.findUnique({ where: { id } }))) throw fail('NOT_FOUND');
    return this.templateView(await this.write(a.id, 'SERVICE_TEMPLATE_UPDATE', 'ServiceTemplate', (tx) => tx.serviceTemplate.update({ where: { id }, data: b })));
  }

  private tagView = (r: { id: string; code: string; salonType: 'MALE' | 'FEMALE' | 'UNISEX' | null; label: string; labelBn: string | null; labelHi: string | null }) => ({
    id: r.id,
    code: r.code,
    salonType: r.salonType,
    label: r.label,
    labelBn: r.labelBn,
    labelHi: r.labelHi,
  });

  @Get('feedback-tags')
  async tags() {
    return { items: (await this.prisma.feedbackTag.findMany({ orderBy: { code: 'asc' } })).map(this.tagView) };
  }

  @Post('feedback-tags')
  @HttpCode(200)
  async createTag(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(feedbackTagUpsertRequestSchema, raw);
    return this.tagView(await this.write(a.id, 'FEEDBACK_TAG_CREATE', 'FeedbackTag', (tx) => tx.feedbackTag.create({ data: b })));
  }

  @Patch('feedback-tags/:id')
  async updateTag(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(feedbackTagUpsertRequestSchema.partial(), raw);
    if (!(await this.prisma.feedbackTag.findUnique({ where: { id } }))) throw fail('NOT_FOUND');
    return this.tagView(await this.write(a.id, 'FEEDBACK_TAG_UPDATE', 'FeedbackTag', (tx) => tx.feedbackTag.update({ where: { id }, data: b })));
  }

  /** Read-only: texts come from code (shared i18n); DLT / WhatsApp ids from NotificationTemplate rows. */
  @Get('notification-templates')
  async notificationTemplates() {
    const ids = await this.prisma.notificationTemplate.findMany();
    const idOf = (code: string, channel: string, language: string) => ids.find((r) => r.code === code && r.channel === channel && r.language === language);
    const out: { code: string; channel: 'PUSH' | 'WHATSAPP' | 'SMS'; language: (typeof LANGUAGES)[number]; text: string; dltTemplateId: string | null; whatsappTemplateName: string | null }[] = [];
    for (const lang of LANGUAGES) {
      const b = BUNDLES[lang] as Record<string, string>;
      for (const t of PUSH_TYPES) out.push({ code: t, channel: 'PUSH', language: lang, text: `${b[`notif.${t}.title`]} — ${b[`notif.${t}.body`]}`, dltTemplateId: null, whatsappTemplateName: null });
      for (const [code, key] of [['OTP', 'wa.otp'], ['TURN_FALLBACK', 'wa.turnFallback']] as const) {
        const r = idOf(code, 'WHATSAPP', lang);
        out.push({ code, channel: 'WHATSAPP', language: lang, text: b[key], dltTemplateId: null, whatsappTemplateName: r?.whatsappTemplateName ?? null });
      }
    }
    for (const [code, text] of Object.entries(SMS_TEMPLATES)) {
      const r = idOf(code, 'SMS', 'en');
      out.push({ code, channel: 'SMS', language: 'en', text, dltTemplateId: r?.dltTemplateId ?? null, whatsappTemplateName: null });
    }
    return { items: out };
  }

  // ------------------------------------------------------------------ config (ADM-02)

  @Get('config/catalogue')
  catalogue(@Query('all') all?: string) {
    return this.configWrite.catalogue(all === '1' || all === 'true');
  }

  @Get('config/global')
  global(@Query('all') all?: string) {
    return this.configWrite.effective('GLOBAL', null, all === '1' || all === 'true');
  }

  @Put('config/global/:key')
  writeGlobal(@CurrentUser() a: Principal, @Param('key') key: string, @Body() raw: unknown) {
    const b = parse(configWriteRequestSchema, raw);
    return this.configWrite.adminWrite('GLOBAL', null, key, b.value, b.locked, b.note, a.id);
  }

  @Delete('config/global/:key')
  deleteGlobal(@CurrentUser() a: Principal, @Param('key') key: string, @Body() raw: unknown) {
    const b = parse(configDeleteRequestSchema, raw);
    return this.configWrite.adminDelete('GLOBAL', null, key, b.note, a.id);
  }

  @Get('config/history')
  history(@Query() raw: unknown) {
    return this.configWrite.history(parse(configHistoryQuerySchema, raw));
  }

  @Post('config/history/:changeId/revert')
  @HttpCode(200)
  revert(@CurrentUser() a: Principal, @Param('changeId') changeId: string, @Body() raw: unknown) {
    const b = parse(configDeleteRequestSchema, raw);
    return this.configWrite.revert(changeId, b.note, a.id);
  }

  @Get('config/salons/:salonId')
  salonConfig(@Param('salonId') salonId: string, @Query('all') all?: string) {
    return this.configWrite.effective('SALON', salonId, all === '1' || all === 'true');
  }

  @Put('config/salons/:salonId/:key')
  writeSalon(@CurrentUser() a: Principal, @Param('salonId') salonId: string, @Param('key') key: string, @Body() raw: unknown) {
    const b = parse(configWriteRequestSchema, raw);
    return this.configWrite.adminWrite('SALON', salonId, key, b.value, b.locked, b.note, a.id);
  }

  @Delete('config/salons/:salonId/:key')
  deleteSalon(@CurrentUser() a: Principal, @Param('salonId') salonId: string, @Param('key') key: string, @Body() raw: unknown) {
    const b = parse(configDeleteRequestSchema, raw);
    return this.configWrite.adminDelete('SALON', salonId, key, b.note, a.id);
  }

  // ------------------------------------------------------------------ audit, admin users (ADM-08)

  @Get('audit')
  async auditList(@Query() raw: unknown) {
    const q = parse(auditQuerySchema, raw);
    const where: Prisma.AuditLogWhereInput = { ...(q.actorId ? { actorId: q.actorId } : {}), ...(q.action ? { action: q.action } : {}), ...(q.targetId ? { targetId: q.targetId } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return {
      items: rows.map((r) => ({ id: r.id, actorType: r.actorType, actorId: r.actorId, action: r.action, targetType: r.targetType, targetId: r.targetId, fieldHashes: (r.fieldHashes as Record<string, string>) ?? {}, at: r.at.getTime() })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  private staffView(u: { id: string; email: string; role: 'SUPER_ADMIN' | 'AGENT'; capabilities: 'COMPLIANCE_READER'[]; active: boolean; lastLoginAt: Date | null; createdAt: Date; passwordHash: string }) {
    return { id: u.id, email: u.email, role: u.role, capabilities: u.capabilities, active: u.active, setupPending: u.passwordHash === '', lastLoginAt: u.lastLoginAt ? u.lastLoginAt.getTime() : null, createdAt: u.createdAt.getTime() };
  }

  @Get('admin-users')
  async staff() {
    const rows = await this.prisma.adminUser.findMany({ orderBy: { createdAt: 'asc' } });
    return { items: rows.map((r) => this.staffView(r)) };
  }

  /**
   * ADM-08. A new staff account has no password or TOTP yet. The response carries a one-time
   * `setupToken` (72 h) that the creating admin hands over; the new user enrols with
   * POST /admin/auth/setup/start, then POST /admin/auth/setup.
   */
  @Post('admin-users')
  @HttpCode(200)
  async createAdmin(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(adminUserCreateRequestSchema, raw);
    if (b.role !== 'SUPER_ADMIN' && b.capabilities.includes('COMPLIANCE_READER')) throw fail('VALIDATION_FAILED', { path: 'capabilities', issue: 'COMPLIANCE_READER is for SUPER_ADMIN accounts only' });
    if (b.capabilities.includes('COMPLIANCE_READER') && (await this.prisma.adminUser.count({ where: { capabilities: { has: 'COMPLIANCE_READER' }, active: true } })) >= 2) {
      throw fail('VALIDATION_FAILED', { path: 'capabilities', issue: 'At most 2 compliance readers (D-01)' });
    }
    const created = await this.write(a.id, 'ADMIN_USER_CREATE', 'AdminUser', (tx) =>
      tx.adminUser.create({ data: { email: b.email.toLowerCase(), role: b.role, capabilities: b.capabilities, passwordHash: '', totpSecretEnc: null } }),
    );
    return { ...this.staffView(created), ...adminSetupToken(created.id) };
  }

  /** Lost password or authenticator: back to "setup pending" with a new setup token (sessions revoked). */
  @Post('admin-users/:id/setup-token')
  @HttpCode(200)
  async resetSetup(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    if (!(await this.prisma.adminUser.findUnique({ where: { id } }))) throw fail('NOT_FOUND');
    const u = await this.prisma.$transaction(async (tx) => {
      await tx.adminSession.updateMany({ where: { adminId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      const u = await tx.adminUser.update({ where: { id }, data: { passwordHash: '', totpSecretEnc: null, active: true } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'ADMIN_USER_SETUP_RESET', targetType: 'AdminUser', targetId: id, meta: { note: b.note } });
      return u;
    });
    return { ...this.staffView(u), ...adminSetupToken(u.id) };
  }

  @Post('admin-users/:id/deactivate')
  @HttpCode(200)
  async deactivate(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    if (id === a.id) throw fail('FORBIDDEN', { reason: 'SELF' });
    if (!(await this.prisma.adminUser.findUnique({ where: { id } }))) throw fail('NOT_FOUND');
    const u = await this.prisma.$transaction(async (tx) => {
      await tx.adminSession.updateMany({ where: { adminId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      const u = await tx.adminUser.update({ where: { id }, data: { active: false } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'ADMIN_USER_DEACTIVATE', targetType: 'AdminUser', targetId: id, meta: { note: b.note } });
      return u;
    });
    return this.staffView(u);
  }

  // ------------------------------------------------------------------ sealed compliance log (ADM-09)

  private requireReader(a: Principal) {
    if (!a.caps.includes('COMPLIANCE_READER')) throw fail('FORBIDDEN');
  }

  private complianceView(r: { id: string; externalRef: string; purpose: string; note: string; status: string; createdById: string; approvedById: string | null; createdAt: Date }) {
    return { id: r.id, externalRef: r.externalRef, purpose: r.purpose, note: r.note, status: r.status, createdById: r.createdById, approvedById: r.approvedById, createdAt: r.createdAt.getTime() };
  }

  /** For approvers: every request, newest first (COMPLIANCE_READER only). */
  @Get('compliance/requests')
  async complianceRequests(@CurrentUser() a: Principal) {
    this.requireReader(a);
    const rows = await this.prisma.complianceRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return { items: rows.map((r) => this.complianceView(r)) };
  }

  @Post('compliance/requests')
  @HttpCode(200)
  async createCompliance(@CurrentUser() a: Principal, @Body() raw: unknown) {
    this.requireReader(a);
    const b = parse(complianceRequestCreateSchema, raw);
    const r = await this.write(a.id, 'COMPLIANCE_REQUEST_CREATE', 'ComplianceRequest', (tx) => tx.complianceRequest.create({ data: { ...b, createdById: a.id } }));
    return this.complianceView(r);
  }

  /** Two-person rule: the other COMPLIANCE_READER approves. */
  @Post('compliance/requests/:id/approve')
  @HttpCode(200)
  async approveCompliance(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    this.requireReader(a);
    const b = parse(adminNoteRequestSchema, raw);
    const r = await this.prisma.complianceRequest.findUnique({ where: { id } });
    if (!r) throw fail('NOT_FOUND');
    if (r.createdById === a.id) throw fail('FORBIDDEN', { reason: 'SAME_PERSON' });
    if (r.status !== 'PENDING') throw fail('INVALID_TRANSITION', { from: r.status, command: 'APPROVE' });
    const u = await this.write(a.id, 'COMPLIANCE_REQUEST_APPROVE', 'ComplianceRequest', (tx) =>
      tx.complianceRequest.update({ where: { id }, data: { status: 'APPROVED', approvedById: a.id, decidedAt: new Date(), note: `${r.note}\n— ${b.note}` } }),
    );
    return this.complianceView(u);
  }

  /** Every read is audited; a read without an APPROVED request is refused and alerted. */
  @Get('compliance/records')
  async records(@CurrentUser() a: Principal, @Query() raw: unknown) {
    this.requireReader(a);
    const q = parse(sealedRecordQuerySchema, raw);
    const req = await this.prisma.complianceRequest.findUnique({ where: { id: q.requestId } });
    if (!req || req.status !== 'APPROVED') {
      this.log.error(`ALERT sealed-log read refused for admin ${a.id} (request ${q.requestId})`);
      await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'COMPLIANCE_READ_REFUSED', targetType: 'ComplianceRequest', targetId: q.requestId });
      throw fail('COMPLIANCE_REQUEST_REQUIRED');
    }
    const rows = await this.prisma.sealedRecord.findMany({
      where: { ...(q.subjectHash ? { subjectHash: q.subjectHash } : {}), ...(q.kind ? { kind: q.kind } : {}) },
      orderBy: { processedAt: 'desc' },
      take: 200,
    });
    await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'COMPLIANCE_READ', targetType: 'ComplianceRequest', targetId: req.id, meta: { records: rows.length, kind: q.kind ?? null } });
    return { items: rows.map((r) => ({ id: r.id, kind: r.kind, subjectHash: r.subjectHash, payload: this.sealed.decrypt(r.payloadEnc), processedAt: r.processedAt.getTime(), eraseAt: r.eraseAt.getTime() })) };
  }
}
