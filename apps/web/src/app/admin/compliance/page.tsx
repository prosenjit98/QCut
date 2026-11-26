'use client';

import { complianceRequestCreateSchema } from '@qcut/shared';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Card, ConfirmDialog, Empty, ErrorBox, Field, Input, Notice, PageHeader, QueryState, Select, Spinner, StatusChip, Table, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dtFull, shortHash } from '@/lib/format';
import { useAction, useApi, useSession, useToast } from '@/lib/hooks';
import { firstIssue } from '@/lib/lists';
import type { ComplianceRequestView, Items, SealedRecordView } from '@/lib/types';

const REQ_KEY = ['admin', 'compliance-requests'];

const PURPOSES = [
  { id: 'SEVENTH_SCHEDULE_STATE', label: 'State use (Seventh Schedule, national interest or under law)' },
  { id: 'SEVENTH_SCHEDULE_ASSESSMENT', label: 'Assessment (Seventh Schedule, significant data fiduciary)' },
] as const;
const purposeLabel = (p: string) => PURPOSES.find((x) => x.id === p)?.label ?? p;

/**
 * ADM-09 sealed compliance log (DPDP Rule 8(3)). Read-only. Readers hold the COMPLIANCE_READER capability (at
 * most 2 accounts). A read needs a request approved by the OTHER reader; without one the API refuses and alerts.
 * Every read is audited server-side.
 */
export default function CompliancePage() {
  const session = useSession();
  if (session === undefined) return <Spinner />;
  const reader = !!session?.admin.capabilities.includes('COMPLIANCE_READER');
  return (
    <>
      <PageHeader
        eyebrow="Compliance · ADM-09"
        title="Sealed compliance log"
        subtitle="Encrypted, append-only log kept under DPDP Rule 8(3). Used only for Seventh Schedule requests. Entries are erased 1 year after processing."
      />
      {!reader ? (
        <Empty
          icon="lock"
          title="Compliance readers only"
          text="This log can only be opened by the two staff accounts that hold the compliance-reader capability. Ask an existing reader if a Seventh Schedule request needs handling."
        />
      ) : (
        <Reader myId={session!.admin.id} />
      )}
    </>
  );
}

function Reader({ myId }: { myId: string }) {
  const q = useApi<Items<ComplianceRequestView>>(REQ_KEY, '/admin/compliance/requests');
  const [approve, setApprove] = useState<ComplianceRequestView | null>(null);
  const [readFor, setReadFor] = useState('');
  const toast = useToast();
  const run = useAction((v: { id: string; note: string }) => api<ComplianceRequestView>(`/admin/compliance/requests/${encodeURIComponent(v.id)}/approve`, { body: { note: v.note } }), {
    invalidate: [REQ_KEY],
    silentError: true,
    onSuccess: () => toast('Request approved.', 'ok'),
  });
  return (
    <div className="space-y-5">
      <Notice tone="warn" icon="shield">
        Every read of this log is recorded in the audit log. A read without an <b>approved</b> request is refused and raises an alert. Request approval must come from the <b>other</b> compliance reader.
      </Notice>
      <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
        <CreateRequest />
        <Card title="2. Requests" icon="clipboard" subtitle="Newest first. Approve requests the other reader created; then read records for an approved request.">
          <QueryState q={q}>
            {(d) => (
              <Table
                rows={d.items}
                rowKey={(r) => r.id}
                empty="No compliance requests yet."
                cols={[
                  {
                    h: 'Request',
                    c: (r) => (
                      <div className="max-w-[16rem]">
                        <div className="font-semibold">{r.externalRef}</div>
                        <div className="text-xs text-muted">{purposeLabel(r.purpose)}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted">{r.id}</div>
                      </div>
                    ),
                  },
                  { h: 'Status', c: (r) => <StatusChip status={r.status} /> },
                  { h: 'Created', c: (r) => <span className="text-xs">{dtFull(r.createdAt)}{r.createdById === myId ? ' · by you' : ''}</span> },
                  {
                    h: '',
                    className: 'text-right',
                    c: (r) =>
                      r.status === 'PENDING' ? (
                        r.createdById === myId ? (
                          <span className="text-xs text-muted">Waiting for the other reader</span>
                        ) : (
                          <Button size="sm" onClick={() => setApprove(r)}>
                            Approve
                          </Button>
                        )
                      ) : r.status === 'APPROVED' ? (
                        <Button size="sm" tone="outline" onClick={() => setReadFor(r.id)}>
                          Read records
                        </Button>
                      ) : null,
                  },
                ]}
              />
            )}
          </QueryState>
        </Card>
      </div>
      <ReadRecords key={readFor} initialRequestId={readFor} />
      <ConfirmDialog
        open={!!approve}
        onClose={() => setApprove(null)}
        title="Approve compliance request"
        description={
          <>
            Approving <b>{approve?.externalRef}</b> lets compliance readers read matching sealed records. Confirm that the external request is genuine.
            <span className="mt-2 block text-xs">{approve?.note}</span>
          </>
        }
        confirmLabel="Approve"
        onConfirm={async (note) => {
          try {
            await run.mutateAsync({ id: approve!.id, note });
          } catch (e) {
            if (e instanceof ApiError && e.code === 'FORBIDDEN') throw new Error('Refused: a request must be approved by the other compliance reader, not the one who created it.');
            throw e;
          }
        }}
      />
    </div>
  );
}

function CreateRequest() {
  const toast = useToast();
  const qc = useQueryClient();
  const [externalRef, setExternalRef] = useState('');
  const [purpose, setPurpose] = useState<string>(PURPOSES[0].id);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const p = complianceRequestCreateSchema.safeParse({ externalRef, purpose, note });
    if (!p.success) return setError(firstIssue(p.error));
    setError(null);
    setApiError(null);
    setBusy(true);
    try {
      await api<ComplianceRequestView>('/admin/compliance/requests', { body: p.data });
      void qc.invalidateQueries({ queryKey: REQ_KEY });
      toast('Request created. The other compliance reader must approve it.', 'ok');
      setExternalRef('');
      setNote('');
    } catch (e) {
      setApiError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="1. Create a request" icon="file" subtitle="Record the official request before any read.">
      <div className="space-y-4">
        <Field label="External reference" required hint="The authority's letter or order number (3–120 characters).">
          <Input value={externalRef} maxLength={120} onChange={(e) => setExternalRef(e.target.value)} />
        </Field>
        <Field label="Purpose" required>
          <Select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            {PURPOSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Note" required hint="Scope of the request (3–1000 characters).">
          <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <Notice tone="bad">{error}</Notice>}
        {apiError ? <ErrorBox error={apiError} /> : null}
        <Button loading={busy} onClick={submit}>
          Create request
        </Button>
      </div>
    </Card>
  );
}

function ReadRecords({ initialRequestId }: { initialRequestId: string }) {
  const [requestId, setRequestId] = useState(initialRequestId);
  const [subjectHash, setSubjectHash] = useState('');
  const [kind, setKind] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [records, setRecords] = useState<SealedRecordView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const hashOk = !subjectHash.trim() || /^[0-9a-f]{64}$/i.test(subjectHash.trim());

  const read = async () => {
    setLoading(true);
    setError(null);
    setRecords(null);
    try {
      const r = await api<Items<SealedRecordView>>('/admin/compliance/records', {
        query: { requestId: requestId.trim(), subjectHash: subjectHash.trim() || undefined, kind: kind.trim() || undefined },
      });
      setRecords(r.items);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="3. Read sealed records" icon="lock" subtitle="Read-only. Needs an approved request id.">
      <div className="grid gap-3 md:grid-cols-[1fr_1.4fr_0.8fr_auto]">
        <Field label="Approved request id" required>
          <Input value={requestId} onChange={(e) => setRequestId(e.target.value)} />
        </Field>
        <Field label="Subject hash (optional)" error={hashOk ? null : '64 hex characters'}>
          <Input value={subjectHash} onChange={(e) => setSubjectHash(e.target.value)} className="font-mono text-xs" />
        </Field>
        <Field label="Kind (optional)">
          <Input value={kind} onChange={(e) => setKind(e.target.value)} placeholder="e.g. WALK_IN_NAME" />
        </Field>
        <div className="flex items-end">
          <Button disabled={!requestId.trim() || !hashOk} loading={loading} onClick={() => setConfirm(true)}>
            Read records
          </Button>
        </div>
      </div>
      <div className="mt-5">
        {loading ? (
          <Spinner />
        ) : error ? (
          error instanceof ApiError && error.code === 'COMPLIANCE_REQUEST_REQUIRED' ? (
            <Notice tone="bad" icon="ban">
              <b>Refused and alerted: no approved request.</b> The request id is unknown, not yet approved by the other reader, or closed. This attempt has been recorded.
            </Notice>
          ) : (
            <ErrorBox error={error} onRetry={read} />
          )
        ) : records === null ? null : (
          <Table
            rows={records}
            rowKey={(r) => r.id}
            empty="No sealed records match this request and filters."
            cols={[
              { h: 'Record', c: (r) => <span className="font-mono text-xs">{r.id}</span> },
              { h: 'Kind', c: (r) => <span className="font-mono text-xs font-semibold">{r.kind}</span> },
              { h: 'Subject', c: (r) => <span className="font-mono text-xs" title={r.subjectHash ?? ''}>{shortHash(r.subjectHash)}</span> },
              { h: 'Processed', c: (r) => dtFull(r.processedAt) },
              { h: 'Erased on', c: (r) => dtFull(r.eraseAt) },
              {
                h: 'Payload',
                className: 'min-w-[260px]',
                c: (r) => (
                  <details>
                    <summary className="cursor-pointer text-xs font-semibold text-teal-deep">Show (read-only)</summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-50 p-2 font-mono text-[11px] text-navy-900">{JSON.stringify(r.payload, null, 2)}</pre>
                  </details>
                ),
              },
            ]}
          />
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Read the sealed log"
        description="This read will be recorded in the audit log against your account and the request id. Continue only for the purpose stated in the approved request."
        confirmLabel="Read records"
        noteRequired={false}
        onConfirm={() => {
          void read();
        }}
      />
    </Card>
  );
}
