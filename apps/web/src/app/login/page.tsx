'use client';

import { adminLoginRequestSchema } from '@qcut/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AuthAlert, AuthButton, AuthField, AuthShell, PasswordField } from '@/components/auth';
import { api, ApiError, describeError, saveSession } from '@/lib/api';
import { homeFor, useSession } from '@/lib/hooks';
import type { AdminRole } from '@qcut/shared';
import type { AdminAuthResult } from '@/lib/types';
import Link from 'next/link';

/** ADM-08 staff sign-in: email + password (`POST /admin/auth/login` → tokens + admin profile). */
function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    if (session) goHome(session.admin.role);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = adminLoginRequestSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      setError('Enter your work email and password.');
      return;
    }
    setBusy(true);
    try {
      finish(await api<AdminAuthResult>('/admin/auth/login', { body: parsed.data, anonymous: true }));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') setError('Email or password is incorrect.');
      else if (err instanceof ApiError && err.code === 'RATE_LIMITED') setError('Too many sign-in attempts. Wait 15 minutes and try again.');
      else setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell eyebrow="Staff only" title="Sign in to QCut" subtitle="Operations and field-agent accounts. Owners and customers use the QCut app.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <AuthField label="Work email" type="email" icon="mail" autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@qcut.example" required />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required />
        {error && <AuthAlert>{error}</AuthAlert>}
        <AuthButton type="submit" loading={busy}>
          Sign in
        </AuthButton>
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
