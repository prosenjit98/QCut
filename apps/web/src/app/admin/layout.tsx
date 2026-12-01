'use client';

import { Logo, Shell, Spinner, UserChip, type NavItem } from '@/components/ui';
import { logout } from '@/lib/api';
import { useIdleTimeout, useRequireRole } from '@/lib/hooks';

const NAV: NavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: 'dashboard', group: 'Overview' },
  { href: '/admin/salons', label: 'Salons', icon: 'store', group: 'Salons' },
  { href: '/admin/verification', label: 'Verification queue', icon: 'shield', group: 'Salons' },
  { href: '/admin/info-salons', label: 'Info-only salons', icon: 'map', group: 'Salons' },
  { href: '/admin/users', label: 'Customers & accounts', icon: 'users', group: 'People' },
  { href: '/admin/feedback', label: 'Feedback moderation', icon: 'star', group: 'People' },
  { href: '/admin/staff', label: 'Field agents & staff', icon: 'user', group: 'People' },
  { href: '/admin/config', label: 'Configuration & flags', icon: 'sliders', group: 'Platform' },
  { href: '/admin/zones', label: 'Zones & areas', icon: 'map', group: 'Platform' },
  { href: '/admin/reference', label: 'Reference data', icon: 'folder', group: 'Platform' },
  { href: '/admin/audit', label: 'Audit log', icon: 'receipt', group: 'Compliance' },
];
const COMPLIANCE: NavItem = { href: '/admin/compliance', label: 'Sealed compliance log', icon: 'lock', group: 'Compliance' };

/** Super-admin portal (SUPER_ADMIN only). Field agents are redirected to /agent. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = useRequireRole('SUPER_ADMIN');
  useIdleTimeout();
  if (!session) return <Spinner />;
  const reader = session.admin.capabilities.includes('COMPLIANCE_READER');
  return (
    <Shell
      brand={
        <div>
          <Logo height={34} plate />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100 ring-1 ring-white/10">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-brand" />
            Admin portal
          </span>
        </div>
      }
      nav={reader ? [...NAV, COMPLIANCE] : NAV}
      topRight={<UserChip email={session.admin.email} role={reader ? 'Super admin · compliance reader' : 'Super admin'} onLogout={() => logout()} />}
      footer={
        <div className="text-xs leading-relaxed text-teal-50/80">
          <div className="font-semibold text-white">Kolkata pilot</div>
          Every change here is recorded in the audit log.
        </div>
      }
    >
      {children}
    </Shell>
  );
}
