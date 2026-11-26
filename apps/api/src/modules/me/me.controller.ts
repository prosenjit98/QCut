import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { clientConfig, deleteAccountRequestSchema, publicDeletionRequestSchema, pushTokenRequestSchema, updateMeRequestSchema } from '@qcut/shared';
import type { Request } from 'express';
import { CurrentUser, Principal, Public, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { piiHash } from '../../common/crypto';
import { fail, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { requirePin } from '../../common/request';
import { config } from '../../config';
import { AuthService, meView } from '../auth/auth.service';
import { AccountService } from './account.service';

@Controller()
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly account: AccountService,
    private readonly auth: AuthService,
  ) {}

  private async me(id: string) {
    return meView(await this.prisma.user.findUniqueOrThrow({ where: { id }, include: { salon: { select: { id: true, ownerPinHash: true } } } }));
  }

  @Roles('CUSTOMER', 'OWNER')
  @Get('me')
  get(@CurrentUser() u: Principal) {
    return this.me(u.id);
  }

  @Roles('CUSTOMER', 'OWNER')
  @Patch('me')
  async update(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(updateMeRequestSchema, raw);
    await this.prisma.user.update({
      where: { id: u.id },
      data: {
        ...(b.displayName !== undefined ? { displayName: b.displayName } : {}),
        ...(b.language ? { language: b.language } : {}),
        ...(b.fallbackChannel && u.role === 'CUSTOMER' ? { fallbackChannel: b.fallbackChannel } : {}),
      },
    });
    return this.me(u.id);
  }

  @Roles('CUSTOMER', 'OWNER')
  @Put('me/push-token')
  async pushToken(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(pushTokenRequestSchema, raw);
    const r = await this.prisma.device.updateMany({ where: { userId: u.id, deviceId: b.deviceId, revokedAt: null }, data: { pushToken: b.pushToken } });
    if (!r.count) throw fail('NOT_FOUND');
    // A push token belongs to one device: drop it from any other row.
    await this.prisma.device.updateMany({ where: { pushToken: b.pushToken, NOT: { userId: u.id, deviceId: b.deviceId } }, data: { pushToken: null } });
    return { ok: true };
  }

  @Roles('CUSTOMER', 'OWNER')
  @Delete('me')
  async remove(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(deleteAccountRequestSchema, raw);
    if (u.role === 'OWNER' && u.salonId) requirePin(req, u, b.pinToken);
    await this.account.deleteAccount(u.id, 'APP');
    return { ok: true };
  }

  @Roles('CUSTOMER')
  @Get('me/misses')
  misses(@CurrentUser() u: Principal) {
    return this.account.missSummary(u.id);
  }

  /** Google Play web deletion form (AUTH-04): OTP purpose DELETION_REQUEST on the account's phone. */
  @Public()
  @Post('public/deletion-requests')
  @HttpCode(200)
  async publicDeletion(@Body() raw: unknown) {
    const b = parse(publicDeletionRequestSchema, raw);
    const c = await this.auth.useChallenge(b.challengeId, b.code, 'DELETION_REQUEST');
    const user = await this.prisma.user.findUnique({ where: { phone: c.phone } });
    // No account for this number: the same success shape, so the form never reveals whether one exists.
    if (!user) {
      await this.prisma.deletionRequest.create({ data: { phoneHash: piiHash(c.phone), source: 'WEB', reason: b.reason ?? null, status: 'DONE', processedAt: new Date() } });
      return { ok: true };
    }
    // Blocked right now (in the chair, or the owner's queue is open): 409 DELETE_BLOCKED_SERVING /
    // DELETE_BLOCKED_QUEUE_OPEN. Only the verified holder of the number sees this; try again later.
    await this.account.deleteAccount(user.id, 'WEB', b.reason);
    return { ok: true };
  }

  @Public()
  @Get('config/client')
  async clientConfig(@Query('salonId') salonId?: string) {
    const values = await this.cfg.forSalon(salonId || null);
    return { values: clientConfig(values), serverTime: Date.now(), version: await this.cfg.version() };
  }

  @Public()
  @Get('health')
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true, version: config.version, serverTime: Date.now() };
  }
}
