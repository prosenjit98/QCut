import { Injectable, Logger } from '@nestjs/common';
import type { AdminUser, OtpChallenge, OtpPurpose, User } from '@prisma/client';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import {
  ConfigValues,
  allowedSignupRole,
  checkOtpSend,
  maxDevices,
  otpChannelOrder,
  otpSmsText,
  roleBindingUntil,
  translate,
} from '@qcut/shared';
import type { MeUser, Platform, UserRole } from '@qcut/shared';
import jwt from 'jsonwebtoken';
import { createHmac } from 'node:crypto';
import { signAccessToken } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { aesDecrypt, aesEncrypt, newTotpSecret, piiHash, randomDigits, randomToken, sha256, verifyTotp, totpCode } from '../../common/crypto';
import { fail } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { config } from '../../config';
import { SmsService, WhatsAppService } from '../notifications/adapters';
import { RealtimeService } from '../realtime/realtime.gateway';

const MIN = 60_000;
const DAY = 86_400_000;

export interface DeviceInput {
  deviceId: string;
  platform: Platform;
  name?: string;
  appVersion?: string;
}

export const refreshHash = (token: string) => createHmac('sha256', config.jwtRefreshSecret).update(token).digest('hex');
export const hashPassword = (p: string) => argonHash(p);

export function meView(u: User & { salon?: { id: string; ownerPinHash: string | null } | null }): MeUser {
  return {
    id: u.id,
    role: u.role,
    displayName: u.displayName,
    language: (['bn', 'en', 'hi'].includes(u.language) ? u.language : 'bn') as MeUser['language'],
    status: u.status,
    fallbackChannel: u.fallbackChannel,
    consentVersion: u.consentVersion,
    ageConfirmedAt: u.ageConfirmedAt ? u.ageConfirmedAt.getTime() : null,
    salonId: u.salon?.id ?? null,
    ownerPinSet: !!u.salon?.ownerPinHash,
    phone: u.phone,
  };
}

/** Phone + OTP for app users (AUTH-02), signup with the permanent role (AUTH-03, L2), admin 2FA (ADM-08). */
@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');
  private readonly adminAttempts = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly sms: SmsService,
    private readonly wa: WhatsAppService,
    private readonly realtime: RealtimeService,
  ) {}

  private globalCfg(): Promise<ConfigValues> {
    return this.cfg.forSalon(null);
  }

  // ------------------------------------------------------------------ OTP

  async sendOtp(phone: string, purpose: OtpPurpose, appHash: string | undefined, ip: string) {
    const cfg = await this.globalCfg();
    const now = Date.now();
    const phoneHash = piiHash(phone);
    const ipHash = piiHash(ip);
    const recent = await this.prisma.otpSend.findMany({ where: { phoneHash, at: { gt: new Date(now - cfg['otp.send_window_min'] * MIN) } }, select: { at: true } });
    const chk = checkOtpSend(recent.map((r) => r.at.getTime()), now, cfg);
    if (!chk.allowed) throw fail(chk.reason as 'OTP_TOO_SOON' | 'OTP_LIMIT', { retryAt: chk.retryAt });
    const hourAgo = new Date(now - 60 * MIN);
    if ((await this.prisma.otpSend.count({ where: { ipHash, at: { gt: hourAgo } } })) >= cfg['otp.ip_hourly_cap']) {
      this.log.error(`ALERT otp.ip_hourly_cap reached (ip ${ipHash.slice(0, 8)})`);
      throw fail('RATE_LIMITED');
    }
    if ((await this.prisma.otpSend.count({ where: { at: { gt: hourAgo } } })) >= cfg['otp.global_hourly_cap']) {
      this.log.error('ALERT otp.global_hourly_cap reached');
      throw fail('OTP_CAP_REACHED');
    }
    // The channel that last worked for this NUMBER (send log), never account data: the response is
    // identical whether or not an account exists (no account enumeration).
    const user = await this.prisma.user.findUnique({ where: { phone }, select: { language: true } });
    const lastOk = await this.prisma.otpSend.findFirst({ where: { phoneHash, delivered: true }, orderBy: { at: 'desc' }, select: { channel: true } });
    const order = otpChannelOrder(lastOk?.channel ?? null);
    const code = randomDigits(6);
    const challenge = await this.prisma.otpChallenge.create({
      data: { phone, purpose, channel: order[0], codeHash: sha256(`${phone}:${code}`), expiresAt: new Date(now + cfg['otp.ttl_min'] * MIN) },
    });
    const lang = user?.language ?? 'en';
    const smsText = otpSmsText(code, appHash ?? (config.smsRetrieverAppHash || undefined));
    const sendOn = async (ch: 'WHATSAPP' | 'SMS') =>
      ch === 'WHATSAPP' ? this.wa.send(phone, 'otp', lang, [code], translate(lang, 'wa.otp', { code })) : this.sms.send(phone, smsText);
    let channel = order[0];
    let r = await sendOn(channel);
    if (!r.delivered) {
      channel = order[1];
      r = await sendOn(channel);
    }
    const sent = await this.prisma.otpSend.create({
      data: { challengeId: challenge.id, phoneHash, ipHash, channel, delivered: r.delivered && r.providerRef === 'console' ? true : r.delivered ? null : false, costPaise: r.costPaise ?? null },
    });
    if (channel !== challenge.channel) await this.prisma.otpChallenge.update({ where: { id: challenge.id }, data: { channel } });
    // AUTH-02: WhatsApp first; SMS if not delivered within otp.whatsapp_to_sms_sec (receipts update `delivered`).
    if (channel === 'WHATSAPP' && sent.delivered !== true) {
      setTimeout(() => {
        void (async () => {
          const s = await this.prisma.otpSend.findUnique({ where: { id: sent.id } });
          const c = await this.prisma.otpChallenge.findUnique({ where: { id: challenge.id } });
          if (s && s.delivered !== true && c && !c.consumedAt) {
            const fb = await this.sms.send(phone, smsText);
            await this.prisma.otpSend.create({ data: { challengeId: challenge.id, phoneHash, ipHash, channel: 'SMS', delivered: fb.delivered, costPaise: fb.costPaise ?? null } });
          }
        })().catch((e) => this.log.warn(`OTP SMS fallback failed: ${String(e)}`));
      }, cfg['otp.whatsapp_to_sms_sec'] * 1000).unref();
    }
    if (config.otpDevEcho) this.log.log(`[dev] OTP ${code} (${purpose}) for …${phone.slice(-4)}`);
    return {
      challengeId: challenge.id,
      channel,
      expiresAt: challenge.expiresAt.getTime(),
      resendAfterSec: cfg['otp.resend_min_sec'],
      sendsLeft: chk.sendsLeft,
      ...(config.otpDevEcho ? { devOtp: code } : {}),
    };
  }

  /** Check a challenge without consuming it. */
  async checkChallenge(challengeId: string, code: string, purpose: OtpPurpose, phone?: string): Promise<OtpChallenge> {
    const cfg = await this.globalCfg();
    const c = await this.prisma.otpChallenge.findUnique({ where: { id: challengeId } });
    if (!c || c.consumedAt || c.purpose !== purpose || (phone && c.phone !== phone)) throw fail('OTP_INVALID');
    if (c.expiresAt.getTime() < Date.now()) throw fail('OTP_EXPIRED');
    if (c.attempts >= cfg['otp.max_attempts']) throw fail('OTP_TOO_MANY_ATTEMPTS');
    if (sha256(`${c.phone}:${code}`) !== c.codeHash) {
      await this.prisma.otpChallenge.update({ where: { id: c.id }, data: { attempts: { increment: 1 } } });
      throw fail(c.attempts + 1 >= cfg['otp.max_attempts'] ? 'OTP_TOO_MANY_ATTEMPTS' : 'OTP_INVALID');
    }
    return c;
  }

  async consume(c: OtpChallenge) {
    const r = await this.prisma.otpChallenge.updateMany({ where: { id: c.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (!r.count) throw fail('OTP_INVALID');
  }

  /** Check + consume in one step (PIN reset, deletion request). */
  async useChallenge(challengeId: string, code: string, purpose: OtpPurpose, phone?: string) {
    const c = await this.checkChallenge(challengeId, code, purpose, phone);
    await this.consume(c);
    return c;
  }

  async verifyOtp(challengeId: string, code: string, device: DeviceInput, signOutOtherDevices: boolean) {
    const c = await this.checkChallenge(challengeId, code, 'LOGIN');
    const user = await this.prisma.user.findUnique({ where: { phone: c.phone }, include: { salon: { select: { id: true, ownerPinHash: true } } } });
    if (user) {
      if (user.status === 'BLOCKED') throw fail('ACCOUNT_BLOCKED');
      await this.checkDeviceLimit(user, device.deviceId, signOutOtherDevices);
      await this.consume(c);
      await this.prisma.user.update({ where: { id: user.id }, data: { lastOtpChannel: c.channel } });
      return { status: 'SIGNED_IN' as const, ...(await this.issue(user, device)) };
    }
    await this.consume(c);
    const binding = await this.prisma.roleBinding.findUnique({ where: { phoneHash: piiHash(c.phone) } });
    const signupToken = jwt.sign({ typ: 'signup', phone: c.phone, device }, config.jwtSignupSecret, { expiresIn: '30m' });
    return { status: 'NEEDS_SIGNUP' as const, signupToken, boundRole: binding && binding.until.getTime() > Date.now() ? binding.role : null };
  }

  /** AUTH-02 device limits (owner 2, customer 1). `signOutOtherDevices` revokes the oldest sessions. */
  private async checkDeviceLimit(user: User, deviceId: string, signOutOthers: boolean) {
    const cfg = await this.globalCfg();
    const max = maxDevices(user.role, cfg);
    const others = await this.prisma.device.findMany({
      where: { userId: user.id, revokedAt: null, deviceId: { not: deviceId }, refreshExpiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'asc' },
    });
    if (others.length < max) return;
    if (!signOutOthers) throw fail('DEVICE_LIMIT', { max });
    for (const d of others.slice(0, others.length - max + 1)) await this.revokeDevice(user.id, d.id);
  }

  async revokeDevice(userId: string, deviceRowId: string) {
    await this.prisma.device.update({ where: { id: deviceRowId }, data: { revokedAt: new Date(), refreshTokenHash: null, pushToken: null } });
    this.realtime.revokeSession(userId, deviceRowId);
  }

  async signup(b: { signupToken: string; role: UserRole; language: string; displayName?: string; consentVersion: string; ageConfirmed?: boolean; fallbackChannel: 'WHATSAPP' | 'SMS' | 'NONE' }) {
    let claims: { typ: string; phone: string; device: DeviceInput };
    try {
      claims = jwt.verify(b.signupToken, config.jwtSignupSecret) as typeof claims;
      if (claims.typ !== 'signup') throw new Error('typ');
    } catch {
      throw fail('SIGNUP_TOKEN_INVALID');
    }
    const now = Date.now();
    if (await this.prisma.user.findUnique({ where: { phone: claims.phone } })) throw fail('ROLE_ALREADY_SET');
    const binding = await this.prisma.roleBinding.findUnique({ where: { phoneHash: piiHash(claims.phone) } });
    if (!allowedSignupRole(b.role, binding ? { role: binding.role, until: binding.until.getTime() } : null, now)) throw fail('ROLE_BOUND', { role: binding!.role });
    const user = await this.prisma.user.create({
      data: {
        phone: claims.phone,
        role: b.role,
        language: b.language,
        displayName: b.displayName ?? null,
        consentVersion: b.consentVersion,
        consentAt: new Date(now),
        ageConfirmedAt: b.role === 'CUSTOMER' && b.ageConfirmed ? new Date(now) : null,
        fallbackChannel: b.role === 'CUSTOMER' ? b.fallbackChannel : 'NONE',
      },
      include: { salon: { select: { id: true, ownerPinHash: true } } },
    });
    return this.issue(user, claims.device);
  }

  private async issue(user: User & { salon?: { id: string; ownerPinHash: string | null } | null }, device: DeviceInput) {
    const refreshToken = randomToken();
    const d = await this.prisma.device.upsert({
      where: { userId_deviceId: { userId: user.id, deviceId: device.deviceId } },
      create: {
        userId: user.id,
        deviceId: device.deviceId,
        platform: device.platform,
        name: device.name ?? null,
        appVersion: device.appVersion ?? null,
        refreshTokenHash: refreshHash(refreshToken),
        refreshExpiresAt: new Date(Date.now() + config.refreshIdleDays * DAY),
      },
      update: {
        platform: device.platform,
        name: device.name ?? null,
        appVersion: device.appVersion ?? null,
        revokedAt: null,
        refreshTokenHash: refreshHash(refreshToken),
        refreshExpiresAt: new Date(Date.now() + config.refreshIdleDays * DAY),
        lastSeenAt: new Date(),
      },
    });
    const accessToken = signAccessToken({ sub: user.id, role: user.role, sid: d.id, ...(user.salon?.id ? { salonId: user.salon.id } : {}) });
    return { tokens: { accessToken, refreshToken, expiresIn: config.accessTtlSeconds }, user: meView(user) };
  }

  async refresh(refreshToken: string, deviceId: string) {
    const d = await this.prisma.device.findFirst({ where: { refreshTokenHash: refreshHash(refreshToken), deviceId }, include: { user: { include: { salon: { select: { id: true, ownerPinHash: true } } } } } });
    if (!d || d.revokedAt) throw fail('UNAUTHENTICATED');
    if (!d.refreshExpiresAt || d.refreshExpiresAt.getTime() < Date.now()) throw fail('TOKEN_EXPIRED');
    if (d.user.status === 'BLOCKED') throw fail('ACCOUNT_BLOCKED');
    if (d.user.status !== 'ACTIVE') throw fail('UNAUTHENTICATED');
    const next = randomToken();
    const r = await this.prisma.device.updateMany({
      where: { id: d.id, refreshTokenHash: d.refreshTokenHash },
      data: { refreshTokenHash: refreshHash(next), refreshExpiresAt: new Date(Date.now() + config.refreshIdleDays * DAY), lastSeenAt: new Date() },
    });
    if (!r.count) throw fail('UNAUTHENTICATED');
    const accessToken = signAccessToken({ sub: d.userId, role: d.user.role, sid: d.id, ...(d.user.salon?.id ? { salonId: d.user.salon.id } : {}) });
    return { accessToken, refreshToken: next, expiresIn: config.accessTtlSeconds };
  }

  async logout(userId: string, deviceId: string) {
    const d = await this.prisma.device.findUnique({ where: { userId_deviceId: { userId, deviceId } } });
    if (d && !d.revokedAt) await this.prisma.device.update({ where: { id: d.id }, data: { revokedAt: new Date(), refreshTokenHash: null, pushToken: null } });
  }

  // ------------------------------------------------------------------ admins (ADM-08)

  private rateLimitAdmin(key: string) {
    const now = Date.now();
    const list = (this.adminAttempts.get(key) ?? []).filter((t) => t > now - 15 * MIN);
    if (list.length >= 10) throw fail('RATE_LIMITED');
    list.push(now);
    this.adminAttempts.set(key, list);
  }

  async adminLogin(email: string, password: string, ip: string) {
    this.rateLimitAdmin(`${email.toLowerCase()}|${ip}`);
    const admin = await this.prisma.adminUser.findUnique({ where: { email: email.toLowerCase() } });
    const ok = admin && admin.active ? await argonVerify(admin.passwordHash, password).catch(() => false) : false;
    if (!admin || !ok) throw fail('UNAUTHENTICATED');
    const challengeToken = jwt.sign({ typ: 'admin-challenge', sub: admin.id }, config.jwtSignupSecret, { expiresIn: '5m' });
    const secret = this.totpSecret(admin);
    return { challengeToken, ...(config.otpDevEcho && secret ? { devTotp: totpCode(secret) } : {}) };
  }

  private totpSecret(a: AdminUser): string | null {
    if (!a.totpSecretEnc) return null;
    try {
      return aesDecrypt(Buffer.from(a.totpSecretEnc, 'base64'), 'totp').toString('utf8');
    } catch {
      return null;
    }
  }

  async adminTotp(challengeToken: string, code: string) {
    let sub: string;
    try {
      const c = jwt.verify(challengeToken, config.jwtSignupSecret) as { typ: string; sub: string };
      if (c.typ !== 'admin-challenge') throw new Error('typ');
      sub = c.sub;
    } catch {
      throw fail('TOTP_INVALID');
    }
    const admin = await this.prisma.adminUser.findUnique({ where: { id: sub } });
    const secret = admin ? this.totpSecret(admin) : null;
    if (!admin || !admin.active || !secret || !verifyTotp(secret, code)) throw fail('TOTP_INVALID');
    const refreshToken = randomToken();
    const s = await this.prisma.adminSession.create({
      data: { adminId: admin.id, refreshTokenHash: refreshHash(refreshToken), expiresAt: new Date(Date.now() + config.adminIdleMinutes * MIN) },
    });
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    const accessToken = signAccessToken({ sub: admin.id, role: admin.role, sid: s.id, caps: admin.capabilities });
    return { tokens: { accessToken, refreshToken, expiresIn: config.accessTtlSeconds }, admin: adminMe(admin) };
  }

  async adminRefresh(refreshToken: string) {
    const s = await this.prisma.adminSession.findFirst({ where: { refreshTokenHash: refreshHash(refreshToken) }, include: { admin: true } });
    if (!s || s.revokedAt || !s.admin.active) throw fail('UNAUTHENTICATED');
    if (Date.now() - s.lastSeenAt.getTime() > config.adminIdleMinutes * MIN) throw fail('UNAUTHENTICATED');
    const next = randomToken();
    await this.prisma.adminSession.update({ where: { id: s.id }, data: { refreshTokenHash: refreshHash(next), lastSeenAt: new Date(), expiresAt: new Date(Date.now() + config.adminIdleMinutes * MIN) } });
    const accessToken = signAccessToken({ sub: s.adminId, role: s.admin.role, sid: s.id, caps: s.admin.capabilities });
    return { accessToken, refreshToken: next, expiresIn: config.accessTtlSeconds };
  }

  private async setupAdmin(setupToken: string): Promise<AdminUser> {
    let sub: string;
    try {
      const c = jwt.verify(setupToken, config.jwtSignupSecret) as { typ: string; sub: string };
      if (c.typ !== 'admin-setup') throw new Error('typ');
      sub = c.sub;
    } catch {
      throw fail('UNAUTHENTICATED');
    }
    const admin = await this.prisma.adminUser.findUnique({ where: { id: sub } });
    if (!admin || !admin.active || admin.passwordHash !== '') throw fail('UNAUTHENTICATED');
    return admin;
  }

  /** Enrolment step 1: a fresh TOTP secret for the authenticator app (dev: also `devTotp`). */
  async adminSetupStart(setupToken: string) {
    const admin = await this.setupAdmin(setupToken);
    const secret = newTotpSecret();
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { totpSecretEnc: aesEncrypt(secret, 'totp').toString('base64') } });
    return {
      email: admin.email,
      totpSecret: secret,
      otpauthUrl: `otpauth://totp/QCut:${encodeURIComponent(admin.email)}?secret=${secret}&issuer=QCut`,
      ...(config.otpDevEcho ? { devTotp: totpCode(secret) } : {}),
    };
  }

  /** Enrolment step 2: set the password and prove the authenticator works; returns adminAuthResult. */
  async adminSetup(setupToken: string, password: string, code: string) {
    const admin = await this.setupAdmin(setupToken);
    const secret = this.totpSecret(admin);
    if (!secret) throw fail('VALIDATION_FAILED', { path: 'setupToken', issue: 'Call /admin/auth/setup/start first' });
    if (!verifyTotp(secret, code)) throw fail('TOTP_INVALID');
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash: await hashPassword(password) } });
    const challengeToken = jwt.sign({ typ: 'admin-challenge', sub: admin.id }, config.jwtSignupSecret, { expiresIn: '5m' });
    return this.adminTotp(challengeToken, code);
  }

  async adminLogout(sessionId: string) {
    await this.prisma.adminSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
  }
}

/** One-time staff enrolment token (72 h), valid only while the account has no password. */
export function adminSetupToken(adminId: string) {
  const ttl = 72 * 3600;
  return { setupToken: jwt.sign({ typ: 'admin-setup', sub: adminId }, config.jwtSignupSecret, { expiresIn: ttl }), setupExpiresAt: Date.now() + ttl * 1000 };
}

export function adminMe(a: AdminUser) {
  return { id: a.id, email: a.email, role: a.role, capabilities: a.capabilities };
}
