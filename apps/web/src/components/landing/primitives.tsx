import type { ReactNode } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/**
 * Google Play listing. NEXT_PUBLIC_* values are inlined at build time; while it's unset the page says
 * "Coming soon on Google Play" instead of linking anywhere (no store badge claims availability).
 */
export const PLAY_STORE_URL = (process.env.NEXT_PUBLIC_PLAY_STORE_URL ?? '').trim();

export const NAV = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#owners', label: 'For salon owners' },
  { href: '#features', label: 'Features' },
  { href: '#kolkata', label: 'Kolkata' },
  { href: '#faq', label: 'FAQ' },
] as const;

export const LEGAL_LINKS = [
  { href: '/privacy', label: 'Privacy notice' },
  { href: '/terms', label: 'Terms of use' },
  { href: '/grievance', label: 'Grievance officer' },
  { href: '/delete-account', label: 'Delete your account' },
] as const;

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('mx-auto w-full max-w-7xl px-5 sm:px-8', className)}>{children}</div>;
}

export function Eyebrow({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <p
      className={cx(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em]',
        dark ? 'bg-white/[0.07] text-teal-200 ring-1 ring-white/15' : 'bg-teal-soft text-teal-deep ring-1 ring-teal-100',
      )}
    >
      {children}
    </p>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  lede,
  dark,
  center,
  id,
}: {
  eyebrow: string;
  title: ReactNode;
  lede?: ReactNode;
  dark?: boolean;
  center?: boolean;
  id?: string;
}) {
  return (
    <div className={cx('max-w-2xl', center && 'mx-auto text-center')}>
      <Eyebrow dark={dark}>{eyebrow}</Eyebrow>
      <h2 id={id} className={cx('mt-4 text-[30px] font-extrabold leading-[1.12] tracking-[-0.025em] text-balance sm:text-[40px]', dark ? 'text-white' : 'text-navy-950')}>
        {title}
      </h2>
      {lede && <p className={cx('mt-4 text-[17px] leading-relaxed text-pretty', dark ? 'text-slate-300' : 'text-muted')}>{lede}</p>}
    </div>
  );
}

/** A plain triangle "play" glyph (not the Google Play trademark). */
function PlayGlyph({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M6 3.8v16.4a1 1 0 0 0 1.5.86l13.4-8.2a1 1 0 0 0 0-1.72L7.5 2.94A1 1 0 0 0 6 3.8z" fill="currentColor" />
    </svg>
  );
}

/**
 * The store button. With a listing URL it links out; without one it's a non-interactive "Coming soon" tile.
 */
export function PlayButton({ className }: { className?: string }) {
  const inner = (
    <>
      <PlayGlyph className="h-6 w-6 shrink-0" />
      <span className="flex flex-col text-left leading-tight">
        <span className="text-[11px] font-medium text-slate-300">{PLAY_STORE_URL ? 'Get it on' : 'Coming soon on'}</span>
        <span className="text-[17px] font-bold tracking-tight">Google Play</span>
      </span>
    </>
  );
  const base = 'inline-flex min-h-[56px] items-center gap-3 rounded-2xl px-5 py-2 text-white';
  if (PLAY_STORE_URL) {
    return (
      <a
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={cx(base, 'bg-navy-950 ring-1 ring-white/20 transition hover:-translate-y-0.5 hover:bg-black', className)}
      >
        {inner}
        <span className="sr-only"> (opens the QCut listing on Google Play)</span>
      </a>
    );
  }
  return (
    <span className={cx(base, 'cursor-default bg-navy-950/90 ring-1 ring-white/15', className)}>{inner}</span>
  );
}
