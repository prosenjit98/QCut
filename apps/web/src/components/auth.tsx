'use client';

import Link from 'next/link';
import { useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { Logo } from './ui';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Split-screen sign-in layout: navy brand panel (logo on a white plate) + the form card. */
export function AuthShell({ eyebrow, title, subtitle, children }: { eyebrow?: string; title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_1fr]">
      <aside className="auth-aurora relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div className="auth-grid pointer-events-none absolute inset-0" />
        <div className="relative">
          <Logo height={44} plate />
        </div>
        <div className="relative max-w-md text-white">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-teal-100/80">Operations portal</p>
          <h2 className="mt-3 text-3xl font-extrabold leading-tight">Live walk-in queues for salons and parlours across Kolkata.</h2>
          <ul className="mt-8 space-y-4 text-sm text-teal-50/90">
            {(
              [
                { icon: 'shield', t: 'Password + authenticator code for every staff account' },
                { icon: 'receipt', t: 'Every change is recorded in the audit log' },
                { icon: 'clock', t: 'Signed out automatically after 30 minutes idle' },
              ] as { icon: IconName; t: string }[]
            ).map((p) => (
              <li key={p.t} className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-teal-brand">
                  <Icon name={p.icon} className="h-4 w-4" />
                </span>
                {p.t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-teal-50/70">For QCut staff only. Salon owners and customers use the QCut app.</p>
      </aside>
      <main className="relative flex flex-col">
        <div className="auth-aurora relative overflow-hidden px-6 pb-16 pt-8 lg:hidden">
          <Logo height={36} plate />
        </div>
        <div className="flex flex-1 items-start justify-center px-5 pb-10 lg:items-center lg:px-12">
          <div className="auth-rise -mt-10 w-full max-w-[440px] rounded-[26px] border border-white bg-white p-7 shadow-[0_30px_80px_-30px_rgba(7,29,41,0.35)] sm:p-9 lg:mt-0">
            <div className="mb-6 hidden lg:block">
              <Logo height={40} />
            </div>
            {eyebrow && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-teal-deep ring-1 ring-teal-100">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-deep" />
                {eyebrow}
              </span>
            )}
            <h1 className="mt-4 text-[26px] font-extrabold leading-tight tracking-tight text-navy-900">{title}</h1>
            {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</p>}
            <div className="mt-7">{children}</div>
          </div>
        </div>
        <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1 pb-6 text-xs font-semibold text-muted" aria-label="Legal">
          <Link href="/legal/en/privacy" className="hover:text-teal-deep">Privacy</Link>
          <Link href="/legal/en/terms" className="hover:text-teal-deep">Terms</Link>
          <Link href="/legal/en/grievance" className="hover:text-teal-deep">Grievance officer</Link>
          <Link href="/legal/en/delete-account" className="hover:text-teal-deep">Delete your account</Link>
        </nav>
      </main>
    </div>
  );
}

export function AuthField({ label, hint, icon, trailing, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; icon?: IconName; trailing?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold text-navy-900">{label}</span>
      <span className="group relative flex items-center">
        {icon && (
          <span className="pointer-events-none absolute left-4 text-muted transition group-focus-within:text-teal-deep">
            <Icon name={icon} className="h-[18px] w-[18px]" />
          </span>
        )}
        <input
          {...p}
          className={cx(
            'h-[50px] w-full rounded-2xl border border-line bg-slate-50/70 text-[15px] text-navy-900 outline-none transition placeholder:text-slate-500',
            'hover:border-slate-300 focus:border-teal-brand focus:bg-white focus:ring-4 focus:ring-teal-500/20 disabled:opacity-60',
            icon ? 'pl-11' : 'pl-4',
            trailing ? 'pr-12' : 'pr-4',
            p.className,
          )}
        />
        {trailing && <span className="absolute right-2">{trailing}</span>}
      </span>
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function PasswordField(p: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; hint?: ReactNode }) {
  const [show, setShow] = useState(false);
  return (
    <AuthField
      {...p}
      type={show ? 'text' : 'password'}
      icon="lock"
      trailing={
        <button type="button" onClick={() => setShow((s) => !s)} className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-slate-100 hover:text-navy-900" aria-label={show ? 'Hide password' : 'Show password'}>
          <Icon name={show ? 'eyeOff' : 'eye'} className="h-[18px] w-[18px]" />
        </button>
      }
    />
  );
}

/** Six boxes for a one-time code; supports paste and backspace navigation. */
export function OtpField({ value, onChange, length = 6, label = 'Verification code', hint }: { value: string; onChange: (v: string) => void; length?: number; label?: string; hint?: ReactNode }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');
  const setAt = (i: number, d: string) => onChange((value.slice(0, i) + d + value.slice(i + 1)).replace(/\D/g, '').slice(0, length));
  return (
    <div>
      <span className="mb-2 block text-[13px] font-semibold text-navy-900">{label}</span>
      <div
        className="flex justify-between gap-2"
        onPaste={(e) => {
          e.preventDefault();
          const t = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
          onChange(t);
          refs.current[Math.min(t.length, length - 1)]?.focus();
        }}
      >
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            value={d}
            autoFocus={i === 0}
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            aria-label={`Digit ${i + 1}`}
            onChange={(e) => {
              const typed = e.target.value.replace(/\D/g, '');
              if (!typed) return;
              if (typed.length > 2) {
                const code = typed.slice(0, length);
                onChange(code);
                refs.current[Math.min(code.length, length - 1)]?.focus();
                return;
              }
              setAt(i, typed.slice(-1));
              refs.current[i + 1]?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace') {
                e.preventDefault();
                if (d) setAt(i, '');
                else if (i > 0) {
                  onChange(value.slice(0, i - 1));
                  refs.current[i - 1]?.focus();
                }
              } else if (e.key === 'ArrowLeft') refs.current[i - 1]?.focus();
              else if (e.key === 'ArrowRight') refs.current[i + 1]?.focus();
            }}
            className={cx(
              'h-14 w-full min-w-0 rounded-2xl border text-center text-2xl font-extrabold tabular-nums text-navy-900 outline-none transition',
              d ? 'border-teal-brand bg-teal-soft' : 'border-line bg-slate-50/70',
              'focus:border-teal-brand focus:bg-white focus:ring-4 focus:ring-teal-500/20',
            )}
          />
        ))}
      </div>
      {hint && <div className="mt-3">{hint}</div>}
    </div>
  );
}

/** Primary sign-in button: solid tealDeep with white text (PRD §12). */
export function AuthButton({ loading, children, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'group relative flex h-[50px] w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-teal-deep text-[15px] font-bold text-white transition',
        'shadow-[0_12px_30px_-12px_rgba(10,118,108,0.8)] hover:bg-teal-deeper active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
    >
      {loading ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : null}
      <span className="relative">{children}</span>
      {!loading && <Icon name="arrow" className="relative h-[18px] w-[18px] transition group-hover:translate-x-0.5" />}
    </button>
  );
}

export function AuthAlert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'success' }) {
  const t = { error: 'border-red-200 bg-chip-bad-bg text-chip-bad-fg', info: 'border-sky-200 bg-chip-info-bg text-chip-info-fg', success: 'border-green-200 bg-chip-ok-bg text-chip-ok-fg' }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm', t)}>
      <Icon name={tone === 'success' ? 'check' : 'alert'} className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function TextLink({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...p} className={cx('text-sm font-semibold text-teal-deep underline-offset-4 transition hover:underline', p.className)}>
      {children}
    </button>
  );
}

/** Dev-only hint: the API echoes the current TOTP as `devTotp` when OTP_DEV_ECHO=true (never in production). */
export function DevCode({ code, onUse }: { code?: string; onUse?: (c: string) => void }) {
  if (!code) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-amber-300 bg-chip-warn-bg px-4 py-2.5 text-xs text-chip-warn-fg">
      <span>
        Development code: <b className="font-mono text-sm tracking-widest">{code}</b>
      </span>
      <span className="flex items-center gap-2">
        {onUse && (
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => onUse(code)}>
            Use
          </button>
        )}
        <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">dev only</span>
      </span>
    </div>
  );
}
