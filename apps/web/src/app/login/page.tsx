'use client';

import { adminLoginRequestSchema } from '@qcut/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AuthAlert, AuthButton, AuthField, AuthShell, DevCode, OtpField, PasswordField, TextLink } from '@/components/auth';
import { Icon } from '@/components/icons';
import { api, ApiError, describeError, saveSession } from '@/lib/api';
import { homeFor, useSession } from '@/lib/hooks';
import type { AdminRole } from '@qcut/shared';
import type { AdminAuthResult, AdminLoginResult } from '@/lib/types';
import Link from 'next/link';

/**
 * ADM-08 staff sign-in: email + password (`POST /admin/auth/login` → challengeToken), then the 6-digit
 * authenticator (TOTP) code (`POST /admin/auth/totp` → tokens + admin profile).
 */
function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [devTotp, setDevTotp] = useState<string | undefined>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const session = useSession();

  const goHome = (role: AdminRole) => {
    const home = homeFor(role);
    // Only follow ?next= to a local page inside this role's own section (no open redirects, agents never land in /admin).
    const safeNext = next && next.startsWith(home) && !next.startsWith('//') ? next : null;
    router.replace(safeNext ?? home);
  };

  const finish = (r: AdminAuthResult) => {
    saveSession({ tokens: r.tokens, admin: r.admin, lastActiveAt: Date.now() });
    goHome(r.admin.role);
  };

  // Already signed in (e.g. "Staff sign in" on the public landing page): go straight to this role's home.
  useEffect(() => {
    if (session && !challenge) goHome(session.admin.role);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!challenge) {
      const parsed = adminLoginRequestSchema.safeParse({ email: email.trim(), password });
      if (!parsed.success) {
        setError('Enter your work email and password.');
        return;
      }
    }
    setBusy(true);
    try {
      if (!challenge) {
        const r = await api<AdminLoginResult>('/admin/auth/login', { body: { email: email.trim(), password }, anonymous: true });
        setChallenge(r.challengeToken);
        setDevTotp(r.devTotp);
      } else {
        finish(await api<AdminAuthResult>('/admin/auth/totp', { body: { challengeToken: challenge, code }, anonymous: true }));
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHENTICATED' && !challenge) setError('Email or password is incorrect.');
      else if (err instanceof ApiError && err.code === 'TOTP_INVALID') setError('That code is not right or has expired. Check your authenticator app and try again.');
      else if (err instanceof ApiError && err.code === 'UNAUTHENTICATED' && challenge) {
        setError('The sign-in step expired. Enter your password again.');
        setChallenge(null);
        setCode('');
      } else setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return (
      <AuthShell eyebrow="2-step verification" title="Enter your authenticator code" subtitle="Open the authenticator app linked to your QCut staff account and enter the 6-digit code.">
        <form onSubmit={submit} className="space-y-5">
          <OtpField value={code} onChange={setCode} label="Authenticator code" hint={<DevCode code={devTotp} onUse={setCode} />} />
          {error && <AuthAlert>{error}</AuthAlert>}
          <AuthButton type="submit" loading={busy} disabled={code.length !== 6}>
            Verify and sign in
          </AuthButton>
          <div className="flex items-center justify-center">
            <TextLink
              onClick={() => {
                setChallenge(null);
                setCode('');
                setError(null);
              }}
              className="inline-flex items-center gap-1.5"
            >
              <Icon name="back" className="h-4 w-4" /> Use a different account
            </TextLink>
          </div>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell eyebrow="Staff only" title="Sign in to QCut" subtitle="Operations and field-agent accounts. Owners and customers use the QCut app.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <AuthField label="Work email" type="email" icon="mail" autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@qcut.example" required />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required />
        {error && <AuthAlert>{error}</AuthAlert>}
        <AuthButton type="submit" loading={busy}>
          Continue
        </AuthButton>
        <p className="flex items-center justify-center gap-2 text-xs text-muted">
          <Icon name="shield" className="h-4 w-4 text-teal-deep" />
          Next you&apos;ll confirm a code from your authenticator app.
        </p>
        <p className="text-center text-sm text-muted">
          New staff account?{' '}
          <Link href="/setup" className="font-semibold text-teal-deep underline-offset-4 hover:underline">
            Set it up with your setup link
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
