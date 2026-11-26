'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Icon } from '@/components/icons';
import { NAV } from './primitives';

/**
 * Phone-width navigation: a <details> disclosure (works without JavaScript); the script only closes it after a
 * link is chosen, on Escape, or on a click outside.
 */
export function MobileMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => ref.current?.removeAttribute('open');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) {
        close();
        ref.current.querySelector('summary')?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, []);

  return (
    <details ref={ref} className="lp-menu relative md:hidden">
      <summary
        aria-label="Menu"
        className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-white ring-1 ring-white/15 transition hover:bg-white/10"
      >
        <span className="lp-menu-open">
          <Icon name="menu" className="h-5 w-5" />
        </span>
        <span className="lp-menu-close">
          <Icon name="close" className="h-5 w-5" />
        </span>
      </summary>
      <nav
        aria-label="Main"
        className="absolute right-0 top-[calc(100%+10px)] w-64 rounded-2xl border border-white/10 bg-navy-950/95 p-2 shadow-2xl backdrop-blur-xl"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) ref.current?.removeAttribute('open');
        }}
      >
        {NAV.map((n) => (
          <a key={n.href} href={n.href} className="block rounded-xl px-4 py-3 text-[15px] font-semibold text-slate-200 transition hover:bg-white/10 hover:text-white">
            {n.label}
          </a>
        ))}
        <div className="my-2 h-px bg-white/10" />
        <Link href="/login" className="block rounded-xl px-4 py-3 text-sm font-medium text-slate-400 transition hover:bg-white/10 hover:text-white">
          Staff sign in
        </Link>
      </nav>
    </details>
  );
}
