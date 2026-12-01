'use client';

import { InfoSalonsManager } from '@/components/info-salons';
import { PageHeader } from '@/components/ui';

/** Field agent: their own info-only listings (not onboarded; customers cannot join). */
export default function AgentInfoSalonsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Field onboarding"
        title="Info-only salons"
        subtitle="List salons you visit that are not ready to onboard yet, so customers can find them. Use “Use my location” at the shop front for an accurate pin."
      />
      <InfoSalonsManager base="/agent/info-salons" agent />
    </>
  );
}
