import Link from 'next/link';
import { MobileMenu } from './mobile-menu';
import { NAV } from './primitives';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-navy-950/85 backdrop-blur-xl supports-[backdrop-filter]:bg-navy-950/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:h-[72px]">
        <a href="#top" className="flex shrink-0 items-center rounded-lg" aria-label="QCut, back to top">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/qcut-wordmark-dark.png" alt="QCut" width={294} height={134} className="h-9 w-auto lg:h-10" />
        </a>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white">
              {n.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link href="/login" className="hidden rounded-lg px-2 py-2 text-[13px] font-medium text-slate-400 transition hover:text-white md:inline-block">
            Staff sign in
          </Link>
          <a
            href="#get-the-app"
            className="inline-flex h-10 items-center rounded-full bg-teal-deep px-4 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgba(20,184,166,0.9)] ring-1 ring-teal-400/30 transition hover:bg-teal-deeper"
          >
            Get the app
          </a>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
