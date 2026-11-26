'use client';

import { CONFIG_DEFAULTS, draftSalonUpdateRequestSchema, normalizeIndianPhone, pinFixAcceptable, type LocationFix, type SalonType } from '@qcut/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AreaSelect, SalonTypeSelect, issuesByField, useAgentAreas } from '@/components/agent-areas';
import { PinMap } from '@/components/map';
import { Button, ButtonLink, Card, Checkbox, Chip, Empty, ErrorBox, Field, Icon, Input, KV, Notice, PageHeader, Spinner, StatusChip, Textarea } from '@/components/ui';
import { api, ApiError, describeError } from '@/lib/api';
import { dt, salonTypeLabel } from '@/lib/format';
import { useApi, useToast } from '@/lib/hooks';
import type { ClientConfigResponse, DraftSalonView } from '@/lib/types';
import { mediaUrl } from '@/lib/env';

const DRAFTS_KEY = ['agent', 'drafts'];

/**
 * One draft salon (ADM-04), from GET /agent/drafts/:id (own drafts only: NOT_FOUND / AGENT_SCOPE otherwise).
 */
export default function DraftDetailPage() {
  const { id } = useParams<{ id: string }>();
  const q = useApi<DraftSalonView>(['agent', 'draft', id], `/agent/drafts/${encodeURIComponent(id)}`);
  const qc = useQueryClient();
  const draft = q.data;
  const missing = q.error instanceof ApiError && (q.error.code === 'NOT_FOUND' || q.error.code === 'AGENT_SCOPE');

  /** Every write returns the updated draft: cache it and refresh the list. */
  const applyDraft = (d: DraftSalonView) => {
    qc.setQueryData(['agent', 'draft', id, null], d);
    qc.invalidateQueries({ queryKey: DRAFTS_KEY });
  };

  if (q.isLoading) return <Spinner />;
  if (q.error && !missing) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (!draft)
    return (
      <Empty
        icon="clipboard"
        title="Draft not found"
        text="This draft doesn't exist or wasn't created by you. Agents only see their own drafts."
        action={<ButtonLink href="/agent">Back to my drafts</ButtonLink>}
      />
    );

  const pinned = draft.lat !== null && draft.lng !== null;
  const shopFront = draft.photos.some((p) => p.isShopFront);
  const locked = !!draft.acceptedAt;

  return (
    <>
      <PageHeader
        eyebrow={`Draft ${draft.code}`}
        title={draft.name}
        subtitle={`${salonTypeLabel(draft.type)} · created ${dt(draft.createdAt)}`}
        actions={<StatusChip status={draft.status} />}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        <Chip tone={pinned ? 'ok' : 'warn'} icon="pin">
          {pinned ? 'On-site pin captured' : 'Pin needed'}
        </Chip>
        <Chip tone={shopFront ? 'ok' : 'warn'} icon="camera">
          {shopFront ? 'Shop-front photo added' : 'Shop-front photo needed'}
        </Chip>
        <Chip tone={locked ? 'ok' : 'info'} icon={locked ? 'check' : 'clock'}>
          {locked ? `Accepted by owner ${dt(draft.acceptedAt)}` : 'Waiting for the owner to accept'}
        </Chip>
      </div>
      {locked && (
        <div className="mb-5">
          <Notice tone="ok">The owner has accepted this draft. It now belongs to their account; you can&apos;t change it any more.</Notice>
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <PinCard draft={draft} disabled={locked} onSaved={applyDraft} />
        <PhotosCard draft={draft} disabled={locked} onSaved={applyDraft} />
        <DetailsCard draft={draft} disabled={locked} onSaved={applyDraft} />
        <Card title="Owner acceptance" icon="phone">
          <KV
            items={[
              { k: "Owner's phone", v: <span className="font-mono">{draft.ownerPhoneMasked}</span> },
              { k: 'Status', v: locked ? `Accepted ${dt(draft.acceptedAt)}` : 'Not accepted yet' },
            ]}
          />
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Ask the owner to install QCut, sign in as a salon owner with this phone number and open <b>Accept a QCut draft</b>. They confirm with an OTP sent to
            their own phone. You never see or type their code.
          </p>
        </Card>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ details */

function DetailsCard({ draft, disabled, onSaved }: { draft: DraftSalonView; disabled: boolean; onSaved: (d: DraftSalonView) => void }) {
  const areas = useAgentAreas();
  const toast = useToast();
  const initial = () => ({ ownerPhone: '', name: draft.name, type: draft.type as SalonType, address: draft.address, areaId: draft.areaId, pinCode: draft.pinCode, chairsTotal: String(draft.chairsTotal) });
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setF(initial()), [draft.id]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const changes: Record<string, unknown> = {};
  if (f.ownerPhone.trim()) changes.ownerPhone = f.ownerPhone.trim();
  if (f.name !== draft.name) changes.name = f.name;
  if (f.type !== draft.type) changes.type = f.type;
  if (f.address !== draft.address) changes.address = f.address;
  if (f.areaId !== draft.areaId) changes.areaId = f.areaId;
  if (f.pinCode !== draft.pinCode) changes.pinCode = f.pinCode;
  if (Number(f.chairsTotal) !== draft.chairsTotal) changes.chairsTotal = Number(f.chairsTotal);
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    setError(null);
    const parsed = draftSalonUpdateRequestSchema.safeParse(changes);
    if (!parsed.success) {
      setErrors(issuesByField(parsed.error.issues));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const d = await api<DraftSalonView>(`/agent/drafts/${draft.id}`, { method: 'PATCH', body: parsed.data });
      onSaved(d);
      setF((x) => ({ ...x, ownerPhone: '' }));
      toast('Draft updated', 'ok');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const newPhone = f.ownerPhone.trim() ? normalizeIndianPhone(f.ownerPhone) : null;
  return (
    <Card title="Salon details" icon="edit">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Salon name" error={errors.name}>
            <Input value={f.name} maxLength={80} disabled={disabled} onChange={(e) => set('name', e.target.value)} />
          </Field>
        </div>
        <Field label="Type" error={errors.type}>
          <SalonTypeSelect value={f.type} onChange={(t) => set('type', t)} />
        </Field>
        <Field label="Chairs" error={errors.chairsTotal}>
          <Input type="number" inputMode="numeric" min={1} max={20} disabled={disabled} value={f.chairsTotal} onChange={(e) => set('chairsTotal', e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Address" error={errors.address}>
            <Textarea rows={3} maxLength={300} disabled={disabled} value={f.address} onChange={(e) => set('address', e.target.value)} />
          </Field>
        </div>
        <Field label="Area" error={errors.areaId}>
          <AreaSelect
            data={areas.data}
            value={f.areaId}
            disabled={disabled}
            onChange={(id) => {
              const a = areas.data?.areas.find((x) => x.id === id);
              setF((x) => ({ ...x, areaId: id, pinCode: a ? a.pinCode : x.pinCode }));
            }}
          />
        </Field>
        <Field label="PIN code" error={errors.pinCode}>
          <Input inputMode="numeric" maxLength={6} disabled={disabled} value={f.pinCode} onChange={(e) => set('pinCode', e.target.value.replace(/\D/g, ''))} />
        </Field>
        <div className="sm:col-span-2">
          <Field
            label="Change owner's phone (optional)"
            error={errors.ownerPhone}
            hint={newPhone ? `Will change to ${newPhone}.` : `Currently ${draft.ownerPhoneMasked}. Leave empty to keep it.`}
          >
            <Input type="tel" inputMode="tel" autoComplete="off" disabled={disabled} value={f.ownerPhone} onChange={(e) => set('ownerPhone', e.target.value)} placeholder="Only if the owner gave a different number" />
          </Field>
        </div>
      </div>
      {error ? (
        <div className="mt-4">
          <ErrorBox error={error} />
        </div>
      ) : null}
      <div className="mt-5 flex gap-2">
        <Button onClick={save} loading={busy} disabled={disabled || !dirty}>
          Save changes
        </Button>
        {dirty && (
          <Button tone="ghost" onClick={() => setF(initial())} disabled={busy}>
            Reset
          </Button>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ on-site pin */

type GeoState = { kind: 'idle' } | { kind: 'locating' } | { kind: 'fix'; fix: LocationFix } | { kind: 'error'; message: string };

function PinCard({ draft, disabled, onSaved }: { draft: DraftSalonView; disabled: boolean; onSaved: (d: DraftSalonView) => void }) {
  const toast = useToast();
  const cfgQ = useApi<ClientConfigResponse>(['public', 'config-client'], '/config/client');
  const v = cfgQ.data?.values ?? {};
  const cfg = {
    'location.pin_accuracy_m': typeof v['location.pin_accuracy_m'] === 'number' ? (v['location.pin_accuracy_m'] as number) : CONFIG_DEFAULTS['location.pin_accuracy_m'],
    'location.fix_max_age_sec': typeof v['location.fix_max_age_sec'] === 'number' ? (v['location.fix_max_age_sec'] as number) : CONFIG_DEFAULTS['location.fix_max_age_sec'],
  };
  const [geo, setGeo] = useState<GeoState>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const locate = () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeo({ kind: 'error', message: "This browser can't read your location. Use the phone's own browser (Chrome) with location turned on." });
      return;
    }
    setGeo({ kind: 'locating' });
    navigator.geolocation.getCurrentPosition(
      (p) =>
        setGeo({
          kind: 'fix',
          fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy, takenAt: Date.now(), mock: false },
        }),
      (e) =>
        setGeo({
          kind: 'error',
          message:
            e.code === e.PERMISSION_DENIED
              ? 'Location permission is off. Allow location for this site in the browser settings, then try again.'
              : e.code === e.TIMEOUT
                ? 'GPS took too long. Step outside or near the shop front and try again.'
                : "Couldn't get a location. Turn on the phone's location (high accuracy) and try again.",
        }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
  };

  const fix = geo.kind === 'fix' ? geo.fix : null;
  const acceptable = fix ? pinFixAcceptable(fix, Date.now(), cfg) : false;
  const fresh = fix ? Date.now() - fix.takenAt <= cfg['location.fix_max_age_sec'] * 1000 : false;

  const save = async () => {
    if (!fix) return;
    setBusy(true);
    setError(null);
    try {
      const d = await api<DraftSalonView>(`/agent/drafts/${draft.id}/pin`, { body: { fix } });
      onSaved(d);
      setGeo({ kind: 'idle' });
      toast('Pin saved', 'ok');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const shownLat = fix?.lat ?? draft.lat;
  const shownLng = fix?.lng ?? draft.lng;
  return (
    <Card title="On-site pin" icon="pin" subtitle={`Stand at the shop front. Accuracy must be ${cfg['location.pin_accuracy_m']} m or better.`}>
      <PinMap lat={shownLat} lng={shownLng} accuracyM={fix?.accuracyM ?? draft.pinAccuracyM} height={240} />
      {draft.lat !== null && !fix && <p className="mt-3 text-xs text-muted">Saved pin ± {Math.round(draft.pinAccuracyM ?? 0)} m. Capture again only if it&apos;s wrong.</p>}
      {fix && (
        <div className="mt-4">
          {acceptable ? (
            <Notice tone="ok">Accuracy ± {Math.round(fix.accuracyM)} m. Good enough to save.</Notice>
          ) : !fresh ? (
            <Notice tone="warn">This reading is too old. Capture again.</Notice>
          ) : (
            <Notice tone="warn">
              Accuracy ± {Math.round(fix.accuracyM)} m is not good enough (needs {cfg['location.pin_accuracy_m']} m). Move closer to the shop front, away from tall buildings, wait a few
              seconds for GPS to settle and capture again.
            </Notice>
          )}
        </div>
      )}
      {geo.kind === 'error' && (
        <div className="mt-4">
          <Notice tone="bad">{geo.message}</Notice>
        </div>
      )}
      {error ? (
        <div className="mt-4">
          {error instanceof ApiError && error.code === 'PIN_FIX_REJECTED' ? (
            <Notice tone="bad">The server rejected this pin (too inaccurate, too old or a mock location). Capture again at the shop front.</Notice>
          ) : error instanceof ApiError && error.code === 'AGENT_SCOPE' ? (
            <Notice tone="bad">You can only change drafts you created that the owner hasn&apos;t accepted yet.</Notice>
          ) : (
            <ErrorBox error={error} />
          )}
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button tone={fix ? 'outline' : 'primary'} onClick={locate} loading={geo.kind === 'locating'} disabled={disabled}>
          <Icon name="pin" className="h-4 w-4" /> {geo.kind === 'locating' ? 'Reading GPS…' : fix || draft.lat !== null ? 'Capture again' : 'Capture pin here'}
        </Button>
        {fix && (
          <Button onClick={save} loading={busy} disabled={disabled || !acceptable}>
            Save this pin
          </Button>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ photos */

function PhotosCard({ draft, disabled, onSaved }: { draft: DraftSalonView; disabled: boolean; onSaved: (d: DraftSalonView) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isShopFront, setIsShopFront] = useState(!draft.photos.some((p) => p.isShopFront));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const removePhoto = async (photoId: string) => {
    if (!window.confirm('Delete this photo?')) return;
    setRemoving(photoId);
    setError(null);
    try {
      onSaved(await api<DraftSalonView>(`/agent/drafts/${draft.id}/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' }));
      toast('Photo deleted', 'ok');
    } catch (e) {
      setError(e);
    } finally {
      setRemoving(null);
    }
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('isShopFront', isShopFront ? 'true' : 'false');
      const d = await api<DraftSalonView>(`/agent/drafts/${draft.id}/photos`, { form });
      onSaved(d);
      setFile(null);
      if (input.current) input.current.value = '';
      setIsShopFront(false);
      toast('Photo uploaded', 'ok');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Photos" icon="camera" subtitle="Verification needs a shop-front photo where the salon's name is readable (BR-20).">
      {draft.photos.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {draft.photos.map((p) => (
            <figure key={p.id} className="overflow-hidden rounded-xl border border-line bg-slate-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mediaUrl(p.url)} alt={p.isShopFront ? 'Shop front' : 'Salon photo'} className="aspect-[4/3] w-full object-cover" />
              <figcaption className="flex items-center justify-between gap-2 px-2 py-1 text-[11px] font-semibold">
                <span className="text-teal-deep">{p.isShopFront ? 'Shop front' : ''}</span>
                {!disabled && (
                  <button type="button" className="rounded-md px-1.5 py-0.5 text-chip-bad-fg hover:bg-chip-bad-bg disabled:opacity-50" disabled={removing === p.id} onClick={() => removePhoto(p.id)}>
                    {removing === p.id ? 'Deleting…' : 'Delete'}
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-muted">No photos yet.</p>
      )}
      {!disabled && (
        <div className="mt-5 space-y-3">
          <Field label="Add a photo">
            <input
              ref={input}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm text-navy-900 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-soft file:px-3 file:py-2 file:text-sm file:font-semibold file:text-teal-deep"
            />
          </Field>
          <Checkbox checked={isShopFront} onChange={setIsShopFront} label="This is the shop front (name visible)" />
          {error ? <Notice tone="bad">{describeError(error)}</Notice> : null}
          <Button onClick={upload} loading={busy} disabled={!file}>
            <Icon name="upload" className="h-4 w-4" /> Upload photo
          </Button>
        </div>
      )}
    </Card>
  );
}
