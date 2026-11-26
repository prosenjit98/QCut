import Link from 'next/link';
import { Container, LEGAL_LINKS, NAV } from './primitives';

export function SiteFooter() {
  return (
    <footer className="bg-navy-950 text-slate-300">
      <Container className="py-14">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/qcut-wordmark-dark.png" alt="QCut" width={294} height={134} className="h-11 w-auto" />
            <p className="mt-4 max-w-xs text-[14px] leading-relaxed text-slate-400">
              Live walk-in queues for barbershops, beauty parlours and unisex salons. Starting in Kolkata.
            </p>
          </div>
          <nav aria-label="Product">
            <h2 className="text-[12px] font-bold uppercase tracking-[0.16em] text-slate-400">Product</h2>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              {NAV.map((n) => (
                <li key={n.href}>
                  <a href={n.href} className="rounded transition hover:text-white">
                    {n.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Legal">
            <h2 className="text-[12px] font-bold uppercase tracking-[0.16em] text-slate-400">Legal</h2>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              {LEGAL_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="rounded transition hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-12 flex flex-col gap-3 border-t border-white/10 pt-6 text-[13px] text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} QCut. Made for Kolkata&apos;s salons and parlours.</p>
          <Link href="/login" className="rounded text-slate-400 underline-offset-4 transition hover:text-white hover:underline">
            Staff sign in
          </Link>
        </div>
      </Container>
    </footer>
  );
}
