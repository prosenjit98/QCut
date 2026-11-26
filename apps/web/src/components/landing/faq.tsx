import Link from 'next/link';
import type { ReactNode } from 'react';
import { Container, SectionHeading } from './primitives';

const FAQS: { q: string; a: ReactNode }[] = [
  {
    q: 'Is QCut free?',
    a: 'Yes, QCut is free for customers. This first version has no subscriptions, commissions or ads for salons either. You pay the salon at the counter as usual, in cash or UPI.',
  },
  {
    q: 'Can I book a time slot?',
    a: 'No. QCut is a live walk-in line for today, not an appointment book. You join the salon’s queue once the owner has opened it for the day. Long services such as bridal make-up show “Call to book” instead.',
  },
  {
    q: 'How is my wait worked out?',
    a: 'From the services of the people ahead of you, the chairs working today and how long those services usually take at that salon. We show a range, such as 10–20 min, and update it live as the line moves.',
  },
  {
    q: 'Do I have to be near the salon to join?',
    a: 'You can join from wherever you are within the salon’s area. QCut checks your location when you join and when you tap I’m here, so places in line go to people who are really on their way.',
  },
  {
    q: 'What if I’m late or miss my turn?',
    a: 'When it’s your turn you get a short grace countdown to walk in. If you miss it, tap I’m here when you arrive and the salon can put you back in line. You can also leave the line at any time.',
  },
  {
    q: 'What does the salon see about me?',
    a: 'Your token, the display name you chose (or just an initial on a privacy board), your services and an optional note. Salons never see your phone number, and names are never shown publicly.',
  },
  {
    q: 'Which languages and phones does QCut support?',
    a: 'The app is available in English, Bengali (বাংলা) and Hindi (हिन्दी). It’s coming to Android first; iPhone comes later.',
  },
  {
    q: 'I own a salon. How do I join?',
    a: 'Get the app, sign in with your phone number and choose “I own a salon”. Add your shop with a shop-front photo and set the pin while you’re at the shop. Your walk-in queue works straight away; QCut checks your salon before it’s listed for customers.',
  },
  {
    q: 'Can I use one number as a customer and as an owner?',
    a: 'No. One phone number has one role, customer or owner. If you own a salon and want a haircut somewhere else, walk in there or use a separate number for the customer app.',
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="bg-white py-20 sm:py-28">
      <Container>
        <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionHeading
              id="faq-title"
              eyebrow="FAQ"
              title="Questions, answered."
              lede={
                <>
                  The short version of how QCut works. For a complaint or a question about your data, contact our{' '}
                  <Link href="/grievance" className="font-semibold text-teal-deep underline underline-offset-4 hover:text-teal-deeper">
                    grievance officer
                  </Link>
                  .
                </>
              }
            />
          </div>
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {FAQS.map((f) => (
              <details key={f.q} className="lp-faq group">
                <summary className="flex cursor-pointer items-center justify-between gap-6 py-5 text-left text-[16.5px] font-bold tracking-tight text-navy-950 transition hover:text-teal-deep">
                  {f.q}
                  <span className="lp-chev flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mint text-teal-deep ring-1 ring-slate-200 group-open:bg-teal-deep group-open:text-white group-open:ring-teal-deep">
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                </summary>
                <p className="-mt-1 pb-6 pr-14 text-[15px] leading-relaxed text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
