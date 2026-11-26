import { Icon, type IconName } from '@/components/icons';
import { cx } from './primitives';

/**
 * Hero illustration, echoing the app's welcome-screen "live queue ticket": a phone on the customer's My queue
 * screen (token, people ahead, wait range, progress, the line as tokens, Arrive by, I'm here), a Near alert and a
 * "we'll alert you" chip floating around it. Pure HTML/CSS, announced to screen readers as one image.
 */
export function QueuePhone() {
  return (
    <div
      role="img"
      aria-label="Illustration of the QCut app: token number 12, 3 people ahead, a 10 to 20 minute wait, arrive by 4:40 PM, with an alert saying you're near the front."
      className="relative mx-auto h-[600px] w-full max-w-[460px] sm:h-[640px]"
    >
      {/* glow + frosted back card */}
      <div className="lp-glow absolute left-1/2 top-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full" />
      <div className="absolute left-1/2 top-[46%] h-[440px] w-[250px] -translate-y-1/2 translate-x-[-18%] rotate-[8deg] rounded-[40px] border border-white/10 bg-white/[0.05] backdrop-blur-sm sm:w-[270px]" />

      {/* phone */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="lp-device w-[278px] rounded-[46px] bg-gradient-to-b from-[#24414f] via-[#0f2733] to-[#0a1d27] p-[9px] sm:w-[296px]">
          <div className="relative h-[566px] overflow-hidden rounded-[38px] bg-canvas sm:h-[600px]">
            <Screen />
          </div>
        </div>
      </div>

      {/* Near alert */}
      <div className="lp-float absolute right-0 top-0 z-10 w-[204px] sm:w-[236px] lg:right-[-28px]">
        <div className="lp-float-shadow rounded-2xl border border-white/60 bg-white/95 p-3 backdrop-blur">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-deep text-white">
              <Icon name="bell" className="h-3.5 w-3.5" strokeWidth={2.2} />
            </span>
            <span className="text-[11px] font-semibold text-muted">QCut · now</span>
          </div>
          <p className="mt-2 text-[13.5px] font-bold leading-snug text-navy-950">You&apos;re near the front</p>
          <p className="mt-0.5 text-[12px] leading-snug text-muted">Head over now. Arrive by 4:40 PM.</p>
        </div>
      </div>

      {/* we'll alert you */}
      <div className="lp-float-slow absolute bottom-[13.5%] left-0 z-10 lg:left-[-24px]">
        <div className="lp-float-shadow flex items-center gap-2 rounded-full bg-[#e9fbf7] py-2 pl-2 pr-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-deep text-white">
            <Icon name="bell" className="h-4 w-4" strokeWidth={2} />
          </span>
          <span className="text-[13px] font-bold text-navy-950">We&apos;ll alert you at your turn</span>
        </div>
      </div>
    </div>
  );
}

function Screen() {
  return (
    <div className="flex h-full flex-col">
      {/* navy top */}
      <div className="relative bg-gradient-to-b from-navy-950 to-navy-900 px-5 pb-16 pt-3 text-white">
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/90">
          <span className="tabular-nums">4:18</span>
          <span className="absolute left-1/2 top-2.5 h-[22px] w-[86px] -translate-x-1/2 rounded-full bg-black" />
          <span className="flex items-center gap-1.5">
            <Bars />
            <span className="inline-flex h-[10px] w-[20px] items-center rounded-[3px] border border-white/70 p-[1.5px]">
              <span className="h-full w-[70%] rounded-[1.5px] bg-white" />
            </span>
          </span>
        </div>
        <p className="mt-6 text-[10.5px] font-bold uppercase tracking-[0.18em] text-teal-200/90">My queue</p>
        <p className="mt-1 text-[17px] font-bold tracking-tight">Your neighbourhood salon</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-slate-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Open till 9 PM · 1.2 km
        </p>
      </div>

      {/* ticket */}
      <div className="relative -mt-12 px-4">
        <div className="lp-float-shadow rounded-[24px] bg-white px-4 pb-4 pt-3.5 [--lp-notch:#f2f7f7]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-chip-ok-fg">
              <span className="ok-ping relative h-2 w-2 rounded-full bg-emerald-500" />
              Live <span className="font-medium text-muted">· 20 s ago</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-chip-info-bg px-2 py-0.5 text-[10.5px] font-bold text-chip-info-fg">
              <Icon name="clock" className="h-3 w-3" strokeWidth={2.2} />
              Waiting
            </span>
          </div>
          <p className="mt-1.5 text-[11px] font-medium text-muted">Your token</p>
          <p className="text-[52px] font-extrabold leading-[1] tracking-[-0.04em] text-navy-950 tabular-nums">#12</p>
          <div className="lp-perf my-1" aria-hidden>
            <span />
            <span />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Stat icon="users" text="3 ahead of you" />
            <Stat icon="clock" text="10–20 min" />
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e3f2ef]">
            <div className="lp-progress lp-bar h-full w-[68%] rounded-full" />
          </div>
          <div className="mt-3 flex items-center">
            {[
              ['9', 'bg-sky-100 text-sky-800'],
              ['10', 'bg-amber-100 text-amber-800'],
              ['11', 'bg-emerald-100 text-emerald-800'],
            ].map(([n, c], i) => (
              <span key={n} className={cx('flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold tabular-nums', c, i > 0 && '-ml-2')}>
                {n}
              </span>
            ))}
            <Icon name="arrow" className="mx-1.5 h-3.5 w-3.5 text-slate-400" strokeWidth={2.2} />
            <span className="rounded-full bg-teal-deep px-2.5 py-1 text-[11px] font-bold text-white">You</span>
          </div>
        </div>
      </div>

      {/* arrive by */}
      <div className="mt-3 px-4">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-deep">
            <Icon name="pin" className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-navy-950">Arrive by 4:40 PM</p>
            <p className="text-[11px] leading-snug text-muted">We&apos;ll tell you when you&apos;re near the front</p>
          </div>
        </div>
      </div>

      <div className="mt-3 px-4">
        <div className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-teal-deep text-[14px] font-bold text-white shadow-[0_10px_20px_-12px_rgba(10,118,108,0.9)]">
          <Icon name="pin" className="h-4 w-4" strokeWidth={2.2} />
          I&apos;m here
        </div>
      </div>

      {/* tab bar */}
      <div className="mt-auto border-t border-slate-200/80 bg-white px-3 pb-4 pt-2">
        <div className="grid grid-cols-4 text-center text-[9.5px] font-semibold">
          {(
            [
              ['search', 'Explore'],
              ['ticket', 'My queue'],
              ['history', 'History'],
              ['user', 'Account'],
            ] as [IconName, string][]
          ).map(([icon, label]) => {
            const on = label === 'My queue';
            return (
              <span key={label} className={cx('flex flex-col items-center gap-1', on ? 'text-teal-deep' : 'text-slate-400')}>
                <span className={cx('flex h-7 w-11 items-center justify-center rounded-full', on && 'bg-teal-soft')}>
                  <Icon name={icon} className="h-[17px] w-[17px]" strokeWidth={on ? 2.2 : 1.8} />
                </span>
                {label}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, text }: { icon: IconName; text: string }) {
  return (
    <span className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
      <Icon name={icon} className="h-4 w-4 text-teal-deep" strokeWidth={2} />
      {text}
    </span>
  );
}

function Bars() {
  return (
    <span className="flex items-end gap-[2px]" aria-hidden>
      {[4, 6, 8, 10].map((h) => (
        <span key={h} className="w-[3px] rounded-[1px] bg-white/90" style={{ height: h }} />
      ))}
    </span>
  );
}
