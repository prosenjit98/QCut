'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ApiError, describeError } from '@/lib/api';
import type { RoomState } from '@/lib/hooks';
import { useOnline } from '@/lib/hooks';
import { Icon, isIconName, type IconName } from './icons';

export { Icon, type IconName };
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/* ================================================================== buttons */

type Tone = 'primary' | 'ghost' | 'danger' | 'outline' | 'dark';
/** Primary = solid tealDeep with white text (PRD §12 contrast fix). */
export function Button({ tone = 'primary', loading, className, children, size = 'md', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; loading?: boolean; size?: 'sm' | 'md' }) {
  const tones: Record<Tone, string> = {
    primary: 'bg-teal-deep text-white shadow-[0_8px_20px_-10px_rgba(10,118,108,0.9)] hover:bg-teal-deeper',
    dark: 'bg-navy-900 text-white shadow-[0_8px_20px_-10px_rgba(7,29,41,0.8)] hover:bg-navy-800',
    ghost: 'text-navy-800 hover:bg-teal-soft',
    outline: 'border border-line bg-white text-navy-900 shadow-sm hover:border-teal-brand hover:bg-mint',
    danger: 'bg-chip-bad-fg text-white shadow-[0_8px_20px_-10px_rgba(153,27,27,0.8)] hover:bg-[#7f1d1d]',
  };
  return (
    <button
      type="button"
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none',
        size === 'sm' ? 'px-3 py-1.5 text-[13px]' : 'px-4 py-2.5 text-sm',
        tones[tone],
        className,
      )}
    >
      {loading && <span className={cx('h-4 w-4 animate-spin rounded-full border-2', tone === 'outline' || tone === 'ghost' ? 'border-teal-soft border-t-teal-deep' : 'border-white/40 border-t-white')} />}
      {children}
    </button>
  );
}

export function ButtonLink({ href, children, tone = 'outline' }: { href: string; children: ReactNode; tone?: 'primary' | 'outline' }) {
  return (
    <Link
      href={href}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition',
        tone === 'primary' ? 'bg-teal-deep text-white hover:bg-teal-deeper' : 'border border-line bg-white text-navy-900 shadow-sm hover:border-teal-brand hover:bg-mint',
      )}
    >
      {children}
    </Link>
  );
}

/* ================================================================== surfaces */

export function Card({ title, actions, children, className, icon, subtitle }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; icon?: IconName; subtitle?: ReactNode }) {
  return (
    <section className={cx('rounded-[20px] border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-18px_rgba(15,23,42,0.18)] sm:p-6', className)}>
      {(title || actions) && (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {icon && (
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-soft text-teal-deep ring-1 ring-teal-100">
                <Icon name={icon} className="h-[18px] w-[18px]" />
              </span>
            )}
            <div>
              {title && <h3 className="text-[15px] font-bold tracking-tight text-navy-900">{title}</h3>}
              {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="ok-rise mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        {eyebrow && <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-teal-deep">{eyebrow}</p>}
        <h1 className="text-[26px] font-extrabold leading-tight tracking-tight text-navy-900">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const statAccent = {
  default: { bar: 'bg-teal-brand', icon: 'bg-teal-soft text-teal-deep ring-teal-100', value: 'text-navy-900' },
  ok: { bar: 'bg-ok', icon: 'bg-chip-ok-bg text-chip-ok-fg ring-green-200', value: 'text-chip-ok-fg' },
  warn: { bar: 'bg-warn', icon: 'bg-chip-warn-bg text-chip-warn-fg ring-amber-200', value: 'text-chip-warn-fg' },
  bad: { bar: 'bg-bad', icon: 'bg-chip-bad-bg text-chip-bad-fg ring-red-200', value: 'text-chip-bad-fg' },
};
export function Stats({ items }: { items: { label: string; value: ReactNode; tone?: 'ok' | 'warn' | 'bad'; icon?: IconName; hint?: ReactNode }[] }) {
  const cols = items.length >= 6 ? 'sm:grid-cols-3 xl:grid-cols-6' : items.length === 5 ? 'sm:grid-cols-3 xl:grid-cols-5' : items.length === 4 ? 'sm:grid-cols-2 xl:grid-cols-4' : items.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';
  return (
    <div className={cx('mb-5 grid grid-cols-2 gap-3 sm:gap-4', cols)}>
      {items.map((s, i) => {
        const a = statAccent[s.tone ?? 'default'];
        return (
          <div
            key={s.label}
            className="ok-rise relative overflow-hidden rounded-[18px] border border-slate-200/70 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-18px_rgba(15,23,42,0.2)] sm:p-5"
            style={{ animationDelay: `${i * 45}ms` }}
          >
            <span className={cx('absolute inset-x-0 top-0 h-[3px] opacity-80', a.bar)} />
            <div className="flex items-start justify-between gap-2">
              <div className="text-[12px] font-semibold leading-snug text-muted">{s.label}</div>
              {s.icon && (
                <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1', a.icon)}>
                  <Icon name={s.icon} className="h-4 w-4" />
                </span>
              )}
            </div>
            <div className={cx('mt-2 text-[28px] font-extrabold leading-none tracking-tight tabular-nums', a.value)}>{s.value}</div>
            {s.hint && <div className="mt-2 text-xs text-muted">{s.hint}</div>}
          </div>
        );
      })}
    </div>
  );
}

/* ================================================================== chips (PRD §12 tones) */

export type ChipTone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'teal' | 'tealOutline';
const chipTones: Record<ChipTone, string> = {
  ok: 'bg-chip-ok-bg text-chip-ok-fg ring-green-300/70',
  warn: 'bg-chip-warn-bg text-chip-warn-fg ring-amber-300/70',
  bad: 'bg-chip-bad-bg text-chip-bad-fg ring-red-300/70',
  info: 'bg-chip-info-bg text-chip-info-fg ring-sky-300/70',
  muted: 'bg-white text-muted ring-slate-300',
  teal: 'bg-teal-deep text-white ring-teal-deep',
  tealOutline: 'bg-white text-teal-deep ring-teal-deep',
};
export function Chip({ tone = 'muted', children, icon }: { tone?: ChipTone; children: ReactNode; icon?: IconName }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold ring-1 ring-inset', chipTones[tone])}>
      {icon && <Icon name={icon} className="h-3.5 w-3.5" />}
      {children}
    </span>
  );
}

/** Salon status (BR-20) and entry state (PRD §12) → chip tone. */
export const statusTone = (s?: string | null): ChipTone =>
  (
    ({
      VERIFIED: 'ok',
      SUBMITTED: 'info',
      CHANGES_REQUESTED: 'warn',
      REJECTED: 'bad',
      SUSPENDED: 'bad',
      ARCHIVED: 'muted',
      DRAFT: 'muted',
      // entry states
      WAITING: 'info',
      NEAR: 'warn',
      SERVING: 'tealOutline',
      COMPLETED: 'ok',
      MISSED: 'bad',
      REMOVED: 'muted',
      LEFT: 'muted',
      // users / queue days / misc
      ACTIVE: 'ok',
      BLOCKED: 'bad',
      DELETED: 'muted',
      OPEN: 'ok',
      CLOSING: 'warn',
      CLOSED: 'muted',
      ONLINE_JOINS_OFF: 'warn',
      ON_BREAK: 'warn',
      NOT_RESPONDING: 'bad',
      NOT_OPENED_TODAY: 'muted',
      PENDING: 'warn',
      APPROVED: 'ok',
    }) as Record<string, ChipTone>
  )[s ?? ''] ?? 'muted';

const statusIcon: Record<string, IconName> = { WAITING: 'clock', NEAR: 'arrow', SERVING: 'scissors', COMPLETED: 'check', MISSED: 'alert', VERIFIED: 'check', SUSPENDED: 'ban' };
export function StatusChip({ status, label }: { status?: string | null; label?: string }) {
  return (
    <Chip tone={statusTone(status)} icon={statusIcon[status ?? '']}>
      {label ?? (status ?? '—').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
    </Chip>
  );
}

/* ================================================================== forms */

export function Field({ label, hint, error, children, required }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-semibold text-navy-900">
        {label}
        {required && <span className="ml-0.5 text-chip-bad-fg">*</span>}
      </span>
      {children}
      {hint && !error && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1.5 block text-xs font-medium text-chip-bad-fg">{error}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-xl border border-line bg-slate-50/60 px-3.5 py-2.5 text-sm text-navy-900 outline-none transition placeholder:text-slate-500 hover:border-slate-300 focus:border-teal-brand focus:bg-white focus:ring-4 focus:ring-teal-500/20 disabled:cursor-not-allowed disabled:opacity-60';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, 'ok-select cursor-pointer pr-9', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, p.className)} />;

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full transition duration-200 disabled:opacity-50', checked ? 'bg-teal-deep' : 'bg-slate-300')}
    >
      <span className={cx('inline-block h-[20px] w-[20px] rounded-full bg-white shadow-md transition duration-200', checked ? 'translate-x-[23px]' : 'translate-x-[3px]')} />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('inline-flex cursor-pointer items-center gap-2 text-sm text-navy-900', disabled && 'cursor-not-allowed opacity-60')}>
      <input type="checkbox" className="h-4 w-4 accent-[#0a766c]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/* ================================================================== overlays */

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ok-fade no-print fixed inset-0 z-50 flex items-center justify-center bg-navy-950/45 p-4 backdrop-blur-[3px]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx('ok-pop max-h-[90vh] w-full overflow-y-auto rounded-[22px] border border-white bg-white p-6 shadow-[0_40px_90px_-30px_rgba(7,29,41,0.55)] sm:p-7', wide ? 'max-w-3xl' : 'max-w-lg')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <h3 className="text-lg font-extrabold tracking-tight text-navy-900">{title}</h3>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-slate-100 hover:text-navy-900" aria-label="Close">
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Confirm dialog for an audited admin write. A note (3–500 chars, `adminNoteRequest`) is required by default;
 * `extra` renders more inputs and `canConfirm` adds conditions. Errors from `onConfirm` show inline.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  noteLabel = 'Note (recorded in the audit log)',
  noteRequired = true,
  extra,
  canConfirm = true,
  onConfirm,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  noteLabel?: string;
  noteRequired?: boolean;
  extra?: ReactNode;
  canConfirm?: boolean;
  onConfirm: (note: string) => Promise<unknown> | unknown;
  wide?: boolean;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setNote('');
      setError(null);
    }
  }, [open]);
  const noteOk = !noteRequired || note.trim().length >= 3;
  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={title} wide={wide}>
      {description && <div className="mb-4 text-sm leading-relaxed text-muted">{description}</div>}
      <div className="space-y-4">
        {extra}
        {noteRequired && (
          <Field label={noteLabel} required hint="At least 3 characters." error={note && !noteOk ? 'Too short.' : null}>
            <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        {error ? <ErrorBox error={error} /> : null}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          tone={tone}
          loading={busy}
          disabled={!noteOk || !canConfirm}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConfirm(note.trim());
              onClose();
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

/* ================================================================== data */

export function Table<T>({ rows, cols, empty = 'Nothing here yet.', onRow, rowKey }: { rows: T[] | undefined; cols: { h: string; c: (r: T) => ReactNode; className?: string }[]; empty?: ReactNode; onRow?: (r: T) => void; rowKey?: (r: T, i: number) => string }) {
  if (!rows) return <Spinner />;
  if (!rows.length) return typeof empty === 'string' ? <Empty text={empty} /> : <>{empty}</>;
  return (
    <div className="-mx-2 overflow-x-auto px-2">
      <table className="w-full border-separate border-spacing-0 text-left text-sm">
        <thead>
          <tr>
            {cols.map((c, i) => (
              <th
                key={c.h || `col-${i}`}
                className={cx('border-y border-line bg-slate-50 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-muted first:rounded-l-xl first:border-l last:rounded-r-xl last:border-r', c.className)}
              >
                {c.h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : i} onClick={onRow ? () => onRow(r) : undefined} className={cx('group transition', onRow && 'cursor-pointer')}>
              {cols.map((c, j) => (
                <td key={c.h || `col-${j}`} className={cx('border-b border-slate-100 px-3.5 py-3 align-top text-navy-900 transition group-last:border-0', onRow ? 'group-hover:bg-teal-soft/60' : 'group-hover:bg-slate-50/70', c.className)}>
                  {c.c(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return total ? <p className="mt-4 text-xs text-muted">{total} total</p> : null;
  return (
    <div className="mt-4 flex items-center justify-between gap-3 text-sm">
      <span className="text-xs text-muted">
        Page {page} of {pages} · {total} total
      </span>
      <div className="flex gap-2">
        <Button size="sm" tone="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" tone="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export const Spinner = ({ label = 'Loading' }: { label?: string }) => (
  <div className="flex justify-center py-12" role="status" aria-label={label}>
    <span className="relative flex h-10 w-10 items-center justify-center">
      <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-teal-soft border-t-teal-deep" />
      <span className="h-2 w-2 rounded-full bg-teal-deep" />
    </span>
  </div>
);

export const Empty = ({ text, action, icon = 'inbox', title }: { text: ReactNode; action?: ReactNode; icon?: IconName; title?: string }) => (
  <div className="rounded-[18px] border border-dashed border-slate-300 bg-gradient-to-b from-slate-50 to-white px-6 py-10 text-center">
    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-teal-deep shadow-sm ring-1 ring-slate-200">
      <Icon name={icon} className="h-6 w-6" />
    </span>
    {title && <p className="mt-4 text-sm font-bold text-navy-900">{title}</p>}
    <p className={cx('mx-auto max-w-md text-sm leading-relaxed text-muted', title ? 'mt-1' : 'mt-4')}>{text}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

/** Error state (PRD §16.1). Knows the access codes so the message says what to do. */
export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : '';
  const title =
    code === 'NETWORK'
      ? 'Offline or API unreachable'
      : code === 'FORBIDDEN' || code === 'AGENT_SCOPE'
        ? "You don't have access to this"
        : code === 'COMPLIANCE_REQUEST_REQUIRED'
          ? 'Refused: an approved compliance request is required'
          : code === 'FEATURE_OFF'
            ? 'Feature switched off'
            : null;
  const notImplemented = error instanceof ApiError && error.status === 404 && (code === 'NOT_FOUND' || code.startsWith('HTTP_'));
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-chip-bad-bg/60 p-4 text-sm text-chip-bad-fg">
      <Icon name={code === 'NETWORK' ? 'wifiOff' : 'alert'} className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-bold">{title}</div>}
        <div>{describeError(error)}</div>
        {notImplemented && <div className="mt-1 text-xs">If this keeps happening, the API may not implement this endpoint yet.</div>}
        {code && code !== 'NETWORK' && <div className="mt-1 font-mono text-[11px] opacity-80">{code}</div>}
      </div>
      {onRetry && (
        <Button size="sm" tone="outline" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

/** Loading / error / empty wrapper for a query. */
export function QueryState<T>({ q, children, empty, isEmpty }: { q: { data?: T; error: unknown; isLoading: boolean; refetch: () => unknown }; children: (d: T) => ReactNode; empty?: ReactNode; isEmpty?: (d: T) => boolean }) {
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (q.data === undefined) return null;
  if (isEmpty && isEmpty(q.data) && empty) return <>{empty}</>;
  return <>{children(q.data)}</>;
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" className="mb-5 inline-flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1 shadow-sm">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx('whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition', value === t.id ? 'bg-navy-900 text-white' : 'text-muted hover:bg-slate-50 hover:text-navy-900')}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Notice({ tone = 'info', children, icon }: { tone?: 'info' | 'warn' | 'ok' | 'bad'; children: ReactNode; icon?: IconName }) {
  const t = {
    info: 'border-sky-200 bg-chip-info-bg/70 text-chip-info-fg',
    warn: 'border-amber-200 bg-chip-warn-bg/70 text-chip-warn-fg',
    ok: 'border-green-200 bg-chip-ok-bg/70 text-chip-ok-fg',
    bad: 'border-red-200 bg-chip-bad-bg/70 text-chip-bad-fg',
  }[tone];
  return (
    <div className={cx('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm', t)}>
      <Icon name={icon ?? (tone === 'ok' ? 'check' : 'alert')} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Live indicator for a socket room (NFR-01): live, or polling every 15 s. */
export function LiveBadge({ state }: { state: RoomState }) {
  if (state === 'live')
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-chip-ok-bg px-3 py-1 text-xs font-semibold text-chip-ok-fg">
        <span className="ok-ping relative h-2 w-2 rounded-full bg-ok" /> Live
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-chip-warn-bg px-3 py-1 text-xs font-semibold text-chip-warn-fg" title={state === 'refused' ? 'The live room refused this session' : 'Socket not connected'}>
      <Icon name="clock" className="h-3.5 w-3.5" /> {state === 'connecting' ? 'Connecting…' : 'Refreshing every 15 s'}
    </span>
  );
}

export function KV({ items }: { items: { k: string; v: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.k}>
          <dt className="text-xs font-semibold text-muted">{i.k}</dt>
          <dd className="mt-0.5 break-words text-navy-900">{i.v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ================================================================== brand */

/** The QCut wordmark image (docs/assets/qcut-logo.png). It sits on white: the on-dark variant is a launch dependency (PRD §12). */
export function Logo({ height = 36, plate }: { height?: number; plate?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  const img = <img src="/qcut-logo.png" alt="QCut" height={height} style={{ height, width: 'auto' }} />;
  return plate ? <span className="inline-flex rounded-xl bg-white px-2.5 py-1.5 shadow-[0_6px_18px_-8px_rgba(0,0,0,0.5)]">{img}</span> : img;
}

/* ================================================================== app shell */

export interface NavItem {
  href: string;
  label: string;
  icon?: IconName;
  group?: string;
}

function isActive(path: string, href: string, all: NavItem[]) {
  if (path === href) return true;
  if (!path.startsWith(href + '/')) return false;
  // the longest matching item wins (so /admin doesn't light up for /admin/salons)
  return !all.some((n) => n.href !== href && n.href.length > href.length && (path === n.href || path.startsWith(n.href + '/')));
}

function SideNav({ nav, path, onNavigate }: { nav: NavItem[]; path: string; onNavigate?: () => void }) {
  const groups: { name?: string; items: NavItem[] }[] = [];
  for (const n of nav) {
    const last = groups[groups.length - 1];
    if (last && last.name === n.group) last.items.push(n);
    else groups.push({ name: n.group, items: [n] });
  }
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [path]);
  return (
    <nav ref={navRef} className="ok-scroll flex-1 space-y-5 overflow-y-auto pr-1" aria-label="Main">
      {groups.map((g, gi) => (
        <div key={g.name ?? gi}>
          {g.name && <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-teal-100/60">{g.name}</p>}
          <div className="space-y-0.5">
            {g.items.map((n) => {
              const active = isActive(path, n.href, nav);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={cx('group relative flex items-center gap-3 rounded-xl px-2 py-1.5 text-[13.5px] transition', active ? 'bg-white/[0.12] font-semibold text-white' : 'text-teal-50/80 hover:bg-white/[0.06] hover:text-white')}
                >
                  {active && <span className="absolute -left-4 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-teal-brand" />}
                  <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition', active ? 'bg-teal-brand text-ink' : 'bg-white/[0.06] text-teal-100/80 group-hover:bg-white/10 group-hover:text-white')}>
                    {isIconName(n.icon) ? <Icon name={n.icon} className="h-[17px] w-[17px]" /> : null}
                  </span>
                  <span className="truncate">{n.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="flex items-center gap-2 bg-chip-warn-bg px-4 py-2 text-sm font-semibold text-chip-warn-fg md:px-8" role="status">
      <Icon name="wifiOff" className="h-4 w-4" /> You&apos;re offline. Showing the last loaded data; changes can&apos;t be saved until you reconnect.
    </div>
  );
}

const todayLabel = () => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());

/** App frame: dark navy sidebar with grouped navigation, a top bar and a slide-in drawer on small screens. */
export function Shell({ brand, nav, children, footer, topRight, homeLabel = 'QCut' }: { brand: ReactNode; nav: NavItem[]; children: ReactNode; footer?: ReactNode; topRight?: ReactNode; homeLabel?: string }) {
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [date, setDate] = useState('');
  useEffect(() => setDate(todayLabel()), []);
  useEffect(() => setDrawer(false), [path]);
  const current = nav.find((n) => isActive(path, n.href, nav));

  const sidebar = (onNavigate?: () => void) => (
    <>
      <div className="ok-dots pointer-events-none absolute inset-0 opacity-50" />
      <div className="relative mb-7 px-2">{brand}</div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <SideNav nav={nav} path={path} onNavigate={onNavigate} />
      </div>
      {footer && <div className="relative mt-4 rounded-2xl border border-white/10 bg-white/[0.05] p-3">{footer}</div>}
    </>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="ok-aurora no-print sticky top-0 hidden h-screen w-[264px] shrink-0 flex-col overflow-hidden p-4 text-white md:flex">{sidebar()}</aside>
      {drawer && (
        <div className="ok-fade no-print fixed inset-0 z-50 bg-navy-950/50 backdrop-blur-sm md:hidden" onClick={() => setDrawer(false)}>
          <aside className="ok-aurora ok-slide relative flex h-full w-[280px] flex-col overflow-hidden p-4 text-white" onClick={(e) => e.stopPropagation()}>
            {sidebar(() => setDrawer(false))}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-line bg-white/80 backdrop-blur-xl">
          <div className="flex h-16 items-center gap-3 px-4 md:px-8">
            <button className="flex h-10 w-10 items-center justify-center rounded-xl text-navy-900 ring-1 ring-line md:hidden" onClick={() => setDrawer(true)} aria-label="Open menu">
              <Icon name="menu" className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                {current?.group ?? homeLabel}
                {current && <Icon name="chevron" className="h-3 w-3" />}
              </div>
              <div className="truncate text-[15px] font-bold text-navy-900">{current?.label ?? ''}</div>
            </div>
            <div className="hidden items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-muted lg:flex">
              <Icon name="calendar" className="h-4 w-4 text-teal-deep" />
              {date}
            </div>
            {topRight}
          </div>
          <OfflineBanner />
        </header>
        <main className="ok-main min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
          <div className="mx-auto max-w-[1400px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

/** Signed-in admin chip for the top bar, with a log-out button. */
export function UserChip({ email, role, onLogout }: { email: string; role: string; onLogout: () => void }) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-white py-1.5 pl-1.5 pr-1.5 shadow-sm sm:pr-2">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-[12px] font-extrabold uppercase text-white" aria-hidden>
        {email.slice(0, 1)}
      </span>
      <div className="hidden min-w-0 leading-tight sm:block">
        <div className="max-w-[180px] truncate text-[13px] font-bold text-navy-900">{email}</div>
        <div className="max-w-[180px] truncate text-[11px] text-muted">{role}</div>
      </div>
      <button onClick={onLogout} className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-chip-bad-bg hover:text-chip-bad-fg" aria-label="Log out" title="Log out">
        <Icon name="logout" className="h-4 w-4" />
      </button>
    </div>
  );
}
