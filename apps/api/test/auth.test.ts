/** AUTH-02/03/04 and L1/L2: OTP, one role per phone, 30-day role binding, device limits, rotation. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../src/common/http';
import { piiHash } from '../src/common/crypto';
import { nextPhone, reset, services } from './helpers';

const s = services();
const codeOf = async (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e instanceof ApiError ? e.code : String(e)));
const dev = (id: string) => ({ deviceId: `device-${id}`, platform: 'android' as const });

async function otp(phone: string) {
  await s.prisma.otpSend.deleteMany({ where: { phoneHash: piiHash(phone) } }); // skip the 30 s resend gap in tests
  return s.auth.sendOtp(phone, 'LOGIN', undefined, '127.0.0.1');
}
async function signup(phone: string, role: 'CUSTOMER' | 'OWNER', device = dev(phone)) {
  const o = await otp(phone);
  const v = await s.auth.verifyOtp(o.challengeId, o.devOtp!, device, false);
  if (v.status !== 'NEEDS_SIGNUP') throw new Error('expected NEEDS_SIGNUP');
  return { v, result: () => s.auth.signup({ signupToken: v.signupToken, role, language: 'en', consentVersion: 'v1', displayName: 'Test', ageConfirmed: true, fallbackChannel: 'NONE' }) };
}

beforeEach(() => reset(s.prisma));
afterAll(() => s.prisma.$disconnect());

describe('OTP', () => {
  it('echoes a 6-digit code in dev, rejects wrong codes and locks after the attempt limit', async () => {
    const phone = nextPhone();
    const o = await otp(phone);
    expect(o.devOtp).toMatch(/^\d{6}$/);
    const wrong = o.devOtp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect(await codeOf(s.auth.verifyOtp(o.challengeId, wrong, dev(phone), false))).toBe('OTP_INVALID');
    expect(await codeOf(s.auth.verifyOtp(o.challengeId, wrong, dev(phone), false))).toBe('OTP_TOO_MANY_ATTEMPTS');
    expect(await codeOf(s.auth.verifyOtp(o.challengeId, o.devOtp!, dev(phone), false))).toBe('OTP_TOO_MANY_ATTEMPTS');
  });

  it('enforces the 30 s resend gap per phone', async () => {
    const phone = nextPhone();
    await otp(phone);
    expect(await codeOf(s.auth.sendOtp(phone, 'LOGIN', undefined, '127.0.0.1'))).toBe('OTP_TOO_SOON');
  });

  it('answers the same way for registered and unregistered numbers (no account enumeration)', async () => {
    const known = nextPhone();
    await (await signup(known, 'CUSTOMER')).result();
    const a = await otp(known);
    const b = await otp(nextPhone());
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    expect(a.channel).toBe(b.channel);
    expect(a.sendsLeft).toBe(b.sendsLeft);
  });
});

describe('one role per phone (L1, L2)', () => {
  it('a deleted account keeps its role bound to the phone for 30 days', async () => {
    const phone = nextPhone();
    const first = await (await signup(phone, 'CUSTOMER')).result();
    await s.account.deleteAccount(first.user.id, 'APP');
    const binding = await s.prisma.roleBinding.findUniqueOrThrow({ where: { phoneHash: piiHash(phone) } });
    expect(binding.role).toBe('CUSTOMER');
    expect(binding.until.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);

    const again = await signup(phone, 'OWNER', dev(`${phone}-2`));
    expect(again.v.boundRole).toBe('CUSTOMER');
    expect(await codeOf(again.result())).toBe('ROLE_BOUND');

    // After the binding expires, any role is allowed.
    await s.prisma.roleBinding.update({ where: { phoneHash: piiHash(phone) }, data: { until: new Date(Date.now() - 1000) } });
    const later = await signup(phone, 'OWNER', dev(`${phone}-3`));
    expect(later.v.boundRole).toBeNull();
    expect((await later.result()).user.role).toBe('OWNER');
  });

  it('a registered number cannot sign up twice (role chosen once)', async () => {
    const phone = nextPhone();
    const p = await signup(phone, 'CUSTOMER');
    await p.result();
    expect(await codeOf(p.result())).toBe('ROLE_ALREADY_SET');
  });
});

describe('devices and tokens (AUTH-02)', () => {
  it('a customer has one device; signing out the other device frees the slot', async () => {
    const phone = nextPhone();
    const first = await (await signup(phone, 'CUSTOMER', dev('a'))).result();
    const o = await otp(phone);
    expect(await codeOf(s.auth.verifyOtp(o.challengeId, o.devOtp!, dev('b'), false))).toBe('DEVICE_LIMIT');
    const r = await s.auth.verifyOtp(o.challengeId, o.devOtp!, dev('b'), true);
    expect(r.status).toBe('SIGNED_IN');
    const old = await s.prisma.device.findFirstOrThrow({ where: { userId: first.user.id, deviceId: 'device-a' } });
    expect(old.revokedAt).not.toBeNull();
  });

  it('refresh tokens rotate and a used token is refused', async () => {
    const phone = nextPhone();
    const r = await (await signup(phone, 'OWNER', dev('x'))).result();
    const next = await s.auth.refresh(r.tokens.refreshToken, 'device-x');
    expect(next.refreshToken).not.toBe(r.tokens.refreshToken);
    expect(await codeOf(s.auth.refresh(r.tokens.refreshToken, 'device-x'))).toBe('UNAUTHENTICATED');
    expect(await codeOf(s.auth.refresh(next.refreshToken, 'other-device'))).toBe('UNAUTHENTICATED');
  });
});
