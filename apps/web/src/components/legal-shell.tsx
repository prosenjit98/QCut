import Link from 'next/link';
import type { ReactNode } from 'react';
import { LANG_NAMES, LEGAL_LANGS, LEGAL_PAGES, LEGAL_UI, type Block, type LegalDoc, type LegalLang, type LegalPage } from '@/content/legal';
import { Logo } from './ui';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Public legal-page frame: no login, no admin chrome. Language switcher + links between the four pages. */
export function LegalShell({ lang, page, children }: { lang: LegalLang; page: LegalPage; children: ReactNode }) {
  const ui = LEGAL_UI[lang];
  return (
    <div lang={lang} className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <Link href={`/legal/${lang}/privacy`} aria-label="QCut">
            <Logo height={34} />
          </Link>
          <nav aria-label={ui.language} className="flex items-center gap-1 rounded-xl border border-line bg-slate-50 p-1 text-sm">
            {LEGAL_LANGS.map((l) => (
              <Link
                key={l}
                href={`/legal/${l}/${page}`}
                hrefLang={l}
                lang={l}
                aria-current={l === lang ? 'true' : undefined}
                className={cx('rounded-lg px-3 py-1.5 font-semibold transition', l === lang ? 'bg-navy-900 text-white' : 'text-muted hover:bg-white hover:text-navy-900')}
              >
                {LANG_NAMES[l]}
              </Link>
            ))}
          </nav>
        </div>
        <nav className="mx-auto flex max-w-4xl gap-1 overflow-x-auto px-5 pb-3 text-sm" aria-label="Legal">
          {LEGAL_PAGES.map((p) => (
            <Link
              key={p}
              href={`/legal/${lang}/${p}`}
              aria-current={p === page ? 'page' : undefined}
              className={cx('whitespace-nowrap rounded-lg px-3 py-1.5 font-semibold transition', p === page ? 'bg-teal-soft text-teal-deep' : 'text-muted hover:text-navy-900')}
            >
              {ui.nav[p]}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8">{children}</main>
      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-5 py-5 text-xs text-muted">
          <div>
            <div>{ui.lastUpdated}</div>
            <div className="mt-1 font-semibold text-chip-warn-fg">{ui.draftNote}</div>
          </div>
          <Link href="/login" className="font-semibold text-muted underline-offset-4 hover:text-teal-deep hover:underline">
            {ui.staffLink}
          </Link>
        </div>
      </footer>
    </div>
  );
}

function renderBlock(b: Block, i: number) {
  if ('p' in b) return <p key={i}>{b.p}</p>;
  if ('ul' in b)
    return (
      <ul key={i}>
        {b.ul.map((li, j) => (
          <li key={j}>{li}</li>
        ))}
      </ul>
    );
  const hasHead = b.table.head.some(Boolean);
  return (
    <div key={i} className="overflow-x-auto">
      <table>
        {hasHead && (
          <thead>
            <tr>
              {b.table.head.map((h, j) => (
                <th key={j}>{h}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {b.table.rows.map((r, j) => (
            <tr key={j}>
              {r.map((c, k) => (hasHead || k > 0 ? <td key={k}>{c}</td> : <th key={k}>{c}</th>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A legal document rendered with the .legal-prose styles. `after` renders below the intro-level content. */
export function LegalArticle({ doc, after }: { doc: LegalDoc; after?: ReactNode }) {
  return (
    <article className="legal-prose rounded-[20px] border border-slate-200/70 bg-white p-6 shadow-sm sm:p-9">
      <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-navy-900">{doc.title}</h1>
      <p>{doc.intro}</p>
      {doc.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.blocks.map(renderBlock)}
        </section>
      ))}
      {after}
    </article>
  );
}
