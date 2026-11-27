'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthAlert, AuthButton, AuthField, AuthShell, PasswordField, TextLink } from '@/components/auth';
import { api, ApiError, describeError, saveSession } from '@/lib/api';
import { homeFor } from '@/lib/hooks';
import type { AdminAuthResult, AdminSetupStart } from '@/lib/types';

/**
 * Staff enrolment (ADM-08, API.md §1 "Staff enrolment"). The one-time setup token (72 h) arrives as
 * `/setup#token=…` (the fragment never reaches a server log) or is pasted. Step 1 `POST /admin/auth/setup/start`
 * checks the token and shows the email; step 2 `POST /admin/auth/setup` sets the password and signs in.
 */
export default function SetupPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [start, setStart] = useState<AdminSetupStart | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const m = /(?:^|[#&])token=([^&]+)/.exec(window.location.hash);
    if (m) {
      setToken(decodeURIComponent(m[1]));
      // Drop the token from the address bar and history.
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const explain = (e: unknown) =>
    e instanceof ApiError && e.code === 'UNAUTHENTICATED'
      ? 'This setup link is invalid, expired (72 hours) or already used. Ask a QCut admin for a new one.'
      : describeError(e);

  const begin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setStart(await api<AdminSetupStart>('/admin/auth/setup/start', { body: { setupToken: token.trim() }, anonymous: true }));
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const finish = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 10) return setError('Use at least 10 characters for the password.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      const r = await api<AdminAuthResult>('/admin/auth/setup', { body: { setupToken: token.trim(), password }, anonymous: true });
      saveSession({ tokens: r.tokens, admin: r.admin, lastActiveAt: Date.now() });
      router.replace(homeFor(r.admin.role));
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  if (!start) {
    return (
      <AuthShell eyebrow="Staff set-up" title="Set up your QCut staff account" subtitle="Use the one-time setup link or token a QCut admin gave you. It is valid for 72 hours.">
        <form onSubmit={begin} className="space-y-5">
          <AuthField label="Setup token" icon="key" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste the token" autoComplete="off" />
          {error && <AuthAlert>{error}</AuthAlert>}
          <AuthButton type="submit" loading={busy} disabled={token.trim().length < 10}>
            Continue
          </AuthButton>
          <p className="text-center text-sm text-muted">
            Already set up?{' '}
            <a href="/login" className="font-semibold text-teal-deep underline-offset-4 hover:underline">
              Sign in
            </a>
          </p>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell eyebrow="Staff set-up" title="Choose your password" subtitle={<>Setting up <b className="text-navy-900">{start.email}</b>. Use at least 10 characters.</>}>
      <form onSubmit={finish} className="space-y-5">
        <PasswordField label="New password" autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordField label="Repeat password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {error && <AuthAlert>{error}</AuthAlert>}
        <AuthButton type="submit" loading={busy} disabled={!password || !confirm}>
          Finish and sign in
        </AuthButton>
        <div className="text-center">
          <TextLink
            onClick={() => {
              setStart(null);
              setError(null);
            }}
          >
            Use a different token
          </TextLink>
        </div>
      </form>
    </AuthShell>
  );
}
