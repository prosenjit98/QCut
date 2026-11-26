/** Auth and messaging rules (AUTH-02, AUTH-03, L1, L2, BR-16 fallback). Pure helpers for the API. */
import type { ConfigValues } from './config/catalogue';
import type { FallbackChannel, Millis, OtpChannel, PaidChannel, UserRole } from './types';

const MIN = 60_000;
const DAY = 86_400_000;

export interface OtpSendCheck {
  allowed: boolean;
  reason: 'OK' | 'OTP_TOO_SOON' | 'OTP_LIMIT';
  /** When the next send is allowed. */
  retryAt: Millis | null;
  sendsLeft: number;
}

/** At most 4 sends per 15 min (1 + 3 resends), ≥ 30 s apart. `sentAt` = previous sends for this phone. */
export function checkOtpSend(
  sentAt: readonly Millis[],
  now: Millis,
  cfg: Pick<ConfigValues, 'otp.max_sends' | 'otp.send_window_min' | 'otp.resend_min_sec'>,
): OtpSendCheck {
  const windowStart = now - cfg['otp.send_window_min'] * MIN;
  const recent = sentAt.filter((t) => t > windowStart).sort((a, b) => a - b);
  const last = recent[recent.length - 1];
  if (last !== undefined && now - last < cfg['otp.resend_min_sec'] * 1000) {
    return { allowed: false, reason: 'OTP_TOO_SOON', retryAt: last + cfg['otp.resend_min_sec'] * 1000, sendsLeft: cfg['otp.max_sends'] - recent.length };
  }
  if (recent.length >= cfg['otp.max_sends']) {
    return { allowed: false, reason: 'OTP_LIMIT', retryAt: recent[0] + cfg['otp.send_window_min'] * MIN, sendsLeft: 0 };
  }
  return { allowed: true, reason: 'OK', retryAt: null, sendsLeft: cfg['otp.max_sends'] - recent.length - 1 };
}

/** Channel order for an OTP: the channel that last worked for this number first, else WhatsApp → SMS. */
export function otpChannelOrder(lastWorking: OtpChannel | null): OtpChannel[] {
  return lastWorking === 'SMS' ? ['SMS', 'WHATSAPP'] : ['WHATSAPP', 'SMS'];
}

/**
 * SMS OTP text — English only (§1.6: Bengali SMS is Unicode and doubles cost). DLT template text
 * must match exactly; no links (TRAI). The Android SMS Retriever hash ends the message.
 */
export function otpSmsText(code: string, appHash?: string): string {
  return `${code} is your QCut code. It is valid for 5 minutes. Do not share it with anyone.${appHash ? `\n${appHash}` : ''}`;
}

/**
 * BR-16 turn fallback: the customer's choice applies if the admin allows it (`notify.turn_fallback`);
 * otherwise there is no fallback.
 */
export function resolveTurnFallback(allowed: readonly PaidChannel[], choice: FallbackChannel): PaidChannel | null {
  if (choice === 'NONE') return null;
  return allowed.includes(choice) ? choice : null;
}

/** Devices allowed per role (AUTH-02). */
export function maxDevices(role: UserRole, cfg: Pick<ConfigValues, 'devices.owner_max' | 'devices.customer_max'>): number {
  return role === 'OWNER' ? cfg['devices.owner_max'] : cfg['devices.customer_max'];
}

/** L2: a deleted account's role stays bound to the phone for 30 days. */
export const ROLE_BINDING_DAYS = 30;
export function roleBindingUntil(deletedAt: Millis): Millis {
  return deletedAt + ROLE_BINDING_DAYS * DAY;
}
export function allowedSignupRole(requested: UserRole, binding: { role: UserRole; until: Millis } | null, now: Millis): boolean {
  return !binding || binding.until <= now || binding.role === requested;
}

/** L1: admin role conversion only for mistaken sign-ups with no active entry and no salon. */
export function canConvertRole(input: { hasActiveEntry: boolean; hasSalon: boolean; reason: string; ticket: string }): boolean {
  return !input.hasActiveEntry && !input.hasSalon && input.reason.trim().length >= 3 && input.ticket.trim().length > 0;
}

/** Mask a phone for admin/agent views: +91 •••• ••12. */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return `+91 •••• ••${d.slice(-2)}`;
}

/** Retention schedule (§10.2), in days, for purge jobs (ADM-09). */
export const RETENTION_DAYS = {
  otpChallenge: 1,
  heartbeat: 7,
  sessionIdle: 90,
  joinLocation: 7,
  queueEntriesBeforeAnonymise: 365,
  missesAndRestrictions: 90,
  notifications: 90,
  salonAfterArchive: 30,
  roleBinding: ROLE_BINDING_DAYS,
  adminAudit: 3 * 365,
  sealedLog: 365,
} as const;
