'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Card, Chip, Empty, ErrorBox, Field, Input, PageHeader, Pagination, Spinner, Table } from '@/components/ui';
import { dtFull, shortHash } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { AuditList } from '@/lib/types';

const PAGE_SIZE = 50;

/**
 * ADM-08 audit log viewer. Deep-linkable: /admin/audit?targetId=…&action=…&actorId=…
 * Personal-data fields are stored as field name + HMAC only (BR-22), so values never appear here.
 */
function AuditInner() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = { actorId: params.get('actorId') ?? '', action: params.get('action') ?? '', targetId: params.get('targetId') ?? '' };
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const q = useApi<AuditList>(['admin', 'audit'], '/admin/audit', { query: { page, pageSize: PAGE_SIZE, ...filters } });

  const apply = (f: typeof initial) => {
    setFilters(f);
    setPage(1);
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    router.replace(`/admin/audit${qs.toString() ? `?${qs}` : ''}`);
  };
  const active = Object.values(filters).some(Boolean);

  return (
    <>
      <PageHeader
        eyebrow="Compliance · ADM-08"
        title="Audit log"
        subtitle="Every admin write and support action. Personal-data fields are recorded as the field name plus a hash, never the value (BR-22). Kept for 3 years."
      />
      <Card className="mb-5">
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            apply({ actorId: draft.actorId.trim(), action: draft.action.trim(), targetId: draft.targetId.trim() });
          }}
        >
          <Field label="Actor id">
            <Input value={draft.actorId} onChange={(e) => setDraft({ ...draft, actorId: e.target.value })} placeholder="Admin or user id" />
          </Field>
          <Field label="Action">
            <Input value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })} placeholder="e.g. SALON_VERIFY" />
          </Field>
          <Field label="Target id">
            <Input value={draft.targetId} onChange={(e) => setDraft({ ...draft, targetId: e.target.value })} placeholder="Salon, user or config id" />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit">Filter</Button>
            {active && (
              <Button
                tone="ghost"
                onClick={() => {
                  const empty = { actorId: '', action: '', targetId: '' };
                  setDraft(empty);
                  apply(empty);
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </form>
      </Card>
      <Card title="Entries" icon="receipt">
        {q.isLoading ? (
          <Spinner />
        ) : q.error ? (
          <ErrorBox error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data?.items.length ? (
          <Empty text={active ? 'No audit entries match these filters.' : 'No audit entries yet.'} icon="receipt" />
        ) : (
          <>
            <Table
              rows={q.data.items}
              rowKey={(r) => r.id}
              cols={[
                { h: 'Time (IST)', c: (r) => <span className="whitespace-nowrap">{dtFull(r.at)}</span> },
                {
                  h: 'Actor',
                  c: (r) => (
                    <div className="space-y-1">
                      <Chip tone={r.actorType === 'ADMIN' ? 'tealOutline' : r.actorType === 'SYSTEM' ? 'muted' : 'info'}>{r.actorType}</Chip>
                      {r.actorId && (
                        <button className="block font-mono text-[11px] text-teal-deep underline-offset-2 hover:underline" onClick={() => apply({ ...filters, actorId: r.actorId! })}>
                          {r.actorId}
                        </button>
                      )}
                    </div>
                  ),
                },
                { h: 'Action', c: (r) => <span className="font-mono text-xs font-semibold">{r.action}</span> },
                {
                  h: 'Target',
                  c: (r) => (
                    <div>
                      <div className="text-xs font-semibold">{r.targetType}</div>
                      {r.targetId && (
                        <button className="font-mono text-[11px] text-teal-deep underline-offset-2 hover:underline" onClick={() => apply({ ...filters, targetId: r.targetId! })}>
                          {r.targetId}
                        </button>
                      )}
                    </div>
                  ),
                },
                {
                  h: 'Personal-data fields (hashed)',
                  c: (r) => {
                    const entries = Object.entries(r.fieldHashes ?? {});
                    if (!entries.length) return <span className="text-muted">—</span>;
                    return (
                      <ul className="space-y-0.5">
                        {entries.map(([field, hash]) => (
                          <li key={field} className="text-xs">
                            <span className="font-semibold">{field}</span> <span className="font-mono text-muted" title={hash}>{shortHash(hash)}</span>
                          </li>
                        ))}
                      </ul>
                    );
                  },
                },
              ]}
            />
            <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}

export default function AuditPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <AuditInner />
    </Suspense>
  );
}
