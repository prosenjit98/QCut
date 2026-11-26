import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/ui';
import { LANG_NAMES, LEGAL_LANGS, LEGAL_PAGES, LEGAL_UI } from '@/content/legal';

export const metadata: Metadata = { title: 'Legal', robots: { index: true, follow: true } };

/** Index of the public legal pages in every language. */
export default function LegalIndex() {
  return (
    <main className="mx-auto min-h-screen max-w-4xl px-5 py-10">
      <Logo height={36} />
      <h1 className="mt-6 text-2xl font-extrabold text-navy-900">Legal · আইনি · कानूनी</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {LEGAL_LANGS.map((l) => (
          <section key={l} lang={l} className="rounded-2xl border border-line bg-white p-5">
            <h2 className="font-bold text-navy-900">{LANG_NAMES[l]}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {LEGAL_PAGES.map((p) => (
                <li key={p}>
                  <Link href={`/legal/${l}/${p}`} className="font-semibold text-teal-deep underline-offset-4 hover:underline">
                    {LEGAL_UI[l].nav[p]}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
