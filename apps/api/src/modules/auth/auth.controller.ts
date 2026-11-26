import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import {
  adminLoginRequestSchema,
  adminTotpRequestSchema,
  logoutRequestSchema,
  otpSendRequestSchema,
  otpVerifyRequestSchema,
  refreshRequestSchema,
  signupRequestSchema,
} from '@qcut/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { clientIp, CurrentUser, Principal, Public, Roles } from '../../common/auth';
import { parse } from '../../common/http';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('otp/send')
  @HttpCode(200)
  send(@Body() raw: unknown, @Req() req: Request) {
    const b = parse(otpSendRequestSchema, raw);
    return this.auth.sendOtp(b.phone, b.purpose, b.appHash, clientIp(req));
  }

  /**
   * AUTH-02. On DEVICE_LIMIT the client may retry the same request with `signOutOtherDevices: true`
   * ("sign out other device"); the challenge is not consumed by the DEVICE_LIMIT refusal.
   */
  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  verify(@Body() raw: Record<string, unknown>) {
    const b = parse(otpVerifyRequestSchema, raw);
    return this.auth.verifyOtp(b.challengeId, b.code, b.device, raw?.signOutOtherDevices === true);
  }

  /**
   * AUTH-02 "sign out other device": after DEVICE_LIMIT, repeat the same OTP verify body here. The
   * oldest other sessions are revoked (`session.revoked`) and this device is signed in.
   */
  @Public()
  @Post('devices/revoke-others')
  @HttpCode(200)
  revokeOthers(@Body() raw: unknown) {
    const b = parse(otpVerifyRequestSchema, raw);
    return this.auth.verifyOtp(b.challengeId, b.code, b.device, true);
  }

  @Public()
  @Post('signup')
  @HttpCode(200)
  signup(@Body() raw: unknown) {
    return this.auth.signup(parse(signupRequestSchema, raw));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() raw: unknown) {
    const b = parse(refreshRequestSchema, raw);
    return this.auth.refresh(b.refreshToken, b.deviceId);
  }

  @Roles('CUSTOMER', 'OWNER')
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(logoutRequestSchema, raw);
    await this.auth.logout(u.id, b.deviceId);
    return { ok: true };
  }
}

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly auth: AuthService) {}

  /** ADM-08 step 1. With OTP_DEV_ECHO=true (dev only) the response also carries `devTotp`. */
  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() raw: unknown, @Req() req: Request) {
    const b = parse(adminLoginRequestSchema, raw);
    return this.auth.adminLogin(b.email, b.password, clientIp(req));
  }

  @Public()
  @Post('totp')
  @HttpCode(200)
  totp(@Body() raw: unknown) {
    const b = parse(adminTotpRequestSchema, raw);
    return this.auth.adminTotp(b.challengeToken, b.code);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() raw: unknown) {
    const b = parse(refreshRequestSchema.partial({ deviceId: true }), raw);
    return this.auth.adminRefresh(b.refreshToken);
  }

  /** Staff enrolment (ADM-08), step 1: the TOTP secret for the authenticator app. */
  @Public()
  @Post('setup/start')
  @HttpCode(200)
  setupStart(@Body() raw: unknown) {
    return this.auth.adminSetupStart(parse(z.object({ setupToken: z.string().min(10) }), raw).setupToken);
  }

  /** Step 2: choose a password (10–200 chars) and confirm a TOTP code → adminAuthResult (signed in). */
  @Public()
  @Post('setup')
  @HttpCode(200)
  setup(@Body() raw: unknown) {
    const b = parse(z.object({ setupToken: z.string().min(10), password: z.string().min(10).max(200), code: z.string().regex(/^\d{6}$/) }), raw);
    return this.auth.adminSetup(b.setupToken, b.password, b.code);
  }

  @Roles('SUPER_ADMIN', 'AGENT')
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() u: Principal) {
    await this.auth.adminLogout(u.sid);
    return { ok: true };
  }
}
