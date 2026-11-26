import { Icon, type IconName } from '@/components/icons';
import { OwnerConsole } from './owner-console';
import { Container, SectionHeading } from './primitives';

const BENEFITS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'plus', title: 'One-tap walk-ins', body: 'Tap once and “Walk-in #17” joins the back of the line. A first name is optional. No typing in a busy hour.' },
  {
    icon: 'chair',
    title: 'No chair is ever reserved',
    body: 'Whichever chair gets empty first takes the next person in line. Tap Done and QCut calls the next person automatically.',
  },
  { icon: 'users', title: 'Multiple chairs', body: 'Set how many chairs are working today and change it any time. Each chair shows Free or Busy at a glance.' },
  { icon: 'history', title: 'Undo', body: 'Tapped the wrong thing? Undo Start, Done, Not here or Remove within 10 seconds.' },
  { icon: 'clock', title: 'Break mode', body: '“Break until 2:30” pauses calls and lets the people on their way know. End it early whenever you are back.' },
  { icon: 'lock', title: 'Owner PIN', body: 'A 4-digit PIN protects settings, feedback and actions like Close now, so a counter tablet stays safe.' },
  { icon: 'star', title: 'Private feedback', body: 'See ratings and comments from completed visits, with a date only. Comments are never public.' },
  { icon: 'shield', title: 'Fair to everyone', body: 'App customers and walk-ins share one line, in order. Customer phone numbers stay private, and showing your salon phone is your choice.' },
];

export function ForOwners() {
  return (
    <section id="owners" aria-labelledby="owners-title" className="relative overflow-hidden bg-white py-20 sm:py-28">
      <Container>
        <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[1fr_1.05fr] lg:grid-rows-[auto_1fr]">
          <div className="lg:col-start-2 lg:row-start-1">
            <SectionHeading
              id="owners-title"
              eyebrow="For salon owners"
              title="Run the whole line from one phone."
              lede="Open today's queue, add walk-ins with one tap, and let QCut call the next person whenever a chair frees up. Works on a phone or a counter tablet."
            />
          </div>
          <div className="lp-reveal pb-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-center">
            <OwnerConsole />
          </div>
          <div className="lg:col-start-2 lg:row-start-2">
            <ul className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
              {BENEFITS.map((b) => (
                <li key={b.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-deep ring-1 ring-teal-100">
                    <Icon name={b.icon} className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="text-[15.5px] font-bold tracking-tight text-navy-950">{b.title}</h3>
                    <p className="mt-1 text-[14px] leading-relaxed text-muted">{b.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-10 flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-mint p-5 sm:flex-row sm:items-center">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-950 text-teal-300">
                <Icon name="store" className="h-5 w-5" />
              </span>
              <p className="flex-1 text-[14.5px] leading-relaxed text-ink">
                <strong className="font-bold text-navy-950">Getting started is simple.</strong> Get the app, choose &ldquo;I own a salon&rdquo;, add your shop
                and set the pin while you&apos;re at the shop. Your walk-in queue works right away; QCut checks your salon before it&apos;s listed for customers.
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
