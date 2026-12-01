'use client';

import { Logo, Shell, Spinner, UserChip, type NavItem } from '@/components/ui';
import { logout } from '@/lib/api';
import { useIdleTimeout, useRequireRole } from '@/lib/hooks';

/**
 * Restricted field-agent UI (ADM-04). Only draft salons and on-site pins: no users, config, customers or
 * verification. Super admins are redirected to /admin; the API enforces AGENT scope on every call.
 */
const NAV: NavItem[] = [
  { href: '/agent', label: 'My drafts', icon: 'clipboard', group: 'Field onboarding' },
  { href: '/agent/new', label: 'New draft salon', icon: 'plus', group: 'Field onboarding' },
  { href: '/agent/info-salons', label: 'Info-only salons', icon: 'map', group: 'Field onboarding' },
];

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  const session = useRequireRole('AGENT');
  useIdleTimeout();
  if (!session) return <Spinner />;
  return (
    <Shell
      homeLabel="Field agent"
      brand={
        <div>
          <Logo height={34} plate />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100 ring-1 ring-white/10">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-brand" />
            Field agent
          </span>
        </div>
      }
      nav={NAV}
      topRight={<UserChip email={session.admin.email} role="Field agent" onLogout={() => logout()} />}
      footer={<div className="text-xs leading-relaxed text-teal-50/80">Capture the pin standing at the shop front. The owner accepts the draft with an OTP on their own phone.</div>}
    >
      {children}
    </Shell>
  );
}
