import { Icon } from '@/components/icons';
import { Container, PLAY_STORE_URL, PlayButton } from './primitives';

export function FinalCta() {
  return (
    <section id="get-the-app" aria-labelledby="cta-title" className="lp-soft py-20 sm:py-24">
      <Container>
        <div className="lp-band lp-reveal relative overflow-hidden rounded-[32px] px-6 py-14 text-center text-white shadow-[0_40px_80px_-40px_rgba(7,29,41,0.7)] sm:px-12 sm:py-20">
          <div className="lp-dots pointer-events-none absolute inset-0" aria-hidden />
          <div className="lp-glow pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[620px] -translate-x-1/2 rounded-full opacity-60" aria-hidden />
          <div className="relative mx-auto max-w-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/qcut-wordmark-dark.png" alt="" width={294} height={134} className="mx-auto h-14 w-auto sm:h-16" />
            <h2 id="cta-title" className="mt-6 text-[34px] font-extrabold leading-[1.08] tracking-[-0.03em] text-balance sm:text-[48px]">
              Your turn, on time.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[17px] leading-relaxed text-slate-300">
              {PLAY_STORE_URL
                ? 'Get QCut on Android: free for customers, and simple enough to run a busy Sunday for salon owners.'
                : 'QCut is coming soon to Android: free for customers, and simple enough to run a busy Sunday for salon owners.'}
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <PlayButton />
              <a
                href="#owners"
                className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl bg-white/[0.06] px-6 text-[15px] font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/[0.12]"
              >
                <Icon name="store" className="h-5 w-5 text-teal-300" />
                For salon owners
              </a>
            </div>
            <p className="mt-6 text-[13px] text-slate-400">
              Android first, iPhone later · English, <span lang="bn">বাংলা</span>, <span lang="hi">हिन्दी</span>
            </p>
          </div>
        </div>
      </Container>
    </section>
  );
}
