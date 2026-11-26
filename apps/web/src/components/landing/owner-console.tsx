import { Icon, type IconName } from '@/components/icons';
import { cx } from './primitives';

/**
 * Owner queue-console illustration (QUE-02): board header with counters, chairs as FREE / BUSY, the called
 * person in "Up next" with their grace countdown, the waiting line, the one-tap walk-in and an Undo snackbar.
 */
export function OwnerConsole() {
  return (
    <div
      role="img"
      aria-label="Illustration of the QCut owner console: chair 1 busy with token 9, chair 2 free, chair 3 busy with a walk-in; token 11 is called and three people are waiting; a one-tap walk-in button and an undo bar."
      className="relative mx-auto w-full max-w-[600px]"
    >
      <div className="lp-glow absolute -inset-10 rounded-full opacity-50" />
      <div className="lp-device relative rounded-[30px] bg-gradient-to-b from-[#24414f] to-[#0a1d27] p-2 sm:p-2.5">
        <div className="overflow-hidden rounded-[22px] bg-canvas">
          {/* board header */}
          <div className="bg-gradient-to-br from-navy-950 to-navy-800 px-4 pb-4 pt-3.5 text-white sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-300/30">
                  <span className="ok-ping relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Open
                </span>
                <span className="text-[12px] font-semibold text-slate-300">Today</span>
              </div>
              <span className="text-[13px] font-bold tabular-nums text-white/90">4:32 PM</span>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {(
                [
                  ['Waiting', '3'],
                  ['Serving', '2'],
                  ['Done', '11'],
                  ['Missed', '0'],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-xl bg-white/[0.07] px-2 py-1.5 ring-1 ring-white/10">
                  <p className="text-[17px] font-extrabold leading-tight tabular-nums">{v}</p>
                  <p className="text-[10px] font-medium text-slate-300">{k}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 p-3 sm:p-4">
            {/* chairs */}
            <div>
              <Label>Chairs</Label>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Chair n={1} token="#9" who="R." min="14 min" />
                <Chair n={2} />
                <Chair n={3} token="#10" who="Walk-in" min="6 min" />
              </div>
            </div>

            {/* up next */}
            <div>
              <Label>Up next</Label>
              <div className="mt-2 flex items-center gap-3 rounded-2xl border border-teal-brand/50 bg-white p-2.5 sm:p-3">
                <Token n="11" called />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[13px] font-bold text-navy-950">
                    A. <Tag tone="app">App</Tag>
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-chip-warn-fg tabular-nums">
                    <Icon name="clock" className="h-3 w-3" strokeWidth={2.2} />
                    Called · 4:12 left
                  </p>
                </div>
                <span className="rounded-xl bg-teal-deep px-3 py-2 text-[12px] font-bold text-white">Start</span>
                <span className="hidden rounded-xl border border-line bg-white px-3 py-2 text-[12px] font-semibold text-navy-900 sm:inline">Not here</span>
              </div>
            </div>

            {/* waiting */}
            <div>
              <Label>Waiting</Label>
              <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
                <Row n="12" who="S." tag="app" extra={<Badge icon="pin">I&apos;m here</Badge>} meta="Haircut · Shave" />
                <Row n="13" who="Walk-in" tag="walk" meta="Haircut" />
                <Row n="14" who="P." tag="app" meta="Party of 2 · Kids cut" />
              </ul>
            </div>

            <div className="flex items-center gap-2">
              <span className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-navy-950 text-[14px] font-bold text-white">
                <Icon name="plus" className="h-5 w-5 text-teal-300" strokeWidth={2.4} />
                Walk-in
              </span>
              <span className="flex h-12 items-center gap-1.5 rounded-2xl border border-line bg-white px-4 text-[13px] font-semibold text-navy-900">
                <Icon name="clock" className="h-4 w-4 text-teal-deep" />
                Break
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* undo snackbar */}
      <div className="lp-float absolute -bottom-5 left-1/2 w-[min(88%,330px)] -translate-x-1/2 sm:-bottom-6">
        <div className="lp-float-shadow flex items-center gap-3 rounded-2xl bg-navy-950 px-4 py-3 text-white ring-1 ring-white/10">
          <Icon name="check" className="h-4 w-4 text-emerald-300" strokeWidth={2.6} />
          <span className="flex-1 text-[13px] font-semibold">#8 done · #11 called</span>
          <span className="text-[13px] font-extrabold uppercase tracking-wide text-teal-300">Undo</span>
        </div>
      </div>
    </div>
  );
}

function Label({ children }: { children: string }) {
  return <p className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">{children}</p>;
}

function Chair({ n, token, who, min }: { n: number; token?: string; who?: string; min?: string }) {
  if (!token) {
    return (
      <div className="flex flex-col rounded-2xl border-2 border-dashed border-teal-brand/60 bg-teal-soft/60 p-2.5">
        <p className="flex items-center gap-1 text-[10.5px] font-bold text-muted">
          <Icon name="chair" className="h-3.5 w-3.5" /> Chair {n}
        </p>
        <p className="mt-1.5 text-[15px] font-extrabold text-teal-deep">Free</p>
        <p className="mt-auto pt-1 text-[10px] leading-tight text-muted">Takes the next person</p>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-2.5">
      <p className="flex items-center gap-1 text-[10.5px] font-bold text-muted">
        <Icon name="chair" className="h-3.5 w-3.5" /> Chair {n}
      </p>
      <p className="mt-1.5 flex items-baseline gap-1.5">
        <span className="text-[15px] font-extrabold text-navy-950 tabular-nums">{token}</span>
        <span className="truncate text-[11px] font-semibold text-muted">{who}</span>
      </p>
      <div className="mt-1.5 flex items-center justify-between gap-1">
        <span className="whitespace-nowrap text-[10.5px] font-semibold text-muted tabular-nums">{min}</span>
        <span className="rounded-lg bg-teal-deep px-1.5 py-0.5 text-[10.5px] font-bold text-white sm:px-2">Done</span>
      </div>
    </div>
  );
}

function Token({ n, called }: { n: string; called?: boolean }) {
  return (
    <span
      className={cx(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[14px] font-extrabold tabular-nums',
        called ? 'bg-navy-950 text-white' : 'bg-mint text-navy-950 ring-1 ring-slate-200',
      )}
    >
      {n}
    </span>
  );
}

function Tag({ tone, children }: { tone: 'app' | 'walk'; children: string }) {
  return (
    <span
      className={cx(
        'rounded-md px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wide',
        tone === 'app' ? 'bg-chip-info-bg text-chip-info-fg' : 'bg-slate-100 text-slate-700',
      )}
    >
      {children}
    </span>
  );
}

function Badge({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-chip-ok-bg px-2 py-0.5 text-[10px] font-bold text-chip-ok-fg">
      <Icon name={icon} className="h-3 w-3" strokeWidth={2.2} />
      {children}
    </span>
  );
}

function Row({ n, who, tag, meta, extra }: { n: string; who: string; tag: 'app' | 'walk'; meta: string; extra?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-2.5 py-2 sm:px-3">
      <Token n={n} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-navy-950">
          {who} <Tag tone={tag}>{tag === 'app' ? 'App' : 'Walk-in'}</Tag>
          {extra}
        </p>
        <p className="truncate text-[11px] text-muted">{meta}</p>
      </div>
    </li>
  );
}
