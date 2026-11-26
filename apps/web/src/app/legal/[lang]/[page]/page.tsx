import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DeletionForm } from '@/components/deletion-form';
import { LegalArticle, LegalShell } from '@/components/legal-shell';
import { LEGAL_DOCS, LEGAL_LANGS, LEGAL_PAGES, isLegalLang, isLegalPage } from '@/content/legal';

type Params = Promise<{ lang: string; page: string }>;

/** 3 languages × 4 pages, all prerendered at build time (public, no login). */
export function generateStaticParams() {
  return LEGAL_LANGS.flatMap((lang) => LEGAL_PAGES.map((page) => ({ lang, page })));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { lang, page } = await params;
  if (!isLegalLang(lang) || !isLegalPage(page)) return {};
  return {
    title: LEGAL_DOCS[lang][page].title,
    robots: { index: true, follow: true },
    alternates: { languages: Object.fromEntries(LEGAL_LANGS.map((l) => [l, `/legal/${l}/${page}`])) },
  };
}

export default async function LegalPageRoute({ params }: { params: Params }) {
  const { lang, page } = await params;
  if (!isLegalLang(lang) || !isLegalPage(page)) notFound();
  return (
    <LegalShell lang={lang} page={page}>
      <LegalArticle doc={LEGAL_DOCS[lang][page]} after={page === 'delete-account' ? <DeletionForm lang={lang} /> : undefined} />
    </LegalShell>
  );
}
