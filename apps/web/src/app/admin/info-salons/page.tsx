'use client';

import { InfoSalonsManager } from '@/components/info-salons';
import { PageHeader } from '@/components/ui';

/** Admin: salons listed for information only (not onboarded; customers cannot join). */
export default function AdminInfoSalonsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Salons"
        title="Info-only salons"
        subtitle="List salons that are not on QCut yet so customers can find them. They show as Info only and take no online joins until onboarded."
      />
      <InfoSalonsManager base="/admin/info-salons" />
    </>
  );
}
