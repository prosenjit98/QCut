'use client';

import { SALON_TYPES, feedbackTagUpsertRequestSchema, parseReelUrl, reelThumbUrl, serviceTemplateUpsertRequestSchema, type ReelView } from '@qcut/shared';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button, Card, Checkbox, Chip, ConfirmDialog, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Spinner, Table, Tabs, Textarea, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { salonTypeLabel } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { asList, firstIssue } from '@/lib/lists';
import type { FeedbackTagView, Items, NotificationTemplateView, ServiceTemplateView } from '@/lib/types';

const ST_KEY = ['admin', 'service-templates'];
const FT_KEY = ['admin', 'feedback-tags'];
const NT_KEY = ['admin', 'notification-templates'];
const RL_KEY = ['admin', 'reels'];

/** ADM-07 reference data: service templates, feedback tags, QCut reels and the read-only notification templates. */
export default function ReferencePage() {
  const [tab, setTab] = useState('services');
  return (
    <>
      <PageHeader
        eyebrow="Reference data · ADM-07"
        title="Reference data"
        subtitle="Templates owners start from and the tags customers pick when rating a visit. Zones and areas have their own page."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'services', label: 'Service templates' },
          { id: 'tags', label: 'Feedback tags' },
          { id: 'reels', label: 'QCut reels' },
          { id: 'notifications', label: 'Notification templates' },
        ]}
      />
      {tab === 'services' && <ServiceTemplates />}
      {tab === 'tags' && <FeedbackTags />}
      {tab === 'reels' && <QcutReels />}
      {tab === 'notifications' && <NotificationTemplates />}
      <Card className="mt-5" title="Salon types" icon="store" subtitle="Which salon types can register and take joins.">
        <p className="text-sm text-muted">
          Enabled salon types are a configuration key (<span className="font-mono text-xs text-navy-900">salon_types.enabled</span>, takes effect next business day).{' '}
          <Link href="/admin/config" className="font-semibold text-teal-deep underline underline-offset-4">
            Open configuration
          </Link>
        </p>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ service templates */

function ServiceTemplates() {
  const q = useApi<Items<ServiceTemplateView>>(ST_KEY, '/admin/service-templates');
  const [type, setType] = useState('');
  const [editing, setEditing] = useState<ServiceTemplateView | 'new' | null>(null);
  const all = useMemo(() => asList<ServiceTemplateView>(q.data), [q.data]);
  const rows = all.filter((t) => !type || t.salonType === type);
  return (
    <Card
      title="Service templates"
      icon="scissors"
      subtitle="Default services and durations per salon type (SAL-03). Durations seed the wait estimate until a salon has learned its own."
      actions={
        <>
          <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by salon type" className="w-48">
            <option value="">All salon types</option>
            {SALON_TYPES.map((t) => (
              <option key={t} value={t}>
                {salonTypeLabel(t)}
              </option>
            ))}
          </Select>
          <Button size="sm" onClick={() => setEditing('new')}>
            Add template
          </Button>
        </>
      }
    >
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Table
          rows={rows}
          rowKey={(t) => t.id}
          empty={all.length ? 'No templates for this salon type.' : 'No service templates yet.'}
          cols={[
            { h: 'Code', c: (t) => <span className="font-mono text-xs">{t.code}</span> },
            { h: 'Type', c: (t) => salonTypeLabel(t.salonType) },
            {
              h: 'Name',
              c: (t) => (
                <div>
                  <div className="font-semibold">{t.name}</div>
                  <div className="text-xs text-muted">
                    <span lang="bn">{t.nameBn ?? '—'}</span> · <span lang="hi">{t.nameHi ?? '—'}</span>
                  </div>
                </div>
              ),
            },
            { h: 'Duration', c: (t) => `${t.durationMin} min` },
            { h: 'Queueable', c: (t) => <Chip tone={t.queueable ? 'ok' : 'muted'}>{t.queueable ? 'Yes' : 'No'}</Chip> },
            {
              h: '',
              className: 'text-right',
              c: (t) => (
                <Button size="sm" tone="outline" onClick={() => setEditing(t)}>
                  Edit
                </Button>
              ),
            },
          ]}
        />
      )}
      {editing && <ServiceTemplateModal tpl={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function ServiceTemplateModal({ tpl, onClose }: { tpl: ServiceTemplateView | null; onClose: () => void }) {
  const [f, setF] = useState({
    code: tpl?.code ?? '',
    salonType: tpl?.salonType ?? 'MALE',
    name: tpl?.name ?? '',
    nameBn: tpl?.nameBn ?? '',
    nameHi: tpl?.nameHi ?? '',
    durationMin: String(tpl?.durationMin ?? 20),
    queueable: tpl?.queueable ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = useAction(
    (body: unknown) => (tpl ? api(`/admin/service-templates/${encodeURIComponent(tpl.id)}`, { method: 'PATCH', body }) : api('/admin/service-templates', { body })),
    { invalidate: [ST_KEY], success: tpl ? 'Template updated' : 'Template created', onSuccess: onClose, silentError: true },
  );
  const submit = () => {
    const p = serviceTemplateUpsertRequestSchema.safeParse({
      ...f,
      nameBn: f.nameBn.trim() || null,
      nameHi: f.nameHi.trim() || null,
      durationMin: Number(f.durationMin),
    });
    if (!p.success) return setError(firstIssue(p.error));
    setError(null);
    save.mutate(p.data);
  };
  return (
    <Modal open onClose={onClose} title={tpl ? `Edit ${tpl.name}` : 'Add service template'}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" required>
            <Input value={f.code} onChange={(e) => set('code', e.target.value)} />
          </Field>
          <Field label="Salon type" required>
            <Select value={f.salonType} onChange={(e) => set('salonType', e.target.value)}>
              {SALON_TYPES.map((t) => (
                <option key={t} value={t}>
                  {salonTypeLabel(t)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Name (English)" required>
            <Input value={f.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Duration (minutes)" required hint="1–600">
            <Input type="number" min={1} max={600} value={f.durationMin} onChange={(e) => set('durationMin', e.target.value)} />
          </Field>
          <Field label="Name (Bengali)">
            <Input lang="bn" value={f.nameBn} onChange={(e) => set('nameBn', e.target.value)} />
          </Field>
          <Field label="Name (Hindi)">
            <Input lang="hi" value={f.nameHi} onChange={(e) => set('nameHi', e.target.value)} />
          </Field>
        </div>
        <Checkbox checked={f.queueable} onChange={(v) => set('queueable', v)} label="Queueable (customers can join the queue for this service)" />
        {error && <Notice tone="bad">{error}</Notice>}
        {save.error && <ErrorBox error={save.error} />}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={save.isPending} onClick={submit}>
          Save
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ feedback tags */

function FeedbackTags() {
  const q = useApi<Items<FeedbackTagView>>(FT_KEY, '/admin/feedback-tags');
  const [editing, setEditing] = useState<FeedbackTagView | 'new' | null>(null);
  const rows = useMemo(() => asList<FeedbackTagView>(q.data), [q.data]);
  return (
    <Card
      title="Feedback tags"
      icon="star"
      subtitle="Quick tags customers pick when rating a visit (FBK-01). A tag with no salon type applies to every type."
      actions={
        <Button size="sm" onClick={() => setEditing('new')}>
          Add tag
        </Button>
      }
    >
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Table
          rows={rows}
          rowKey={(t) => t.id}
          empty="No feedback tags yet."
          cols={[
            { h: 'Code', c: (t) => <span className="font-mono text-xs">{t.code}</span> },
            { h: 'Applies to', c: (t) => (t.salonType ? salonTypeLabel(t.salonType) : <Chip tone="info">All types</Chip>) },
            { h: 'English', c: (t) => t.label },
            { h: 'Bengali', c: (t) => <span lang="bn">{t.labelBn ?? '—'}</span> },
            { h: 'Hindi', c: (t) => <span lang="hi">{t.labelHi ?? '—'}</span> },
            {
              h: '',
              className: 'text-right',
              c: (t) => (
                <Button size="sm" tone="outline" onClick={() => setEditing(t)}>
                  Edit
                </Button>
              ),
            },
          ]}
        />
      )}
      {editing && <FeedbackTagModal tag={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function FeedbackTagModal({ tag, onClose }: { tag: FeedbackTagView | null; onClose: () => void }) {
  const [f, setF] = useState({ code: tag?.code ?? '', salonType: tag?.salonType ?? '', label: tag?.label ?? '', labelBn: tag?.labelBn ?? '', labelHi: tag?.labelHi ?? '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = useAction(
    (body: unknown) => (tag ? api(`/admin/feedback-tags/${encodeURIComponent(tag.id)}`, { method: 'PATCH', body }) : api('/admin/feedback-tags', { body })),
    { invalidate: [FT_KEY], success: tag ? 'Tag updated' : 'Tag created', onSuccess: onClose, silentError: true },
  );
  const submit = () => {
    const p = feedbackTagUpsertRequestSchema.safeParse({
      code: f.code.trim(),
      salonType: f.salonType || null,
      label: f.label.trim(),
      labelBn: f.labelBn.trim() || null,
      labelHi: f.labelHi.trim() || null,
    });
    if (!p.success) return setError(firstIssue(p.error));
    if (!p.data.code || !p.data.label) return setError('Code and English label are required.');
    setError(null);
    save.mutate(p.data);
  };
  return (
    <Modal open onClose={onClose} title={tag ? `Edit tag ${tag.code}` : 'Add feedback tag'}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" required>
            <Input value={f.code} onChange={(e) => set('code', e.target.value)} />
          </Field>
          <Field label="Applies to">
            <Select value={f.salonType} onChange={(e) => set('salonType', e.target.value)}>
              <option value="">All salon types</option>
              {SALON_TYPES.map((t) => (
                <option key={t} value={t}>
                  {salonTypeLabel(t)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Label (English)" required>
          <Input value={f.label} onChange={(e) => set('label', e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Label (Bengali)">
            <Input lang="bn" value={f.labelBn} onChange={(e) => set('labelBn', e.target.value)} />
          </Field>
          <Field label="Label (Hindi)">
            <Input lang="hi" value={f.labelHi} onChange={(e) => set('labelHi', e.target.value)} />
          </Field>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {save.error && <ErrorBox error={save.error} />}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={save.isPending} onClick={submit}>
          Save
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ QCut reels */

const PROVIDER_LABEL: Record<ReelView['provider'], string> = { YOUTUBE: 'YouTube', INSTAGRAM: 'Instagram', FACEBOOK: 'Facebook' };

function QcutReels() {
  const q = useApi<Items<ReelView>>(RL_KEY, '/admin/reels');
  const rows = useMemo(() => asList<ReelView>(q.data), [q.data]);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ReelView | null>(null);
  const toggle = useAction((v: { id: string; active: boolean }) => api(`/admin/reels/${encodeURIComponent(v.id)}`, { method: 'PATCH', body: { active: v.active } }), {
    invalidate: [RL_KEY],
    success: 'Reel updated',
  });
  const remove = useAction((id: string) => api(`/admin/reels/${encodeURIComponent(id)}`, { method: 'DELETE' }), { invalidate: [RL_KEY], success: 'Reel removed' });
  return (
    <Card
      title="QCut reels"
      icon="star"
      subtitle="Grooming videos every customer can watch on My Queue while they wait, after the salon's own reels. Public YouTube, Instagram or Facebook videos only; each plays in the provider's own player. The whole feature is switched by engagement.reels.enabled."
      actions={
        <Button size="sm" onClick={() => setAdding(true)}>
          Add reel
        </Button>
      }
    >
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Table
          rows={rows}
          rowKey={(r) => r.id}
          empty="No QCut reels yet. Customers only see the salon's own reels."
          cols={[
            {
              h: 'Video',
              c: (r) => {
                const thumb = reelThumbUrl(r);
                return (
                  <div className="flex items-center gap-3">
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt="" className="h-12 w-16 rounded-md object-cover" />
                    ) : (
                      <div className="flex h-12 w-16 items-center justify-center rounded-md bg-navy-900 text-xs font-semibold text-white">{PROVIDER_LABEL[r.provider]}</div>
                    )}
                    <div>
                      <div className="font-semibold">{r.title ?? 'Untitled video'}</div>
                      <a href={r.url} target="_blank" rel="noreferrer" className="text-xs text-teal-deep underline underline-offset-2">
                        {r.url.replace(/^https:\/\/(www\.)?/, '')}
                      </a>
                    </div>
                  </div>
                );
              },
            },
            { h: 'Provider', c: (r) => <Chip tone="info">{PROVIDER_LABEL[r.provider]}</Chip> },
            { h: 'Shown', c: (r) => <Toggle checked={r.active} disabled={toggle.isPending} onChange={(active) => toggle.mutate({ id: r.id, active })} label={r.active ? 'Shown to customers' : 'Hidden'} /> },
            {
              h: '',
              className: 'text-right',
              c: (r) => (
                <Button size="sm" tone="danger" onClick={() => setRemoving(r)}>
                  Remove
                </Button>
              ),
            },
          ]}
        />
      )}
      {adding && <ReelModal onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this reel?"
        description="Customers stop seeing it straight away. The removal is recorded in the audit log."
        confirmLabel="Remove"
        tone="danger"
        noteRequired={false}
        onConfirm={async () => {
          await remove.mutateAsync(removing!.id);
          setRemoving(null);
        }}
      />
    </Card>
  );
}

function ReelModal({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const parsed = url.trim() ? parseReelUrl(url) : null;
  const save = useAction((body: unknown) => api('/admin/reels', { body }), { invalidate: [RL_KEY], success: 'Reel added', onSuccess: onClose, silentError: true });
  return (
    <Modal open onClose={onClose} title="Add QCut reel">
      <div className="space-y-4">
        <Field
          label="Video link"
          required
          hint="A public YouTube Short or video, Instagram reel or Facebook reel/video."
          error={url.trim() && !parsed ? 'Not a supported public video link.' : null}
        >
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://youtube.com/shorts/..." />
        </Field>
        {parsed && (
          <Notice tone="ok">
            {PROVIDER_LABEL[parsed.provider]} video {parsed.videoId}
          </Notice>
        )}
        <Field label="Caption" hint="Optional, up to 80 characters. Shown on the reel card.">
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {save.error && <ErrorBox error={save.error} />}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={save.isPending} disabled={!parsed} onClick={() => save.mutate({ url: url.trim(), title: title.trim() || null })}>
          Add reel
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ notification templates (read-only) */

function NotificationTemplates() {
  const q = useApi<Items<NotificationTemplateView>>(NT_KEY, '/admin/notification-templates');
  const [channel, setChannel] = useState('');
  const [lang, setLang] = useState('');
  const all = useMemo(() => asList<NotificationTemplateView>(q.data), [q.data]);
  const rows = all.filter((t) => (!channel || t.channel === channel) && (!lang || t.language === lang));
  return (
    <Card
      title="Notification templates"
      icon="bell"
      subtitle="Read-only. Texts come from code; SMS text must match the registered DLT template exactly and carries no links (TRAI)."
      actions={
        <>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel" className="w-36">
            <option value="">All channels</option>
            <option value="PUSH">Push</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="SMS">SMS</option>
          </Select>
          <Select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language" className="w-36">
            <option value="">All languages</option>
            <option value="en">English</option>
            <option value="bn">Bengali</option>
            <option value="hi">Hindi</option>
          </Select>
        </>
      }
    >
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Table
          rows={rows}
          rowKey={(t, i) => `${t.code}-${t.channel}-${t.language}-${i}`}
          empty={all.length ? 'No templates match these filters.' : 'No notification templates returned.'}
          cols={[
            { h: 'Code', c: (t) => <span className="font-mono text-xs">{t.code}</span> },
            { h: 'Channel', c: (t) => <Chip tone="info">{t.channel}</Chip> },
            { h: 'Lang', c: (t) => t.language },
            { h: 'Text', className: 'min-w-[280px]', c: (t) => <Textarea readOnly rows={2} value={t.text} lang={t.language} className="text-xs" aria-label={`${t.code} text`} /> },
            { h: 'DLT template', c: (t) => <span className="font-mono text-xs">{t.dltTemplateId ?? '—'}</span> },
            { h: 'WhatsApp template', c: (t) => <span className="font-mono text-xs">{t.whatsappTemplateName ?? '—'}</span> },
          ]}
        />
      )}
    </Card>
  );
}
