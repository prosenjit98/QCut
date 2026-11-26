'use client';

import { adminUserCreateRequestSchema, type AdminRole } from '@qcut/shared';
import { useState } from 'react';
import { Button, Card, Checkbox, Chip, ConfirmDialog, ErrorBox, Field, Input, Notice, PageHeader, QueryState, Select, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { dtFull } from '@/lib/format';
import { useAction, useApi, useSession, useToast } from '@/lib/hooks';
import { firstIssue } from '@/lib/lists';
import type { SetupTokenResult, StaffView } from '@/lib/types';

const STAFF_KEY = ['admin', 'admin-users'];
const roleLabel = (r: AdminRole) => (r === 'AGENT' ? 'Field agent' : 'Super admin');

/**
 * Field agents & staff (ADM-04, ADM-08): list, create (returns a one-time 72 h setup token), re-issue a setup
 * token (lost password or authenticator) and deactivate (sessions revoked; deactivating yourself is refused).
 */
export default function StaffPage() {
  const session = useSession();
  const q = useApi<{ items: StaffView[] }>(STAFF_KEY, '/admin/admin-users');
  const [deactivate, setDeactivate] = useState<StaffView | null>(null);
  const [reset, setReset] = useState<StaffView | null>(null);
  const [issued, setIssued] = useState<SetupTokenResult | null>(null);
  const readers = (q.data?.items ?? []).filter((r) => r.active && r.capabilities.includes('COMPLIANCE_READER')).length;

  const deact = useAction((v: { id: string; note: string }) => api<StaffView>(`/admin/admin-users/${encodeURIComponent(v.id)}/deactivate`, { body: { note: v.note } }), {
    invalidate: [STAFF_KEY],
    success: 'Account deactivated and signed out everywhere.',
    silentError: true,
  });
  const reissue = useAction((v: { id: string; note: string }) => api<SetupTokenResult>(`/admin/admin-users/${encodeURIComponent(v.id)}/setup-token`, { body: { note: v.note } }), {
    invalidate: [STAFF_KEY],
    silentError: true,
    onSuccess: setIssued,
  });

  return (
    <>
      <PageHeader
        eyebrow="Access · ADM-04, ADM-08"
        title="Field agents & staff"
        subtitle="Staff sign in with email, password and an authenticator code, and are signed out after 30 minutes idle. Every write they make is audited."
      />
      {issued && (
        <div className="mb-5">
          <SetupTokenPanel result={issued} onDismiss={() => setIssued(null)} />
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="Staff accounts" icon="users">
            <QueryState q={q}>
              {(d) => (
                <Table
                  rows={d.items}
                  rowKey={(r) => r.id}
                  empty="No staff accounts yet."
                  cols={[
                    {
                      h: 'Email',
                      c: (r) => (
                        <div>
                          <div className="font-semibold">{r.email}</div>
                          {r.id === session?.admin.id && <div className="text-xs text-muted">You</div>}
                        </div>
                      ),
                    },
                    { h: 'Role', c: (r) => <Chip tone={r.role === 'AGENT' ? 'info' : 'tealOutline'}>{roleLabel(r.role)}</Chip> },
                    { h: 'Capabilities', c: (r) => (r.capabilities.includes('COMPLIANCE_READER') ? <Chip tone="warn">Compliance reader</Chip> : <span className="text-muted">—</span>) },
                    {
                      h: 'Status',
                      c: (r) => (!r.active ? <Chip tone="muted">Deactivated</Chip> : r.setupPending ? <Chip tone="warn">Setup pending</Chip> : <Chip tone="ok">Active</Chip>),
                    },
                    { h: 'Last sign-in', c: (r) => <span className="whitespace-nowrap text-xs">{r.lastLoginAt ? dtFull(r.lastLoginAt) : 'Never'}</span> },
                    {
                      h: '',
                      className: 'text-right',
                      c: (r) =>
                        !r.active ? null : (
                          <span className="flex flex-col items-end gap-1.5">
                            <Button size="sm" tone="outline" onClick={() => setReset(r)}>
                              New setup link
                            </Button>
                            {r.id !== session?.admin.id && (
                              <Button size="sm" tone="ghost" onClick={() => setDeactivate(r)}>
                                Deactivate
                              </Button>
                            )}
                          </span>
                        ),
                    },
                  ]}
                />
              )}
            </QueryState>
          </Card>
          <Card title="What a field agent can do" icon="shield">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-navy-900">
              <li>Create draft salons for an owner&apos;s phone number, and see only their own drafts.</li>
              <li>Capture the on-site pin (accuracy 50 m or better) and shop photos.</li>
              <li>The owner accepts the draft with an OTP on their own phone.</li>
            </ul>
            <p className="mt-3 text-sm text-muted">
              Field agents cannot search users, see customers or configuration, verify salons, or open any admin page. The web app hides everything else from them and the API refuses it (AGENT_SCOPE / FORBIDDEN).
            </p>
          </Card>
        </div>
        <CreateStaff readers={readers} onCreated={setIssued} />
      </div>
      <ConfirmDialog
        open={!!deactivate}
        onClose={() => setDeactivate(null)}
        title={`Deactivate ${deactivate?.email ?? ''}?`}
        tone="danger"
        description="They can no longer sign in and every session ends at once. Their drafts and audit history stay."
        confirmLabel="Deactivate"
        onConfirm={(note) => deact.mutateAsync({ id: deactivate!.id, note })}
      />
      <ConfirmDialog
        open={!!reset}
        onClose={() => setReset(null)}
        title={`Issue a new setup link for ${reset?.email ?? ''}?`}
        tone="danger"
        description="For a lost password or authenticator. Their password and authenticator are reset and their sessions end; they enrol again with the new link (valid 72 hours)."
        confirmLabel="Reset and issue link"
        onConfirm={(note) => reissue.mutateAsync({ id: reset!.id, note })}
      />
    </>
  );
}

/** One-time display of a setup token and its /setup link (the token is never shown again). */
function SetupTokenPanel({ result, onDismiss }: { result: SetupTokenResult; onDismiss: () => void }) {
  const toast = useToast();
  const url = typeof window === 'undefined' ? '/setup' : `${window.location.origin}/setup#token=${encodeURIComponent(result.setupToken)}`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied.`, 'ok');
    } catch {
      toast('Copy failed: select the text and copy it manually.', 'bad');
    }
  };
  return (
    <Card title={`Setup link for ${result.email}`} icon="key" subtitle={`${roleLabel(result.role)} · valid until ${dtFull(result.setupExpiresAt)} · single use`}>
      <Notice tone="warn">Shown once. Hand it to the person over a trusted channel. It stops working once they set a password.</Notice>
      <div className="mt-4 space-y-3">
        <Field label="Setup link">
          <div className="flex gap-2">
            <Input readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button tone="outline" onClick={() => copy(url, 'Link')}>
              Copy
            </Button>
          </div>
        </Field>
        <Field label="Setup token (if they open /setup directly)">
          <div className="flex gap-2">
            <Input readOnly value={result.setupToken} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button tone="outline" onClick={() => copy(result.setupToken, 'Token')}>
              Copy
            </Button>
          </div>
        </Field>
        <div className="flex justify-end">
          <Button tone="ghost" onClick={onDismiss}>
            I&apos;ve handed it over
          </Button>
        </div>
      </div>
    </Card>
  );
}

function CreateStaff({ readers, onCreated }: { readers: number; onCreated: (a: SetupTokenResult) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AdminRole>('AGENT');
  const [reader, setReader] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = useAction((body: unknown) => api<SetupTokenResult>('/admin/admin-users', { body }), {
    invalidate: [STAFF_KEY],
    success: 'Staff account created.',
    silentError: true,
    onSuccess: (a) => {
      onCreated(a);
      setEmail('');
      setReader(false);
    },
  });
  const submit = () => {
    const p = adminUserCreateRequestSchema.safeParse({ email: email.trim(), role, capabilities: role === 'SUPER_ADMIN' && reader ? ['COMPLIANCE_READER'] : [] });
    if (!p.success) return setError(firstIssue(p.error));
    setError(null);
    create.mutate(p.data);
  };
  return (
    <Card title="Create staff account" icon="plus" subtitle="The account starts with no password. You get a one-time setup link to hand over.">
      <div className="space-y-4">
        <Field label="Work email" required>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="agent@qcut.example" />
        </Field>
        <Field label="Role" required>
          <Select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as AdminRole);
              setReader(false);
            }}
          >
            <option value="AGENT">Field agent (drafts and pins only)</option>
            <option value="SUPER_ADMIN">Super admin</option>
          </Select>
        </Field>
        {role === 'SUPER_ADMIN' && (
          <div className="space-y-2 rounded-xl border border-line p-3">
            <Checkbox checked={reader} onChange={setReader} label="Compliance reader (sealed log, ADM-09)" />
            <p className="text-xs text-muted">At most 2 accounts may hold this capability. Active readers now: {readers}.</p>
            {reader && readers >= 2 && <Notice tone="warn">2 readers already exist; the API will refuse a third.</Notice>}
          </div>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        {create.error && <ErrorBox error={create.error} />}
        <Button className="w-full" loading={create.isPending} onClick={submit}>
          Create account
        </Button>
      </div>
    </Card>
  );
}
