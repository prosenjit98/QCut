import { Faq } from './faq';
import { Features } from './features';
import { FinalCta } from './final-cta';
import { ForOwners } from './for-owners';
import { Hero } from './hero';
import { HowItWorks } from './how-it-works';
import { Kolkata } from './kolkata';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';
import './landing.css';

/** The public landing page at `/`. Static server components; the only client code is the phone-width menu. */
export function Landing() {
  return (
    <div className="lp-root min-h-screen bg-canvas text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-navy-950"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <HowItWorks />
        <ForOwners />
        <Features />
        <Kolkata />
        <Faq />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}
