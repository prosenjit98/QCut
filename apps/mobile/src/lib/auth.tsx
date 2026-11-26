import type { AuthResult, FallbackChannel, MeUser, OtpSendResponse, OtpVerifyResponse, SalonType, UserRole } from '@qcut/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { CONSENT_VERSION } from '../env';
import { api, ApiError, session } from './api';
import { useI18n } from './i18n';
import { getDeviceId, prefs } from './storage';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

/** State of the sign-in / sign-up flow (AUTH-02, AUTH-03). Nothing here is persisted. */
export interface Flow {
  phone?: string;
  challenge?: OtpSendResponse;
  signupToken?: string;
  /** L2: a deleted account's role stays bound to the phone for 30 days. */
  boundRole?: UserRole | null;
  role?: UserRole;
  /** Chosen with the owner role at sign-up; pre-fills salon registration. */
  salonType?: SalonType;
}

interface AuthValue {
  status: AuthStatus;
  user: MeUser | null;
  flow: Flow;
  setFlow: (f: Partial<Flow>) => void;
  sendOtp: (phone: string) => Promise<OtpSendResponse>;
  /** `revokeOthers`: after DEVICE_LIMIT, repeat the same body on POST /auth/devices/revoke-others (AUTH-02). */
  verifyOtp: (code: string, revokeOthers?: boolean) => Promise<'SIGNED_IN' | 'NEEDS_SIGNUP'>;
  signup: (d: { displayName?: string; ageConfirmed?: boolean; fallbackChannel: FallbackChannel }) => Promise<void>;
  logout: () => Promise<void>;
  /** After account deletion: forget the session locally (the server already revoked it). */
  forget: () => Promise<void>;
  refreshMe: () => Promise<MeUser | null>;
  setUser: (u: MeUser) => void;
}

const Ctx = createContext<AuthValue>(null as unknown as AuthValue);
export const useAuth = () => useContext(Ctx);

function deviceName(): string {
  const c = Platform.constants as unknown as { Model?: string; Brand?: string; Manufacturer?: string; interfaceIdiom?: string };
  if (Platform.OS === 'android') return ([c.Brand ?? c.Manufacturer, c.Model].filter(Boolean).join(' ') || 'Android phone').slice(0, 100);
  return c.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone';
}

export async function deviceInfo() {
  return {
    deviceId: await getDeviceId(),
    platform: (Platform.OS === 'ios' ? 'ios' : 'android') as 'android' | 'ios',
    name: deviceName(),
    appVersion: '0.1.0',
  };
}

const ME_KEY = 'me';

export function AuthProvider({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUserState] = useState<MeUser | null>(null);
  const [flow, setFlowState] = useState<Flow>({});

  const setFlow = useCallback((f: Partial<Flow>) => setFlowState((x) => ({ ...x, ...f })), []);
  const setUser = useCallback((u: MeUser) => {
    setUserState(u);
    prefs.set(ME_KEY, u);
  }, []);

  const signOutLocal = useCallback(async () => {
    await session.set(null);
    await prefs.remove(ME_KEY);
    setUserState(null);
    setFlowState({});
    setStatus('signedOut');
  }, []);

  // ---- bootstrap: the refresh token lasts 360 days idle, so returning users skip OTP (AUTH-02).
  useEffect(() => {
    (async () => {
      const t = await session.load();
      if (!t) return setStatus('signedOut');
      const cached = await prefs.get<MeUser | null>(ME_KEY, null);
      try {
        const me = await api<MeUser>('/me');
        setUser(me);
        setStatus('signedIn');
      } catch (e) {
        // Offline cold start: keep the session and the cached profile (the owner sees the cached board, QUE-08).
        if (e instanceof ApiError && e.code === 'NETWORK' && cached) {
          setUserState(cached);
          setStatus('signedIn');
        } else if (session.get()) {
          if (cached) {
            setUserState(cached);
            setStatus('signedIn');
          } else setStatus('signedOut');
        } else {
          await signOutLocal();
        }
      }
    })();
  }, [setUser, signOutLocal]);

  // ---- refresh failed (revoked, expired) → back to sign-in
  useEffect(() => {
    session.onLost(() => {
      signOutLocal();
    });
  }, [signOutLocal]);

  const enter = useCallback(
    async (r: AuthResult) => {
      await session.set(r.tokens);
      setUser(r.user);
      setStatus('signedIn');
    },
    [setUser],
  );

  const sendOtp = useCallback(
    async (phone: string) => {
      const r = await api<OtpSendResponse>('/auth/otp/send', { body: { phone, purpose: 'LOGIN' }, auth: false });
      setFlow({ phone, challenge: r });
      return r;
    },
    [setFlow],
  );

  const verifyOtp = useCallback(
    async (code: string, revokeOthers = false) => {
      const c = flow.challenge;
      if (!c) throw new ApiError(400, 'SIGNUP_TOKEN_INVALID', 'Start again');
      const path = revokeOthers ? '/auth/devices/revoke-others' : '/auth/otp/verify';
      const r = await api<OtpVerifyResponse>(path, { body: { challengeId: c.challengeId, code, device: await deviceInfo() }, auth: false });
      if (r.status === 'SIGNED_IN') {
        await enter({ tokens: r.tokens, user: r.user });
        setFlowState({});
        return 'SIGNED_IN' as const;
      }
      setFlow({ signupToken: r.signupToken, boundRole: r.boundRole, role: r.boundRole ?? undefined });
      return 'NEEDS_SIGNUP' as const;
    },
    [flow.challenge, enter, setFlow],
  );

  const signup = useCallback<AuthValue['signup']>(
    async (d) => {
      if (!flow.signupToken || !flow.role) throw new ApiError(401, 'SIGNUP_TOKEN_INVALID', 'Start again');
      const r = await api<AuthResult>('/auth/signup', {
        auth: false,
        body: {
          signupToken: flow.signupToken,
          role: flow.role,
          language: lang,
          displayName: d.displayName?.trim() || undefined,
          consentVersion: CONSENT_VERSION,
          ageConfirmed: flow.role === 'CUSTOMER' ? d.ageConfirmed : undefined,
          fallbackChannel: d.fallbackChannel,
        },
      });
      const salonType = flow.salonType;
      await enter(r);
      setFlowState({ salonType });
    },
    [flow.signupToken, flow.role, flow.salonType, lang, enter],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { body: { deviceId: await getDeviceId() } });
    } catch {
      /* the local sign-out still happens */
    }
    await signOutLocal();
  }, [signOutLocal]);

  const refreshMe = useCallback(async () => {
    try {
      const me = await api<MeUser>('/me');
      setUser(me);
      return me;
    } catch {
      return null;
    }
  }, [setUser]);

  const value = useMemo<AuthValue>(
    () => ({ status, user, flow, setFlow, sendOtp, verifyOtp, signup, logout, forget: signOutLocal, refreshMe, setUser }),
    [status, user, flow, setFlow, sendOtp, verifyOtp, signup, logout, signOutLocal, refreshMe, setUser],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
