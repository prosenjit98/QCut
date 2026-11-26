import { Icon } from '@/components/icons';
import { Container, PLAY_STORE_URL } from './primitives';
import { QueuePhone } from './queue-phone';

export function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="lp-stage relative -mt-16 overflow-hidden pt-16 text-white lg:-mt-[72px] lg:pt-[72px]">
      <div className="lp-dots pointer-events-none absolute inset-0" aria-hidden />
      <Container className="relative grid items-center gap-6 pb-16 pt-10 sm:pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8 lg:pb-24 lg:pt-16">
        <div className="max-w-xl lg:max-w-none">
          <p className="lp-rise inline-flex items-center gap-2 rounded-full bg-white/[0.07] py-1 pl-1.5 pr-3.5 text-[12.5px] font-semibold text-slate-200 ring-1 ring-white/15">
            <span className="rounded-full bg-teal-deep px-2 py-0.5 text-[11px] font-bold text-white">New</span>
            Starting in Kolkata · Android app
          </p>
          <h1 id="hero-title" className="lp-rise mt-6 text-[42px] font-extrabold leading-[1.04] tracking-[-0.035em] [--lp-delay:60ms] sm:text-[58px] lg:text-[68px]">
            Skip the wait
            <br />
            at the <span className="lp-accent">salon.</span>
          </h1>
          <p className="lp-rise mt-6 max-w-[34rem] text-[17px] leading-relaxed text-slate-300 [--lp-delay:120ms] sm:text-lg">
            Join your salon&apos;s walk-in line from your phone, watch your place move live, and walk in just before your turn. For barbershops,
            beauty parlours and unisex salons.
          </p>

          <div className="lp-rise mt-9 flex flex-col gap-3 [--lp-delay:180ms] sm:flex-row sm:items-center">
            <a
              href={PLAY_STORE_URL || '#get-the-app'}
              {...(PLAY_STORE_URL ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="group inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-teal-deep px-7 text-[16px] font-bold text-white shadow-[0_18px_40px_-16px_rgba(20,184,166,0.95)] ring-1 ring-teal-300/30 transition hover:-translate-y-0.5 hover:bg-teal-deeper"
            >
              Get the app
              <Icon name="arrow" className="h-5 w-5 transition group-hover:translate-x-0.5" strokeWidth={2.2} />
            </a>
            <a
              href="#owners"
              className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-white/[0.06] px-7 text-[16px] font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/[0.12]"
            >
              <Icon name="store" className="h-5 w-5 text-teal-300" />
              For salon owners
            </a>
          </div>
          {!PLAY_STORE_URL && (
            <p className="lp-rise mt-3 text-[13px] text-slate-400 [--lp-delay:200ms]">Coming soon on Google Play. iPhone later.</p>
          )}

          <ul className="lp-rise mt-10 flex flex-wrap gap-x-7 gap-y-3 text-[14px] text-slate-300 [--lp-delay:240ms]">
            <li className="flex items-center gap-2">
              <Check />
              Free for customers
            </li>
            <li className="flex items-center gap-2">
              <Check />
              Phone number sign-in, no password
            </li>
            <li className="flex items-center gap-2">
              <Check />
              <span>
                English, <span lang="bn">বাংলা</span>, <span lang="hi">हिन्दी</span>
              </span>
            </li>
          </ul>
        </div>

        <div className="lp-rise [--lp-delay:150ms]">
          <QueuePhone />
        </div>
      </Container>
    </section>
  );
}

function Check() {
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-400/15 text-teal-300 ring-1 ring-teal-300/30">
      <Icon name="check" className="h-3 w-3" strokeWidth={3} />
    </span>
  );
}
