'use client';

import { adminTilesEventSchema } from '@qcut/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Card, Chip, cx, ErrorBox, Field, LiveBadge, PageHeader, Select, Spinner, Stats } from '@/components/ui';
import { pct } from '@/lib/format';
import { useApi, useRoom } from '@/lib/hooks';
import type { AdminDashboard, AdminSalonList, AreasResponse, ZoneView } from '@/lib/types';

/** PRD §13 seed targets per zone and overall (hypotheses, re-baselined at week 8). */
const SEED_TARGETS: Record<string, number> = { A: 80, B: 45, C: 25 };
const SEED_TOTAL = 150;
const VERIFIED_MONTH6 = 300;
const MISSED_RATE_TARGET = 0.1;

/** PRD §13 metrics the API does not expose yet (no endpoint in API.md §10). */
const NOT_EXPOSED = [
  'Weekly active salons (queue opened on ≥ 3 days), target ≥ 60%',
  'Registered customers (25,000)',
  'Bench time, app vs walk-in (app ≥ 40% lower) with arrival coverage',
  'ETA error at the midpoint (≤ 10 min) and share inside the range (≥ 70%)',
  'Late-cancel rate (≤ 8%) and join refusal rate (≤ 5%)',
  'APPROXIMATE share in Zone C vs A and B (≤ 25%)',
  'Owner-offline share of open time (≤ 3%) and stale share (≤ 10%)',
  'Feedback response rate (≥ 25%) and D30 customer retention (≥ 30%)',
  'Paid messaging + Maps cost per completed app entry (≤ ₹0.50)',
  'Queue update p95 (< 2 s) and crash-free sessions (≥ 99.5%)',
];

const zoneLetter = (z: ZoneView) => /(?:^|[^A-Z])([ABC])$/i.exec(z.code)?.[1]?.toUpperCase() ?? null;

/** ADM-01 dashboard: 5 live tiles (socket room `admin`, `admin.tiles`), zone filter, and the PRD §13 pilot metrics the API exposes. */
export default function Dashboard() {
  const [zoneId, setZoneId] = useState('');
  const qc = useQueryClient();
  const zones = useApi<AreasResponse>(['areas-public'], '/areas');
  const live = useRoom(
    'admin',
    ['admin.tiles'],
    (_e, payload) => {
      // admin.tiles = dashboard + zoneId (null = all zones). Apply a matching payload directly; for a zone view
      // without its own payload, the tick (at most every 10 s) triggers a REST refetch of that zone.
      const p = adminTilesEventSchema.safeParse(payload);
      if (!p.success) return;
      if ((p.data.zoneId ?? '') === zoneId) qc.setQueryData(['dashboard', { zoneId: zoneId || undefined }], p.data);
      else if (zoneId) void qc.invalidateQueries({ queryKey: ['dashboard', { zoneId }] });
    },
    () => qc.invalidateQueries({ queryKey: ['dashboard'] }),
  );
  // NFR-01: re-sync over REST on reconnect; without the socket, poll every 15 s.
  const tiles = useApi<AdminDashboard>(['dashboard'], '/admin/dashboard', { query: { zoneId: zoneId || undefined }, refetchInterval: live === 'live' ? false : 15_000 });

  const zoneList = zones.data?.zones ?? [];
  const d = tiles.data;
  return (
    <>
      <PageHeader
        eyebrow="ADM-01"
        title="Dashboard"
        subtitle="Live counts across salons. Tiles update at most every 10 seconds."
        actions={
          <div className="flex items-end gap-3">
            <LiveBadge state={live} />
            <Field label="Zone">
              <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)} className="w-48" aria-label="Filter by zone">
                <option value="">All zones</option>
                {zoneList.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.code}){z.enabled ? '' : ' · off'}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        }
      />
      {tiles.error ? (
        <ErrorBox error={tiles.error} onRetry={() => tiles.refetch()} />
      ) : !d ? (
        <Spinner />
      ) : (
        <Stats
          items={[
            { label: 'Salons open now', value: d.salonsOpen, icon: 'store' },
            { label: 'People waiting', value: d.peopleWaiting, icon: 'users' },
            { label: 'Entries today', value: d.entriesToday.app + d.entriesToday.walkIn, icon: 'ticket', hint: `${d.entriesToday.app} app · ${d.entriesToday.walkIn} walk-in` },
            { label: 'Completed today', value: d.completedToday, icon: 'check', tone: 'ok' },
            { label: 'App missed rate (7 days)', value: pct(d.appMissedRate7d), icon: 'clock', tone: d.appMissedRate7d > MISSED_RATE_TARGET ? 'bad' : 'ok', hint: 'Target ≤ 10%' },
            {
              label: 'Verification backlog',
              value: d.verificationBacklog,
              icon: 'shield',
              tone: d.verificationBacklog > 0 ? 'warn' : undefined,
              hint: (
                <Link href="/admin/verification" className="font-semibold text-teal-deep underline underline-offset-2">
                  Open the queue
                </Link>
              ),
            },
          ]}
        />
      )}
      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <PilotSeed zones={zoneList} />
        <Card title="Other pilot metrics (PRD §13)" icon="trend" subtitle="Not exposed by the API yet, so not shown here.">
          <ul className="space-y-2 text-sm text-muted">
            {NOT_EXPOSED.map((m) => (
              <li key={m} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                {m}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function useVerifiedCount(zoneId?: string) {
  return useApi<AdminSalonList>(['salons', 'verified-count', zoneId ?? 'all'], '/admin/salons', { query: { status: 'VERIFIED', zoneId, page: 1, pageSize: 1 } });
}

function Progress({ value, target }: { value: number; target: number }) {
  const p = Math.min(100, Math.round((value / Math.max(1, target)) * 100));
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={target}>
      <div className={cx('h-full rounded-full', p >= 100 ? 'bg-ok' : 'bg-teal-deep')} style={{ width: `${p}%` }} />
    </div>
  );
}

function ZoneSeedRow({ zone }: { zone: ZoneView }) {
  const letter = zoneLetter(zone);
  const target = letter ? SEED_TARGETS[letter] : undefined;
  const q = useVerifiedCount(zone.id);
  const n = q.data?.total;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-navy-900">
          {zone.name} <span className="text-xs text-muted">({zone.code})</span> {!zone.enabled && <Chip tone="muted">Not enabled</Chip>}
        </span>
        <span className="tabular-nums text-muted">
          {q.error ? 'n/a' : n === undefined ? '…' : n}
          {target ? ` / ${target}` : ''}
        </span>
      </div>
      {target && n !== undefined && <Progress value={n} target={target} />}
    </div>
  );
}

/** §13 seed-salon targets, computed from the salon list (status VERIFIED totals per zone). */
function PilotSeed({ zones }: { zones: ZoneView[] }) {
  const all = useVerifiedCount();
  const total = all.data?.total;
  return (
    <Card title="Pilot: verified salons (PRD §13)" icon="flag" subtitle="Seed target before the customer launch: 150 (Zone A 80, B 45, C 25). Month 6: 300 verified and live.">
      {all.error ? (
        <ErrorBox error={all.error} onRetry={() => all.refetch()} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex justify-between text-sm">
                <span className="font-semibold text-navy-900">Seed target</span>
                <span className="tabular-nums text-muted">{total ?? '…'} / {SEED_TOTAL}</span>
              </div>
              <Progress value={total ?? 0} target={SEED_TOTAL} />
            </div>
            <div>
              <div className="mb-1.5 flex justify-between text-sm">
                <span className="font-semibold text-navy-900">Month-6 target</span>
                <span className="tabular-nums text-muted">{total ?? '…'} / {VERIFIED_MONTH6}</span>
              </div>
              <Progress value={total ?? 0} target={VERIFIED_MONTH6} />
            </div>
          </div>
          {zones.length > 0 && (
            <div className="space-y-3 border-t border-line pt-4">
              {zones.map((z) => (
                <ZoneSeedRow key={z.id} zone={z} />
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
