import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/icons';
import { Container, SectionHeading, cx } from './primitives';

type Feature = { icon: IconName; title: string; body: string; wide?: boolean; visual?: ReactNode };

const FEATURES: Feature[] = [
  {
    icon: 'clock',
    title: 'Live position and wait',
    body: 'Your place in line and a wait range, updated live as the salon works through the line. A range, honestly, never a promise.',
    wide: true,
    visual: <WaitVisual />,
  },
  { icon: 'bell', title: 'Turn alerts', body: 'A heads-up when you’re near the front, then a full-screen “please come in”. Optional WhatsApp or SMS backup.' },
  { icon: 'check', title: 'Fair order', body: 'App customers and walk-ins share one line. No chair is reserved: the first free chair takes the next person.' },
  { icon: 'chair', title: 'Multi-chair', body: 'From 1 to 20 chairs, each Free or Busy. Change today’s working chairs any time.' },
  {
    icon: 'language',
    title: 'Three languages',
    body: 'The whole app works in English, Bengali and Hindi. Pick yours on the first screen and change it any time.',
    wide: true,
    visual: <LanguageVisual />,
  },
  { icon: 'pin', title: 'Location-checked joins', body: 'Join from within the salon’s area and tap I’m here when you arrive, so places go to people who are really coming.' },
  { icon: 'star', title: 'Honest feedback', body: 'Rate only visits that happened. Comments go privately to the salon; a public average shows from 5 ratings.' },
  { icon: 'store', title: 'Phone or counter tablet', body: 'Owners run the board on a phone, or a tablet in board mode that keeps the screen on. Two devices, one live line.' },
  {
    icon: 'shield',
    title: 'Privacy built in',
    body: 'Salons never see your phone number and names are never shown publicly. Women’s parlours get a privacy board by default: token and initial only.',
    wide: true,
    visual: <PrivacyVisual />,
  },
];

export function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="lp-soft py-20 sm:py-28">
      <Container>
        <SectionHeading
          id="features-title"
          eyebrow="Features"
          title="Everything a walk‑in line needs. Nothing it doesn’t."
          lede="No appointments, no deposits, no staff calendars. Just one fair, live line for today, built for neighbourhood salons and parlours."
          center
        />
        <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
          {FEATURES.map((f) => (
            <li
              key={f.title}
              className={cx(
                'lp-reveal lp-card group relative flex flex-col overflow-hidden rounded-[22px] border border-slate-200/70 bg-white p-6 transition duration-300 hover:-translate-y-0.5 hover:border-teal-brand/40',
                f.wide && 'sm:col-span-2',
              )}
            >
              <div className={cx('flex h-full gap-6', f.wide ? 'flex-col md:flex-row md:items-center' : 'flex-col')}>
                <div className="flex-1">
                  <div className="flex items-center gap-4 sm:block">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-950 text-teal-300 shadow-[0_8px_18px_-10px_rgba(7,29,41,0.8)]">
                      <Icon name={f.icon} className="h-5 w-5" />
                    </span>
                    <h3 className="text-[17px] font-bold tracking-tight text-navy-950 sm:mt-5">{f.title}</h3>
                  </div>
                  <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{f.body}</p>
                </div>
                {f.visual && (
                  <div className="md:w-[50%]" aria-hidden>
                    {f.visual}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function WaitVisual() {
  return (
    <div className="rounded-2xl bg-mint p-4 ring-1 ring-slate-200/70">
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">Your wait</span>
        <span className="text-[11px] font-semibold text-muted">Updated 20 s ago</span>
      </div>
      <p className="mt-1 text-[26px] font-extrabold tracking-tight text-navy-950 tabular-nums">10–20 min</p>
      <div className="mt-3 flex items-center gap-1.5">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={cx('h-2 flex-1 rounded-full', i < 3 ? 'lp-progress' : i === 3 ? 'bg-teal-deep' : 'bg-slate-200')} />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] font-semibold text-muted">
        <span>3 ahead</span>
        <span className="text-teal-deep">You · #12</span>
      </div>
    </div>
  );
}

function LanguageVisual() {
  return (
    <div className="space-y-2">
      {(
        [
          ['en', 'English', 'Skip the wait at the salon.'],
          ['bn', 'বাংলা', 'সেলুনে বসে আর অপেক্ষা নয়।'],
          ['hi', 'हिन्दी', 'सैलून में इंतज़ार अब नहीं।'],
        ] as const
      ).map(([l, name, line], i) => (
        <div key={l} lang={l} className={cx('flex items-center gap-3 rounded-xl px-3 py-2 ring-1', i === 1 ? 'bg-navy-950 text-white ring-navy-950' : 'bg-white ring-slate-200/80')}>
          <span className={cx('w-12 shrink-0 text-[12px] font-bold', i === 1 ? 'text-teal-300' : 'text-teal-deep')}>{name}</span>
          <span className={cx('text-[13px] font-semibold leading-snug', i === 1 ? 'text-white' : 'text-navy-950')}>{line}</span>
        </div>
      ))}
    </div>
  );
}

function PrivacyVisual() {
  return (
    <div className="rounded-2xl bg-mint p-3 ring-1 ring-slate-200/70">
      <p className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">Privacy board</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {['#21 · M', '#22 · S', '#23 · R'].map((t) => (
          <span key={t} className="rounded-xl bg-white px-2 py-2.5 text-center text-[13px] font-bold text-navy-950 ring-1 ring-slate-200/80 tabular-nums">
            {t}
          </span>
        ))}
      </div>
      <p className="mt-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold text-muted">
        <Icon name="lock" className="h-3.5 w-3.5 text-teal-deep" />
        Phone numbers are never shown to the salon
      </p>
    </div>
  );
}
