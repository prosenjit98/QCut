'use client';

import { SALON_STATUSES, SALON_TYPES } from '@qcut/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Card, Chip, Empty, Field, Input, PageHeader, Pagination, QueryState, Select, Spinner, StatusChip, Table } from '@/components/ui';
import { ago, dt, salonTypeLabel, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { AdminSalonList, AreasResponse } from '@/lib/types';

/** ADM-03 salon search: filters by name/code, zone, type and status (verification state). */
function SalonsInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [debounced, setDebounced] = useState(q);
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [zoneId, setZoneId] = useState(sp.get('zoneId') ?? '');
  const [type, setType] = useState(sp.get('type') ?? '');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [debounced, status, zoneId, type]);

  const zones = useApi<AreasResponse>(['areas-public'], '/areas');
  const list = useApi<AdminSalonList>(['salons', 'list'], '/admin/salons', { query: { q: debounced || undefined, status: status || undefined, zoneId: zoneId || undefined, type: type || undefined, page, pageSize: 25 } });
  const filtered = !!(debounced || status || zoneId || type);

  return (
    <>
      <PageHeader eyebrow="ADM-03" title="Salons" subtitle="Search salons, then open one for its profile, pin, live queue, ratings and admin actions." />
      <Card>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search">
            <Input placeholder="Name or code" value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <Field label="Zone">
            <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
              <option value="">All zones</option>
              {(zones.data?.zones ?? []).map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} ({z.code})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {SALON_TYPES.map((t) => (
                <option key={t} value={t}>
                  {salonTypeLabel(t)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status / verification">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {SALON_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {titleCase(s)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <QueryState q={list}>
          {(d) => (
            <>
              <Table
                rows={d.items}
                rowKey={(r) => r.id}
                onRow={(r) => router.push(`/admin/salons/${r.id}`)}
                empty={<Empty title={filtered ? 'No salons match' : 'No salons yet'} text={filtered ? 'Try a different search or clear the filters.' : 'Salons appear here once owners register or field agents create drafts.'} icon="store" />}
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
                  {
                    h: 'Area / zone',
                    c: (r) => (
                      <span>
                        {r.areaName ?? '—'}{r.zoneName ? <span className="text-xs text-muted"> · {r.zoneName}</span> : null}
                      </span>
                    ),
                  },
                  { h: 'Status', c: (r) => (r.infoOnly ? <Chip tone="info">Info only</Chip> : <StatusChip status={r.status} />) },
                  { h: 'Submitted', c: (r) => (r.submittedAt ? <span title={dt(r.submittedAt)}>{ago(r.submittedAt)}</span> : <span className="text-muted">—</span>) },
                  { h: 'Created', c: (r) => dt(r.createdAt) },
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

export default function SalonsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <SalonsInner />
    </Suspense>
  );
}
