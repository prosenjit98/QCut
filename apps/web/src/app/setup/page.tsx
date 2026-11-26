'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthAlert, AuthButton, AuthField, AuthShell, DevCode, OtpField, PasswordField, TextLink } from '@/components/auth';
import { Icon } from '@/components/icons';
import { api, ApiError, describeError, saveSession } from '@/lib/api';
import { homeFor, useToast } from '@/lib/hooks';
import type { AdminAuthResult, AdminSetupStart } from '@/lib/types';

/**
 * Staff enrolment (ADM-08, API.md §1 "Staff enrolment"). The one-time setup token (72 h) arrives as
 * `/setup#token=…` (the fragment never reaches a server log) or is pasted. Step 1 `POST /admin/auth/setup/start`
 * gives the authenticator secret; step 2 `POST /admin/auth/setup` sets the password with a current code and signs in.
 */
export default function SetupPage() {
  const router = useRouter();
  const toast = useToast();
  const [token, setToken] = useState('');
  const [start, setStart] = useState<AdminSetupStart | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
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
      : e instanceof ApiError && e.code === 'TOTP_INVALID'
        ? 'That code is not right. Check the time on your phone and enter the current 6-digit code.'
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
      const r = await api<AdminAuthResult>('/admin/auth/setup', { body: { setupToken: token.trim(), password, code }, anonymous: true });
      saveSession({ tokens: r.tokens, admin: r.admin, lastActiveAt: Date.now() });
      router.replace(homeFor(r.admin.role));
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    try {
      await navigator.clipboard.writeText(start!.totpSecret);
      toast('Secret copied.', 'ok');
    } catch {
      toast('Copy failed: select the secret and copy it manually.', 'bad');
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

  const groups = start.totpSecret.match(/.{1,4}/g)?.join(' ') ?? start.totpSecret;
  return (
    <AuthShell eyebrow="Staff set-up" title="Link your authenticator" subtitle={<>Setting up <b className="text-navy-900">{start.email}</b>.</>}>
      <form onSubmit={finish} className="space-y-5">
        <ol className="space-y-3 text-sm text-navy-900">
          <li>
            <b>1.</b> In your authenticator app, add an account with this secret key (time-based):
            <div className="mt-2 flex items-center gap-2 rounded-2xl border border-line bg-mint px-3 py-2.5">
              <code className="flex-1 select-all break-all font-mono text-[13px] font-bold tracking-wider">{groups}</code>
              <button type="button" onClick={copySecret} className="rounded-lg p-1.5 text-teal-deep hover:bg-white" aria-label="Copy secret">
                <Icon name="clipboard" className="h-4 w-4" />
              </button>
            </div>
            <a href={start.otpauthUrl} className="mt-1.5 inline-block text-xs font-semibold text-teal-deep underline underline-offset-2">
              On this phone? Open it in your authenticator app
            </a>
          </li>
          <li>
            <b>2.</b> Choose a password (at least 10 characters) and enter the current code from the app.
          </li>
        </ol>
        <PasswordField label="New password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordField label="Repeat password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <OtpField value={code} onChange={setCode} label="Authenticator code" hint={<DevCode code={start.devTotp} onUse={setCode} />} />
        {error && <AuthAlert>{error}</AuthAlert>}
        <AuthButton type="submit" loading={busy} disabled={code.length !== 6 || !password}>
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
