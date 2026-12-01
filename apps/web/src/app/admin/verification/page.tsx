'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Card, Chip, Empty, Notice, PageHeader, Pagination, QueryState, StatusChip, Table, Tabs } from '@/components/ui';
import { dt, hoursSince, salonTypeLabel } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { AdminSalonList } from '@/lib/types';

const TARGET_H = 48;

/**
 * BR-20 verification queue: SUBMITTED salons oldest first against the 48 h target, plus salons waiting on
 * the owner (CHANGES_REQUESTED). Decisions (verify / request changes / reject) are made on the salon page,
 * next to the shop-front photo, the pin and the duplicate check.
 */
export default function VerificationPage() {
  const router = useRouter();
  const [tab, setTab] = useState<'SUBMITTED' | 'CHANGES_REQUESTED'>('SUBMITTED');
  const [page, setPage] = useState(1);
  const list = useApi<AdminSalonList>(['salons', 'verification', tab], '/admin/salons', { query: { status: tab, page, pageSize: 50 }, refetchInterval: 60_000 });
  const rows = list.data ? [...list.data.items].sort((a, b) => (a.submittedAt ?? a.createdAt) - (b.submittedAt ?? b.createdAt)) : undefined;
  const overdue = rows?.filter((r) => (hoursSince(r.submittedAt ?? r.createdAt) ?? 0) > TARGET_H).length ?? 0;

  return (
    <>
      <PageHeader eyebrow="BR-20 · ADM-03" title="Verification queue" subtitle="New salons waiting for review, oldest first. Target turnaround: 48 hours." />
      <Notice tone="info">
        Checklist: the shop-front photo shows the salon name; the pin is on-site (≤ 50 m, by the owner or an agent); the type is plausible; it is not a duplicate (pin &lt; 30 m and a similar name). Street View
        isn&apos;t used.
      </Notice>
      <div className="mt-5">
        <Tabs
          tabs={[
            { id: 'SUBMITTED', label: 'Submitted' },
            { id: 'CHANGES_REQUESTED', label: 'Waiting on owner' },
          ]}
          value={tab}
          onChange={(t) => {
            setTab(t as typeof tab);
            setPage(1);
          }}
        />
      </div>
      <Card
        title={tab === 'SUBMITTED' ? 'Submitted for verification' : 'Changes requested'}
        icon="shield"
        actions={tab === 'SUBMITTED' && overdue > 0 ? <Chip tone="bad">{overdue} over 48 h</Chip> : undefined}
      >
        <QueryState q={list}>
          {(d) => (
            <>
              <Table
                rows={rows}
                rowKey={(r) => r.id}
                onRow={(r) => router.push(`/admin/salons/${r.id}`)}
                empty={<Empty title="All caught up" text={tab === 'SUBMITTED' ? 'No salons are waiting for verification.' : 'No salons are waiting on their owner.'} icon="check" />}
                cols={[
                  {
                    h: 'Salon',
                    c: (r) => (
                      <div>
                        <div className="font-semibold">{r.name}</div>
                        <div className="font-mono text-xs text-muted">{r.code}</div>
                      </div>
                    ),
                  },
                  { h: 'Type', c: (r) => salonTypeLabel(r.type) },
                  { h: 'Area / zone', c: (r) => [r.areaName, r.zoneName].filter(Boolean).join(' · ') || '—' },
                  { h: 'Status', c: (r) => <StatusChip status={r.status} /> },
                  { h: 'Submitted', c: (r) => dt(r.submittedAt ?? r.createdAt) },
                  {
                    h: 'Waiting',
                    c: (r) => {
                      const h = hoursSince(r.submittedAt ?? r.createdAt) ?? 0;
                      return <Chip tone={h > TARGET_H ? 'bad' : h > TARGET_H * 0.75 ? 'warn' : 'ok'}>{h < 1 ? '< 1 h' : `${Math.round(h)} h`}</Chip>;
                    },
                  },
                ]}
              />
              <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
    </>
  );
}
