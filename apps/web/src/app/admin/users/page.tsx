'use client';

import { canConvertRole, CONFIG_DEFAULTS, normalizeIndianPhone, type UserRole } from '@qcut/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Card, Chip, ConfirmDialog, Empty, ErrorBox, Field, Input, KV, Notice, PageHeader, Spinner, StatusChip, Table } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dateLabel, dt, dtFull, titleCase } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import type { AdminCustomerView } from '@/lib/types';

const ROLE_LABEL: Record<UserRole, string> = { CUSTOMER: 'Customer', OWNER: 'Salon owner' };

/**
 * ADM-05 customers and accounts. `GET /admin/customers?phone=` searches all app users, owners included (the
 * search is audited); the account is then shown from `GET /admin/customers/:id` (also deep-linkable as ?id=).
 * Actions: block, lift, void a miss, force logout, and the L1 audited role conversion (reason + ticket).
 */
function UsersInner() {
  const qc = useQueryClient();
  const router = useRouter();
  const sp = useSearchParams();
  const id = sp.get('id');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [searchError, setSearchError] = useState<unknown>(null);
  const [notFound, setNotFound] = useState(false);
  const normalized = normalizeIndianPhone(input);
  const q = useApi<AdminCustomerView>(['customer', id], id ? `/admin/customers/${encodeURIComponent(id)}` : null);

  const search = async (phone: string) => {
    setBusy(true);
    setSearchError(null);
    setNotFound(false);
    try {
      const u = await api<AdminCustomerView>('/admin/customers', { query: { phone } });
      qc.setQueryData(['customer', u.id, null], u);
      router.replace(`/admin/users?id=${encodeURIComponent(u.id)}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') setNotFound(true);
      else setSearchError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="ADM-05" title="Customers & accounts" subtitle="Find any app account (customer or salon owner) by its exact mobile number. Every search is recorded in the audit log." />
      <Card>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (normalized) void search(normalized);
          }}
        >
          <Field label="Mobile number" error={input && !normalized ? 'Enter a valid 10-digit Indian mobile number.' : null}>
            <Input className="w-64" inputMode="tel" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} placeholder="98xxxxxxxx" />
          </Field>
          <Button type="submit" disabled={!normalized} loading={busy}>
            Search
          </Button>
        </form>
      </Card>
      <div className="mt-5">
        {notFound ? (
          <Empty title="No account found" text="No customer or owner account uses this number." icon="user" />
        ) : searchError ? (
          <ErrorBox error={searchError} />
        ) : !id ? (
          <Empty title="Search by phone" text="Enter the account's full mobile number. Partial matches aren't supported, by design." icon="search" />
        ) : q.isLoading ? (
          <Spinner />
        ) : q.error ? (
          q.error.code === 'NOT_FOUND' ? <Empty title="Account not found" text="This account no longer exists." icon="user" /> : <ErrorBox error={q.error} onRetry={() => q.refetch()} />
        ) : q.data ? (
          <Account u={q.data} />
        ) : null}
      </div>
    </>
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <UsersInner />
    </Suspense>
  );
}

function Account({ u }: { u: AdminCustomerView }) {
  const qc = useQueryClient();
  const key = ['customer', u.id, null];
  const setView = (v: AdminCustomerView) => qc.setQueryData(key, v);
  const [dialog, setDialog] = useState<null | 'block' | 'lift' | 'logout' | 'convert' | { voidMiss: string }>(null);
  const [until, setUntil] = useState('');
  const [ticket, setTicket] = useState('');
  const [reason, setReason] = useState('');

  const block = useAction((note: string) => api<AdminCustomerView>(`/admin/customers/${u.id}/block`, { body: { until: until ? new Date(`${until}T23:59:59+05:30`).getTime() : null, note } }), {
    onSuccess: setView,
    success: 'Account blocked from joining.',
    silentError: true,
  });
  const lift = useAction((note: string) => api<AdminCustomerView>(`/admin/customers/${u.id}/restrictions/${u.restriction!.id}/lift`, { body: { note } }), { onSuccess: setView, success: 'Restriction lifted.', silentError: true });
  const logout = useAction((note: string) => api(`/admin/users/${u.id}/force-logout`, { body: { note } }), { invalidate: [['customer', u.id]], success: 'Signed out on every device.', silentError: true });
  const voidMiss = useAction((v: { missId: string; note: string }) => api<AdminCustomerView>(`/admin/customers/${u.id}/misses/${v.missId}/void`, { body: { note: v.note } }), {
    onSuccess: setView,
    success: 'Miss voided.',
    silentError: true,
  });
  const toRole: UserRole = u.role === 'CUSTOMER' ? 'OWNER' : 'CUSTOMER';
  const convert = useAction(() => api<AdminCustomerView>(`/admin/users/${u.id}/convert-role`, { body: { toRole, reason: reason.trim(), ticket: ticket.trim() } }), {
    onSuccess: setView,
    success: `Role converted to ${ROLE_LABEL[toRole]}.`,
    silentError: true,
  });
  const convertible = canConvertRole({ hasActiveEntry: !!u.activeEntry, hasSalon: !!u.salonId, reason, ticket });
  const blockedFacts = !!u.activeEntry || !!u.salonId;
  const missLimit = CONFIG_DEFAULTS['abuse.miss_limit'];

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_1.2fr]">
      <div className="space-y-5">
        <Card
          title={u.displayName ?? 'Unnamed account'}
          icon="user"
          subtitle={<span className="font-mono">{u.id}</span>}
          actions={
            <span className="flex gap-1.5">
              <Chip tone="info">{ROLE_LABEL[u.role]}</Chip>
              <StatusChip status={u.status} />
            </span>
          }
        >
          <KV
            items={[
              { k: 'Signed up', v: dtFull(u.createdAt) },
              { k: 'Misses (30 days)', v: <Chip tone={u.missCount30d >= missLimit ? 'bad' : u.missCount30d >= 2 ? 'warn' : 'ok'}>{u.missCount30d}</Chip> },
              {
                k: 'Join restriction',
                v: u.restriction ? (
                  <span>
                    <Chip tone="bad">{u.restriction.reason === 'AUTO' ? 'Auto cool-off' : 'Blocked by admin'}</Chip> until {dt(u.restriction.until)}
                  </span>
                ) : (
                  'None'
                ),
              },
              {
                k: 'Active entry',
                v: u.activeEntry ? (
                  <span>
                    <StatusChip status={u.activeEntry.state} />{' '}
                    <Link className="font-semibold text-teal-deep underline underline-offset-2" href={`/admin/salons/${u.activeEntry.salonId}`}>
                      at salon
                    </Link>
                  </span>
                ) : (
                  'None'
                ),
              },
              {
                k: 'Salon',
                v: u.salonId ? (
                  <Link className="font-semibold text-teal-deep underline underline-offset-2" href={`/admin/salons/${u.salonId}`}>
                    Open salon
                  </Link>
                ) : (
                  'None'
                ),
              },
            ]}
          />
          <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
            {u.restriction ? (
              <Button tone="outline" onClick={() => setDialog('lift')}>
                Lift restriction
              </Button>
            ) : (
              <Button tone="outline" onClick={() => setDialog('block')}>
                Block from joining
              </Button>
            )}
            <Button tone="outline" onClick={() => setDialog('logout')}>
              Force logout
            </Button>
            <Button tone="outline" onClick={() => setDialog('convert')}>
              Convert role…
            </Button>
          </div>
        </Card>
        <Notice tone="info">Owners never see customer phone numbers (BR-22). This view never shows the full number either.</Notice>
      </div>
      <div className="space-y-5">
        <Card title="Misses" icon="alert" subtitle="Voiding a miss removes it from the 30-day count (BR-19).">
          <Table
            rows={u.misses}
            rowKey={(r) => r.id}
            empty="No misses recorded."
            cols={[
              { h: 'When', c: (r) => dtFull(r.at) },
              {
                h: 'Salon',
                c: (r) => (
                  <Link className="text-teal-deep underline underline-offset-2" href={`/admin/salons/${r.salonId}`}>
                    Open
                  </Link>
                ),
              },
              { h: 'Status', c: (r) => (r.voided ? <Chip tone="muted">Voided</Chip> : <Chip tone="bad">Counts</Chip>) },
              {
                h: '',
                c: (r) =>
                  r.voided ? null : (
                    <Button size="sm" tone="outline" onClick={() => setDialog({ voidMiss: r.id })}>
                      Void
                    </Button>
                  ),
              },
            ]}
          />
        </Card>
        <Card title="Recent entries" icon="ticket">
          <Table
            rows={u.recentEntries}
            rowKey={(r) => r.entryId}
            empty="No queue entries yet."
            cols={[
              { h: 'Day', c: (r) => dateLabel(r.businessDate) },
              { h: 'Salon', c: (r) => <Link className="text-teal-deep underline underline-offset-2" href={`/admin/salons/${r.salonId}`}>{r.salonName}</Link> },
              { h: 'Token', c: (r) => `#${r.token}` },
              {
                h: 'Outcome',
                c: (r) => (
                  <span className="flex flex-wrap items-center gap-1">
                    <StatusChip status={r.state} />
                    {r.removalReason && <span className="text-xs text-muted">{titleCase(r.removalReason)}</span>}
                    {r.leftReason && <span className="text-xs text-muted">{titleCase(r.leftReason)}</span>}
                    {r.autoCompleted && <span className="text-xs text-muted">auto-completed</span>}
                  </span>
                ),
              },
            ]}
          />
        </Card>
      </div>

      <ConfirmDialog
        open={dialog === 'block'}
        onClose={() => setDialog(null)}
        title="Block this account from joining queues?"
        tone="danger"
        description="A manual restriction (reason ADMIN). They can still sign in and see their history."
        extra={
          <Field label="Until (IST, inclusive)" hint="Leave empty to block until lifted.">
            <Input type="date" value={until} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setUntil(e.target.value)} />
          </Field>
        }
        confirmLabel="Block"
        onConfirm={(note) => block.mutateAsync(note)}
      />
      <ConfirmDialog open={dialog === 'lift'} onClose={() => setDialog(null)} title="Lift the join restriction?" description="They can join queues again straight away." confirmLabel="Lift restriction" onConfirm={(note) => lift.mutateAsync(note)} />
      <ConfirmDialog
        open={dialog === 'logout'}
        onClose={() => setDialog(null)}
        title="Sign this account out everywhere?"
        description="Every device session is revoked; the app shows the sign-in screen at once."
        confirmLabel="Force logout"
        tone="danger"
        onConfirm={(note) => logout.mutateAsync(note)}
      />
      <ConfirmDialog
        open={typeof dialog === 'object' && dialog !== null}
        onClose={() => setDialog(null)}
        title="Void this miss?"
        description="Use this when the miss wasn't the customer's fault (for example a salon error)."
        confirmLabel="Void miss"
        onConfirm={(note) => voidMiss.mutateAsync({ missId: (dialog as { voidMiss: string }).voidMiss, note })}
      />
      <ConfirmDialog
        open={dialog === 'convert'}
        onClose={() => {
          setDialog(null);
          setReason('');
          setTicket('');
        }}
        wide
        title={`Convert ${ROLE_LABEL[u.role].toLowerCase()} → ${ROLE_LABEL[toRole].toLowerCase()}?`}
        tone="danger"
        noteRequired={false}
        description={
          <span>
            An audited support action for <b>mistaken sign-ups only</b> (L1). It is allowed only when the account has no active queue entry and no salon. The person keeps their phone number; the role
            choice is otherwise permanent.
          </span>
        }
        extra={
          <>
            {blockedFacts && (
              <Notice tone="bad">
                Not allowed: {u.activeEntry ? 'the account has an active queue entry' : ''}
                {u.activeEntry && u.salonId ? ' and ' : ''}
                {u.salonId ? 'the account has a salon' : ''}.
              </Notice>
            )}
            <Field label="Reason" required hint="Why the sign-up was a mistake (at least 3 characters).">
              <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label="Support ticket reference" required>
              <Input value={ticket} maxLength={64} onChange={(e) => setTicket(e.target.value)} />
            </Field>
          </>
        }
        canConfirm={convertible}
        confirmLabel="Convert role"
        onConfirm={() => convert.mutateAsync()}
      />
    </div>
  );
}
