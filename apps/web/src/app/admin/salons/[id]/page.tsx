'use client';

import { boardEventSchema, DAY_SHORT, formatHm12, normalizeIndianPhone, WEEK_ORDER } from '@qcut/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use, useState, type ReactNode } from 'react';
import { ConfigHistoryTable, SalonConfigOverrides } from '@/components/config-editor';
import { PinMap } from '@/components/map';
import { Button, Card, Checkbox, Chip, ConfirmDialog, Empty, ErrorBox, Field, Icon, Input, KV, LiveBadge, PageHeader, QueryState, Spinner, StatusChip, Table, Tabs } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { mediaUrl } from '@/lib/env';
import { coords, dateLabel, dt, dtFull, pct, salonTypeLabel, titleCase } from '@/lib/format';
import { useAction, useApi, useRoom } from '@/lib/hooks';
import type { AdminFeedbackList, AdminSalonDetail, OwnerBoardView } from '@/lib/types';

type Action = 'VERIFY' | 'REQUEST_CHANGES' | 'REJECT' | 'SUSPEND' | 'UNSUSPEND' | 'ARCHIVE';

/** Which BR-20 actions make sense from each status (the API is the authority and answers INVALID_TRANSITION). */
const ACTIONS_FOR: Record<string, Action[]> = {
  DRAFT: ['SUSPEND', 'ARCHIVE'],
  SUBMITTED: ['VERIFY', 'REQUEST_CHANGES', 'REJECT', 'SUSPEND', 'ARCHIVE'],
  CHANGES_REQUESTED: ['VERIFY', 'REJECT', 'SUSPEND', 'ARCHIVE'],
  VERIFIED: ['SUSPEND', 'ARCHIVE'],
  REJECTED: ['VERIFY', 'ARCHIVE'],
  SUSPENDED: ['UNSUSPEND', 'ARCHIVE'],
  ARCHIVED: [],
};

const ACTION_COPY: Record<Action, { label: string; title: string; description: ReactNode; danger?: boolean }> = {
  VERIFY: { label: 'Verify', title: 'Verify this salon?', description: 'It becomes listed in Explore (if pinned) and the owner is told their salon is live.' },
  REQUEST_CHANGES: { label: 'Request changes', title: 'Request changes from the owner?', description: 'Your note is shown to the owner. Their walk-in queue keeps working meanwhile.' },
  REJECT: { label: 'Reject', title: 'Reject this salon?', description: 'The salon is not listed. The owner is notified with your note.', danger: true },
  SUSPEND: {
    label: 'Suspend',
    title: 'Suspend this salon?',
    description: "It is hidden from Explore and takes no new joins. Today's queue runs to close; customers are notified only if you also force-close it (BR-20).",
    danger: true,
  },
  UNSUSPEND: { label: 'Unsuspend', title: 'Lift the suspension?', description: 'The salon returns to its previous listing state and can take joins again.' },
  ARCHIVE: { label: 'Archive', title: 'Archive this salon?', description: 'The salon and its photos are purged 30 days after archiving (§10.2).', danger: true },
};


export default function SalonDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [tab, setTab] = useState('overview');
  const q = useApi<AdminSalonDetail>(['salon', id], `/admin/salons/${id}`);
  return (
    <>
      <Link href="/admin/salons" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-deep">
        <Icon name="back" className="h-4 w-4" /> All salons
      </Link>
      <QueryState q={q}>
        {(s) => (
          <>
            <Header s={s} />
            <Tabs
              tabs={[
                { id: 'overview', label: 'Overview' },
                { id: 'queue', label: "Today's queue" },
                { id: 'feedback', label: 'Ratings & feedback' },
                { id: 'config', label: 'Config overrides' },
                { id: 'history', label: 'History' },
              ]}
              value={tab}
              onChange={setTab}
            />
            {tab === 'overview' && <Overview s={s} />}
            {tab === 'queue' && <LiveQueue salonId={s.id} />}
            {tab === 'feedback' && <Feedback s={s} />}
            {tab === 'config' && (
              <Card title="Per-salon configuration" icon="sliders" subtitle="Admin values and owner values are shown separately. A Global lock wins over everything; a salon admin lock hides the owner value.">
                <SalonConfigOverrides salonId={s.id} />
              </Card>
            )}
            {tab === 'history' && (
              <div className="space-y-5">
                <Card title="Config changes for this salon" icon="history">
                  <ConfigHistoryTable scope="SALON" scopeId={s.id} />
                </Card>
                <Card title="Audit trail" icon="receipt">
                  <Link href={`/admin/audit?targetId=${encodeURIComponent(s.id)}`} className="text-sm font-semibold text-teal-deep underline underline-offset-2">
                    Open the audit log filtered to this salon
                  </Link>
                </Card>
              </div>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}

/* ------------------------------------------------------------------ header + actions */

function Header({ s }: { s: AdminSalonDetail }) {
  const qc = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [forceClose, setForceClose] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const run = useAction((v: { action: Action; note: string }) => api<AdminSalonDetail>(`/admin/salons/${s.id}/actions`, { body: v }), {
    onSuccess: (r) => qc.setQueryData(['salon', s.id, null], r),
    invalidate: [['salons'], ['dashboard']],
    success: 'Done. The owner has been notified.',
    silentError: true,
  });
  const close = useAction((note: string) => api(`/admin/salons/${s.id}/force-close`, { body: { note } }), {
    invalidate: [['salon-board', s.id]],
    success: "Today's queue was closed.",
    silentError: true,
  });
  const actions = ACTIONS_FOR[s.status] ?? [];
  const copy = action ? ACTION_COPY[action] : null;
  return (
    <>
      <PageHeader
        eyebrow={`${s.code} · ${salonTypeLabel(s.type)}`}
        title={s.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip status={s.status} />
            <Chip tone={s.listed ? 'ok' : 'muted'}>{s.listed ? 'Listed in Explore' : 'Not listed'}</Chip>
            {s.womenKidsOnly && <Chip tone="info">Women &amp; kids only</Chip>}
            {s.statusNote && <span className="text-sm text-muted">Note: {s.statusNote}</span>}
          </span>
        }
        actions={
          <>
            {actions.map((a) => (
              <Button key={a} tone={a === 'VERIFY' || a === 'UNSUSPEND' ? 'primary' : 'outline'} onClick={() => setAction(a)}>
                {ACTION_COPY[a].label}
              </Button>
            ))}
            {s.status !== 'ARCHIVED' && (
              <>
                <Button tone="outline" onClick={() => setForceClose(true)}>
                  Force-close queue
                </Button>
                <Button tone="outline" onClick={() => setTransfer(true)}>
                  Transfer
                </Button>
              </>
            )}
          </>
        }
      />
      <ConfirmDialog
        open={!!action}
        onClose={() => setAction(null)}
        title={copy?.title ?? ''}
        description={copy?.description}
        confirmLabel={copy?.label ?? ''}
        tone={copy?.danger ? 'danger' : 'primary'}
        noteLabel={action === 'REQUEST_CHANGES' ? 'What should the owner change? (shown to them, and audited)' : 'Note (recorded in the audit log)'}
        onConfirm={(note) => run.mutateAsync({ action: action!, note })}
      />
      <ConfirmDialog
        open={forceClose}
        onClose={() => setForceClose(false)}
        title="Force-close today's queue?"
        tone="danger"
        description="This is Close now with reason ADMIN (A24): everyone still waiting is told the queue closed. Use it only for safety or abuse."
        confirmLabel="Close the queue now"
        onConfirm={(note) => close.mutateAsync(note)}
      />
      <TransferDialog open={transfer} onClose={() => setTransfer(false)} s={s} />
    </>
  );
}

function TransferDialog({ open, onClose, s }: { open: boolean; onClose: () => void; s: AdminSalonDetail }) {
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [ticket, setTicket] = useState('');
  const normalized = normalizeIndianPhone(phone);
  const run = useAction((v: { note: string }) => api<AdminSalonDetail>(`/admin/salons/${s.id}/transfer`, { body: { newOwnerPhone: normalized, ticket: ticket.trim(), note: v.note } }), {
    onSuccess: (r) => qc.setQueryData(['salon', s.id, null], r),
    success: 'Salon transferred.',
    silentError: true,
  });
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title="Transfer this salon to another owner"
      description="For verified ownership claims (support → agent check → transfer). The new owner's number must belong to an owner account."
      confirmLabel="Transfer"
      tone="danger"
      canConfirm={!!normalized && ticket.trim().length > 0}
      extra={
        <>
          <Field label="New owner's mobile number" required error={phone && !normalized ? 'Enter a valid 10-digit Indian mobile number.' : null}>
            <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98xxxxxxxx" />
          </Field>
          <Field label="Support ticket reference" required>
            <Input value={ticket} maxLength={64} onChange={(e) => setTicket(e.target.value)} />
          </Field>
        </>
      }
      onConfirm={(note) => run.mutateAsync({ note })}
    />
  );
}

/* ------------------------------------------------------------------ overview */

function Overview({ s }: { s: AdminSalonDetail }) {
  const review = s.status === 'SUBMITTED' || s.status === 'CHANGES_REQUESTED';
  const shopFront = s.photos.find((p) => p.isShopFront);
  return (
    <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
      <div className="space-y-5">
        {review && <Checklist s={s} hasShopFront={!!shopFront} />}
        <Card title="Profile" icon="store">
          <KV
            items={[
              { k: 'Address', v: s.address },
              { k: 'PIN code', v: s.pinCode },
              { k: 'Area id', v: <span className="font-mono text-xs">{s.areaId}</span> },
              { k: 'Chairs', v: s.chairsTotal },
              { k: 'Owner', v: s.ownerPhoneMasked ?? 'No owner yet (agent draft)' },
              { k: 'Created by agent', v: s.createdByAgentId ? <span className="font-mono text-xs">{s.createdByAgentId}</span> : 'No' },
              { k: 'Salon phone', v: s.phone ? `${s.phone}${s.showPhone ? ' (shown to customers)' : ' (hidden from customers)'}` : '—' },
              { k: 'Privacy board', v: s.privacyBoard ? 'On' : 'Off' },
              { k: 'Closed today', v: s.closedToday ? `Yes${s.closedTodayReason ? ` (${s.closedTodayReason})` : ''}` : 'No' },
            ]}
          />
        </Card>
        <Card title="Hours" icon="clock" subtitle="IST; a range may cross midnight and ends by the day cutover.">
          <Hours hours={s.hours} />
        </Card>
        <Card title="Services" icon="scissors">
          <Table
            rows={s.services}
            rowKey={(r) => r.id}
            empty="No services set up yet."
            cols={[
              { h: 'Service', c: (r) => r.name },
              { h: 'Duration', c: (r) => `${r.durationMin} min` },
              { h: 'Price from', c: (r) => (r.priceFrom === null ? '—' : `₹${r.priceFrom}`) },
              { h: 'Queueable', c: (r) => (r.queueable ? 'Yes' : 'No') },
            ]}
          />
        </Card>
      </div>
      <div className="space-y-5">
        <Card title="On-site pin" icon="pin" subtitle={s.pinSource ? `Captured by the ${s.pinSource === 'AGENT' ? 'field agent' : 'owner'}${s.pinAccuracyM ? ` · ± ${Math.round(s.pinAccuracyM)} m` : ''}` : undefined}>
          <PinMap lat={s.lat} lng={s.lng} accuracyM={s.pinAccuracyM} />
        </Card>
        <Card title="7-day rates" icon="trend">
          <KV
            items={[
              { k: 'Missed rate (app)', v: pct(s.missedRate7d) },
              { k: 'Removal rate', v: pct(s.removalRate7d) },
              { k: 'Rating', v: s.rating ? `${s.rating.avg.toFixed(1)} ★ from ${s.rating.count}` : 'No ratings yet' },
              { k: 'Public rating', v: s.rating && s.rating.count >= 5 ? 'Shown in Explore' : 'Hidden until 5 ratings (L6)' },
            ]}
          />
        </Card>
        <Card title="Photos" icon="camera">
          {s.photos.length === 0 ? (
            <Empty text="No photos yet. Verification needs a shop-front photo that shows the name." icon="camera" />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {s.photos.map((p) => (
                <figure key={p.id} className="overflow-hidden rounded-xl border border-line bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mediaUrl(p.url)} alt={p.isShopFront ? 'Shop front' : 'Salon photo'} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  {p.isShopFront && <figcaption className="px-2 py-1 text-xs font-semibold text-teal-deep">Shop front</figcaption>}
                </figure>
              ))}
            </div>
          )}
        </Card>
        <Card title="Recent days" icon="calendar">
          <Table
            rows={s.recentDays}
            rowKey={(r) => r.businessDate}
            empty="No queue days yet."
            cols={[
              { h: 'Day', c: (r) => dateLabel(r.businessDate) },
              { h: 'Done', c: (r) => r.completed },
              { h: 'Missed', c: (r) => r.missed },
              { h: 'Removed', c: (r) => r.removed },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

function Hours({ hours }: { hours: AdminSalonDetail['hours'] }) {
  if (!hours.length) return <p className="text-sm text-muted">No hours set. Without hours only the day cutover closes the queue (D-32).</p>;
  return (
    <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
      {WEEK_ORDER.map((d) => {
        const r = hours.filter((h) => h.day === d);
        return (
          <li key={d} className="flex gap-3">
            <span className="w-10 font-semibold text-navy-900">{DAY_SHORT[d]}</span>
            <span className="text-muted">{r.length ? r.map((x) => `${formatHm12(x.open)}–${formatHm12(x.close)}`).join(', ') : 'Closed'}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** BR-20 checklist, ticked by the reviewer before verifying. The facts the API knows are pre-filled as hints. */
function Checklist({ s, hasShopFront }: { s: AdminSalonDetail; hasShopFront: boolean }) {
  const [c, setC] = useState({ photo: false, pin: false, type: false, dup: false });
  const pinOk = s.lat !== null && s.lng !== null && (s.pinAccuracyM ?? Infinity) <= 50;
  return (
    <Card title="Verification checklist (BR-20)" icon="shield" subtitle="Tick each item after checking it. Verify is enabled when all four are ticked.">
      <div className="space-y-3">
        <Checkbox checked={c.photo} onChange={(v) => setC({ ...c, photo: v })} label={<span>The shop-front photo shows the salon name {!hasShopFront && <Chip tone="bad">No shop-front photo</Chip>}</span>} />
        <Checkbox
          checked={c.pin}
          onChange={(v) => setC({ ...c, pin: v })}
          label={
            <span>
              The pin is on-site (≤ 50 m, owner or agent) <Chip tone={pinOk ? 'ok' : 'bad'}>{s.lat === null ? 'No pin' : `± ${Math.round(s.pinAccuracyM ?? 0)} m · ${coords(s.lat, s.lng)}`}</Chip>
            </span>
          }
        />
        <Checkbox checked={c.type} onChange={(v) => setC({ ...c, type: v })} label={`The type is plausible (${salonTypeLabel(s.type)})`} />
        <Checkbox
          checked={c.dup}
          onChange={(v) => setC({ ...c, dup: v })}
          label={<span>It isn&apos;t a duplicate {s.duplicateCandidates.length > 0 ? <Chip tone="warn">{s.duplicateCandidates.length} possible duplicate(s)</Chip> : <Chip tone="ok">None found</Chip>}</span>}
        />
        {s.duplicateCandidates.length > 0 && (
          <ul className="ml-6 space-y-1 text-sm">
            {s.duplicateCandidates.map((d) => (
              <li key={d.id}>
                <Link href={`/admin/salons/${d.id}`} className="font-semibold text-teal-deep underline underline-offset-2">
                  {d.name}
                </Link>{' '}
                <span className="font-mono text-xs text-muted">{d.code}</span> · {Math.round(d.distanceM)} m away
              </li>
            ))}
          </ul>
        )}
        <VerifyFromChecklist s={s} enabled={c.photo && c.pin && c.type && c.dup} />
      </div>
    </Card>
  );
}

function VerifyFromChecklist({ s, enabled }: { s: AdminSalonDetail; enabled: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const run = useAction((note: string) => api<AdminSalonDetail>(`/admin/salons/${s.id}/actions`, { body: { action: 'VERIFY', note } }), {
    onSuccess: (r) => qc.setQueryData(['salon', s.id, null], r),
    invalidate: [['salons'], ['dashboard']],
    success: 'Salon verified.',
    silentError: true,
  });
  return (
    <div className="pt-2">
      <Button disabled={!enabled} onClick={() => setOpen(true)}>
        <Icon name="check" className="h-4 w-4" /> Verify salon
      </Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} title="Verify this salon?" description={ACTION_COPY.VERIFY.description} confirmLabel="Verify" onConfirm={(note) => run.mutateAsync(note)} />
    </div>
  );
}

/* ------------------------------------------------------------------ live queue board (read-only) */

type Board = OwnerBoardView;
type Row = Board['waiting'][number];

/**
 * Today's owner board, read-only (`GET /admin/salons/:id/queue`, live via `salon:<id>:owner` → `board`).
 * Reading doesn't count as owner presence. Each active row offers the admin Remove (T16, reason ADMIN, D-30).
 */
function LiveQueue({ salonId }: { salonId: string }) {
  const qc = useQueryClient();
  const live = useRoom(
    `salon:${salonId}:owner`,
    ['board'],
    (_e, payload) => {
      const p = boardEventSchema.safeParse(payload);
      if (!p.success || p.data.board.salonId !== salonId) return;
      // Full views, not diffs: apply any newer version, ignore older ones (version gaps are normal, D-26).
      qc.setQueryData<Board>(['salon-board', salonId, null], (cur) => (cur && cur.version > p.data.version ? cur : p.data.board));
    },
    () => qc.invalidateQueries({ queryKey: ['salon-board', salonId] }),
  );
  const q = useApi<Board>(['salon-board', salonId], `/admin/salons/${salonId}/queue`, { refetchInterval: live === 'live' ? false : 15_000 });
  const [remove, setRemove] = useState<Row | null>(null);
  const run = useAction((v: { id: string; note: string }) => api(`/admin/queue/entries/${encodeURIComponent(v.id)}`, { method: 'DELETE', body: { note: v.note } }), {
    invalidate: [['salon-board', salonId]],
    success: 'Entry removed. The customer has been told.',
    silentError: true,
  });
  const noDay = q.error instanceof ApiError && q.error.code === 'QUEUE_DAY_NOT_FOUND';
  const b = q.data;
  const removable = (r: Row) => r.state === 'WAITING' || r.state === 'NEAR' || r.state === 'SERVING' || (r.state === 'MISSED' && !r.finalised);
  const cols = (withRemove: boolean) => [
    { h: 'Token', c: (r: Row) => <span className="text-lg font-extrabold tabular-nums">#{r.token}</span> },
    {
      h: 'Who',
      c: (r: Row) => (
        <div>
          <div className="font-semibold">{r.label ?? (r.source === 'WALK_IN' ? `Walk-in #${r.token}` : 'App customer')}</div>
          <div className="text-xs text-muted">
            {r.source === 'APP' ? 'App' : 'Walk-in'}
            {r.partySize > 1 ? ` · party of ${r.partySize}` : ''}
            {r.note ? ` · "${r.note}"` : ''}
          </div>
        </div>
      ),
    },
    {
      h: 'State',
      c: (r: Row) => (
        <span className="flex flex-wrap items-center gap-1">
          {r.called && r.state !== 'SERVING' ? <Chip tone="teal" icon="bell">{r.graceExpired ? 'Called · grace over' : 'Called'}</Chip> : <StatusChip status={r.state} />}
          {r.state === 'SERVING' && r.chairNo !== null && <span className="text-xs text-muted">Chair {r.chairNo}</span>}
          {r.position !== null && <span className="text-xs text-muted">#{r.position} in line</span>}
          {r.removalReason && <span className="text-xs text-muted">{titleCase(r.removalReason)}</span>}
          {r.leftReason && <span className="text-xs text-muted">{titleCase(r.leftReason)}</span>}
          {r.autoCompleted && <span className="text-xs text-muted">auto-completed</span>}
        </span>
      ),
    },
    {
      h: 'Trust',
      c: (r: Row) => (
        <span className="flex flex-wrap gap-1">
          {r.badges.locationNotConfirmed && <Chip tone="warn">Location not confirmed</Chip>}
          {r.badges.imHereUnconfirmed && <Chip tone="warn">I&apos;m here unconfirmed</Chip>}
          {r.badges.missCount30d > 0 && <Chip tone={r.badges.missCount30d >= 2 ? 'bad' : 'muted'}>{r.badges.missCount30d} misses / 30 d</Chip>}
          {r.arrival === 'VERIFIED' || r.arrival === 'OWNER_CONFIRMED' ? <Chip tone="ok">Arrived</Chip> : null}
        </span>
      ),
    },
    { h: 'Joined', c: (r: Row) => <span className="whitespace-nowrap text-xs">{dt(r.joinedAt)}</span> },
    ...(withRemove
      ? [
          {
            h: '',
            className: 'text-right',
            c: (r: Row) =>
              removable(r) ? (
                <Button size="sm" tone="outline" onClick={() => setRemove(r)}>
                  Remove
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <Card
        title="Today's queue board"
        icon="users"
        subtitle={b ? `Business day ${dateLabel(b.businessDate)} · read-only; viewing doesn't count as owner presence` : 'Read-only live view of the owner board.'}
        actions={<LiveBadge state={live} />}
      >
        {q.isLoading ? (
          <Spinner />
        ) : noDay ? (
          <Empty title="No queue today" text="The owner hasn't opened a queue for the current business day." icon="clock" />
        ) : q.error ? (
          <ErrorBox error={q.error} onRetry={() => q.refetch()} />
        ) : !b ? null : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip status={b.status} />
              {b.closeReason && <Chip tone="muted">Closed: {titleCase(b.closeReason)}</Chip>}
              <Chip tone={b.onlineJoins ? 'ok' : 'warn'}>{b.onlineJoins ? 'Online joins on' : 'Online joins off'}</Chip>
              {b.frozen && <Chip tone="bad">Owner offline: calls frozen</Chip>}
              {b.stale && <Chip tone="warn">Stale</Chip>}
              {b.breakUntil && <Chip tone="warn">On break until {dt(b.breakUntil)}</Chip>}
              <Chip tone="muted">{b.autoCall ? 'Auto-call' : 'Manual call'}</Chip>
              {b.privacyBoard && <Chip tone="muted">Privacy board</Chip>}
              {b.closesAt && <span className="text-xs text-muted">Closes {dt(b.closesAt)}</span>}
            </div>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              <Metric label="Waiting" value={b.counters.waiting} />
              <Metric label="In line" value={b.counters.inLine} />
              <Metric label="People" value={b.counters.people} />
              <Metric label="Serving" value={b.counters.serving} />
              <Metric label="Done" value={b.counters.done} />
              <Metric label="Missed" value={b.counters.missed} />
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted">
                Chairs ({b.activeChairs} of {b.chairsTotal} active · free / busy; chairs are never reserved)
              </h4>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                {b.chairs.map((c) => (
                  <div
                    key={c.number}
                    className={
                      c.state === 'BUSY' ? 'rounded-2xl border-2 border-teal-deep bg-white p-3 text-navy-900' : 'rounded-2xl border border-line bg-slate-50 p-3 text-navy-900'
                    }
                  >
                    <div className="text-xs font-semibold">
                      Chair {c.number}
                      {c.active ? '' : ' · off'}
                    </div>
                    <div className="mt-1 text-xl font-extrabold tabular-nums">{c.state === 'BUSY' && c.token !== null ? `#${c.token}` : '—'}</div>
                    <div className="text-xs">
                      {c.state === 'BUSY' ? `Busy${c.label ? ` · ${c.label}` : ''}` : c.active ? 'Free' : 'Off'}
                      {c.state === 'BUSY' && c.since ? ` · since ${dt(c.since)}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>
      {b && (
        <>
          <Card
            title={`Line (${b.waiting.length})`}
            icon="clock"
            subtitle={
              [b.called.length ? `Called (take the first free chair): ${b.called.map((r) => `#${r.token}`).join(', ')}` : null, b.upNext ? `Up next: #${b.upNext.token}` : null].filter(Boolean).join(' · ') || undefined
            }
          >
            <Table rows={b.waiting} rowKey={(r) => r.id} empty="Nobody waiting." cols={cols(true)} />
          </Card>
          <Card title={`Serving (${b.serving.length})`} icon="scissors">
            <Table rows={b.serving} rowKey={(r) => r.id} empty="Nobody in a chair." cols={cols(true)} />
          </Card>
          <Card title={`Missed (${b.missed.length})`} icon="alert">
            <Table rows={b.missed} rowKey={(r) => r.id} empty="No missed entries." cols={cols(true)} />
          </Card>
          <Card title={`Done & removed today (${b.doneRemoved.length})`} icon="check">
            <Table rows={b.doneRemoved} rowKey={(r) => r.id} empty="Nothing finished yet." cols={cols(false)} />
          </Card>
        </>
      )}
      <ConfirmDialog
        open={!!remove}
        onClose={() => setRemove(null)}
        title={`Remove #${remove?.token ?? ''} from the queue?`}
        tone="danger"
        description="The entry is removed with reason ADMIN and the customer is told. The owner gets no undo for it. Use this for support or abuse cases."
        confirmLabel="Remove entry"
        onConfirm={(note) => run.mutateAsync({ id: remove!.id, note })}
      />
    </div>
  );
}

const Metric = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="rounded-2xl border border-line bg-slate-50 p-4">
    <div className="text-xs font-semibold text-muted">{label}</div>
    <div className="mt-1 text-2xl font-extrabold tabular-nums text-navy-900">{value}</div>
  </div>
);

/* ------------------------------------------------------------------ ratings & feedback */

function Feedback({ s }: { s: AdminSalonDetail }) {
  const q = useApi<AdminFeedbackList>(['feedback', 'salon', s.id], '/admin/feedback', { query: { salonId: s.id, page: 1, pageSize: 20 } });
  return (
    <Card
      title="Ratings & feedback"
      icon="star"
      subtitle={s.rating ? `${s.rating.avg.toFixed(2)} ★ average from ${s.rating.count} ratings (excluded ratings left out). Shown publicly from 5 ratings (L6).` : 'No ratings yet.'}
      actions={
        <Link href={`/admin/feedback?salonId=${encodeURIComponent(s.id)}`} className="text-sm font-semibold text-teal-deep underline underline-offset-2">
          Moderate
        </Link>
      }
    >
      <QueryState q={q}>
        {(d) => (
          <Table
            rows={d.items}
            rowKey={(r) => r.id}
            empty="No feedback yet."
            cols={[
              { h: 'When', c: (r) => dtFull(r.createdAt) },
              { h: 'Rating', c: (r) => <span className={r.ratingExcluded ? 'line-through' : ''}>{'★'.repeat(r.rating)}</span> },
              { h: 'Tags', c: (r) => (r.tags.length ? r.tags.map(titleCase).join(', ') : '—') },
              { h: 'Comment', c: (r) => (r.commentHidden ? <Chip tone="muted">Hidden</Chip> : (r.comment ?? <span className="text-muted">—</span>)) },
              {
                h: 'Flags',
                c: (r) => (
                  <span className="flex flex-wrap gap-1">
                    {r.reported && <Chip tone="warn">Reported</Chip>}
                    {r.ratingExcluded && <Chip tone="bad">Excluded</Chip>}
                  </span>
                ),
              },
            ]}
          />
        )}
      </QueryState>
    </Card>
  );
}
