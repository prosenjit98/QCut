import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/icons';
import { Container, SectionHeading } from './primitives';

const STEPS: { n: string; icon: IconName; title: string; body: string; demo: ReactNode }[] = [
  {
    n: '1',
    icon: 'map',
    title: 'Find a salon nearby',
    body: 'See salons around you on a map or a list: open now or not, how many are in line, a wait range, hours and services with durations.',
    demo: <FindDemo />,
  },
  {
    n: '2',
    icon: 'ticket',
    title: "Join today's line",
    body: "Join from where you are, within the salon's area. You get a token, your place in line and an “Arrive by” time.",
    demo: <JoinDemo />,
  },
  {
    n: '3',
    icon: 'bell',
    title: 'Walk in on your turn',
    body: "We alert you when you're near the front, then “It's your turn — please come in.” Afterwards, rate the visit in a tap.",
    demo: <TurnDemo />,
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="lp-soft py-20 sm:py-28">
      <Container>
        <SectionHeading
          id="how-title"
          eyebrow="For customers"
          title="Wait where you like. Walk in on time."
          lede="No more guessing how long the bench will take, or losing your place because you stepped out. QCut keeps your place in the salon's real walk-in line."
          center
        />
        <ol className="mt-14 grid gap-6 md:grid-cols-3 lg:gap-8">
          {STEPS.map((s) => (
            <li key={s.n} className="lp-reveal lp-card group relative flex flex-col overflow-hidden rounded-[24px] border border-slate-200/70 bg-white">
              <div className="relative flex h-[196px] items-center justify-center overflow-hidden bg-gradient-to-br from-mint to-teal-soft/70 px-6" aria-hidden>
                <div className="absolute inset-0 bg-[radial-gradient(rgba(10,118,108,0.09)_1px,transparent_1px)] [background-size:16px_16px]" />
                <div className="relative w-full max-w-[260px] transition duration-300 group-hover:-translate-y-1">{s.demo}</div>
              </div>
              <div className="flex flex-1 flex-col p-6 sm:p-7">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-950 text-[15px] font-extrabold text-white tabular-nums">{s.n}</span>
                  <h3 className="text-[19px] font-bold tracking-tight text-navy-950">{s.title}</h3>
                </div>
                <p className="mt-3 text-[15px] leading-relaxed text-muted">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

/* ---------------------------------------------------------------- step illustrations */

function FindDemo() {
  return (
    <div className="space-y-2">
      <MiniSalon name="Unisex salon" meta="0.6 km · Open" line="2 in line" wait="5–15 min" active />
      <MiniSalon name="Beauty parlour" meta="1.1 km · Open" line="4 in line" wait="20–30 min" />
    </div>
  );
}

function MiniSalon({ name, meta, line, wait, active }: { name: string; meta: string; line: string; wait: string; active?: boolean }) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-[0_10px_24px_-16px_rgba(7,29,41,0.45)] ring-1 ${active ? 'ring-teal-brand/60' : 'ring-slate-200/80'}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-teal-300">
        <Icon name="scissors" className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-bold text-navy-950">{name}</p>
        <p className="text-[11px] text-muted">{meta}</p>
      </div>
      <div className="text-right">
        <p className="text-[11px] font-bold text-navy-950">{line}</p>
        <p className="text-[11px] font-semibold text-teal-deep">{wait}</p>
      </div>
    </div>
  );
}

function JoinDemo() {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-[0_14px_30px_-18px_rgba(7,29,41,0.5)] ring-1 ring-slate-200/80">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1 rounded-full bg-chip-ok-bg px-2 py-0.5 text-[10.5px] font-bold text-chip-ok-fg">
          <Icon name="check" className="h-3 w-3" strokeWidth={3} />
          You&apos;re in
        </span>
        <span className="text-[11px] text-muted">Token</span>
      </div>
      <div className="mt-1 flex items-end justify-between">
        <p className="text-[13px] font-semibold text-navy-950">
          You&apos;re <span className="font-extrabold">4th</span> in line
        </p>
        <p className="text-[34px] font-extrabold leading-none tracking-tight text-navy-950 tabular-nums">#12</p>
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-mint px-3 py-2 text-[12px] font-bold text-navy-950">
        <Icon name="clock" className="h-4 w-4 text-teal-deep" strokeWidth={2} />
        Arrive by 4:40 PM
      </div>
    </div>
  );
}

function TurnDemo() {
  return (
    <div className="rounded-2xl bg-navy-950 p-4 text-center text-white shadow-[0_18px_34px_-18px_rgba(7,29,41,0.8)]">
      <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-teal-deep ring-4 ring-teal-400/20">
        <Icon name="bell" className="h-5 w-5" strokeWidth={2} />
      </span>
      <p className="mt-2.5 text-[15px] font-extrabold tracking-tight">It&apos;s your turn</p>
      <p className="text-[12px] text-slate-300">Please come in</p>
      <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-teal-100 tabular-nums">
        <Icon name="clock" className="h-3 w-3" strokeWidth={2.2} />
        4:59 left
      </p>
    </div>
  );
}
