'use client';

import { infoSalonInputSchema, parseLatLng, SALON_TYPES, type InfoSalonImportResult, type InfoSalonView, type SalonType } from '@qcut/shared';
import { useMemo, useRef, useState } from 'react';
import { Button, Card, Chip, ConfirmDialog, ErrorBox, Field, Icon, Input, Modal, Notice, Select, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadText, parseCsvObjects, toCsv } from '@/lib/csv';
import { dt, salonTypeLabel } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { firstIssue } from '@/lib/lists';

/*
 * Info-only salons (admin and field agent): salons QCut lists for information so customers can find them (name,
 * type, address, map, phone). They are not onboarded: customers see "Info only · not on QCut yet" and cannot join.
 * Add one with the form, or upload many from a CSV. Location is the shop's coordinates (typed, a Google Maps link,
 * or "Use my location" at the shop); QCut never geocodes addresses. A close match nearby never blocks a listing
 * (two salons can stand side by side): it is flagged as a possible duplicate and an admin decides (Keep both / Remove).
 */

const CSV_COLUMNS = ['name', 'type', 'address', 'lat', 'lng', 'phone'] as const;
const TYPE_WORDS: Record<string, SalonType> = {
  male: 'MALE', men: 'MALE', gents: 'MALE', barber: 'MALE', barbershop: 'MALE',
  female: 'FEMALE', women: 'FEMALE', ladies: 'FEMALE', 'beauty parlour': 'FEMALE', parlour: 'FEMALE', parlor: 'FEMALE',
  unisex: 'UNISEX',
};
const typeFrom = (v: string): SalonType | string => {
  const k = v.trim().toLowerCase();
  return (SALON_TYPES as readonly string[]).includes(v.trim().toUpperCase()) ? (v.trim().toUpperCase() as SalonType) : TYPE_WORDS[k] ?? v.trim();
};
const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

/** CSV row → API row. A "location" / "maps" column (coordinates or a Google Maps link) may replace lat + lng. */
function rowFromCsv(r: Record<string, string>) {
  const get = (k: string) => Object.entries(r).find(([h]) => h.trim().toLowerCase() === k)?.[1]?.trim() ?? '';
  const loc = parseLatLng(get('location') || get('maps') || get('maps_link') || `${get('lat')}, ${get('lng')}`);
  const phone = get('phone');
  return { name: get('name'), type: typeFrom(get('type')), address: get('address'), lat: loc?.lat ?? Number.NaN, lng: loc?.lng ?? Number.NaN, phone: phone || null };
}

export function InfoSalonsManager({ base, agent }: { base: '/admin/info-salons' | '/agent/info-salons'; agent?: boolean }) {
  const key = ['info-salons', base];
  const [q, setQ] = useState('');
  const list = useApi<{ items: InfoSalonView[] }>([...key, q], `${base}${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<InfoSalonView | null>(null);
  const remove = useAction((id: string) => api(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' }), { invalidate: [key], success: 'Removed from Explore' });
  const keepBoth = useAction((id: string) => api(`${base}/${encodeURIComponent(id)}/keep-both`, { body: {} }), { invalidate: [key], success: 'Kept both salons' });
  const rows = list.data?.items ?? [];
  const flagged = rows.filter((r) => r.possibleDuplicate).length;

  return (
    <>
      <Notice tone="info">
        These salons appear in the customer app for information only, marked <b>Info only · not on QCut yet</b>. Customers can see the address, map and phone, but cannot join a queue until the salon is onboarded
        {agent ? '.' : ' (transfer it to the owner from the salon page).'}
      </Notice>

      <Card
        className="mt-5"
        title={agent ? 'My info-only salons' : 'Info-only salons'}
        icon="store"
        subtitle={`${rows.length} listed${q ? ' matching the search' : ''}${flagged ? ` · ${flagged} possible duplicate${flagged === 1 ? '' : 's'} to review` : ''}.`}
        actions={
          <>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" aria-label="Search by name" className="w-48" />
            <Button size="sm" onClick={() => setAdding(true)}>
              <Icon name="plus" className="h-4 w-4" /> Add salon
            </Button>
          </>
        }
      >
        {list.isLoading ? (
          <Spinner />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <Table
            rows={rows}
            rowKey={(s) => s.id}
            empty="No info-only salons yet. Add one, or upload a CSV below."
            cols={[
              {
                h: 'Salon',
                c: (s) => (
                  <div>
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-xs text-muted">
                      <span className="font-mono">{s.code}</span> · {salonTypeLabel(s.type)}
                    </div>
                  </div>
                ),
              },
              { h: 'Address', className: 'min-w-[220px]', c: (s) => <span className="text-sm">{s.address}</span> },
              {
                h: 'Location',
                c: (s) => (
                  <a href={mapsLink(s.lat, s.lng)} target="_blank" rel="noreferrer" className="font-mono text-xs text-teal-deep underline underline-offset-2">
                    {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
                  </a>
                ),
              },
              { h: 'Phone', c: (s) => <span className="font-mono text-xs">{s.phone ?? '—'}</span> },
              { h: agent ? 'Added' : 'Added by', c: (s) => <span className="text-xs">{agent ? dt(s.createdAt) : `${s.createdBy ?? '—'} · ${dt(s.createdAt)}`}</span> },
              {
                h: 'Review',
                className: 'min-w-[200px]',
                c: (s) =>
                  s.possibleDuplicate ? (
                    <div className="space-y-1">
                      <Chip tone="warn">Possible duplicate</Chip>
                      <div className="text-xs text-muted">
                        of {s.possibleDuplicate.name} (<span className="font-mono">{s.possibleDuplicate.code}</span>), {s.possibleDuplicate.distanceM} m away
                      </div>
                      {agent && <div className="text-xs text-muted">Flagged for admin review.</div>}
                    </div>
                  ) : (
                    <Chip tone="info">Info only</Chip>
                  ),
              },
              {
                h: '',
                className: 'text-right',
                c: (s) => (
                  <div className="flex justify-end gap-2">
                    {!agent && s.possibleDuplicate && (
                      <Button size="sm" tone="outline" loading={keepBoth.isPending && keepBoth.variables === s.id} onClick={() => keepBoth.mutate(s.id)}>
                        Keep both
                      </Button>
                    )}
                    <Button size="sm" tone="danger" onClick={() => setRemoving(s)}>
                      Remove
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      <CsvUpload base={base} onDone={() => list.refetch()} />

      {adding && <AddSalonModal base={base} onClose={() => setAdding(false)} invalidate={key} />}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? 'this salon'}?`}
        description="It disappears from Explore straight away. The listing is archived and the removal is recorded in the audit log."
        confirmLabel="Remove"
        tone="danger"
        noteRequired={false}
        onConfirm={async () => {
          await remove.mutateAsync(removing!.id);
          setRemoving(null);
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- single salon

function AddSalonModal({ base, onClose, invalidate }: { base: string; onClose: () => void; invalidate: unknown[] }) {
  const [f, setF] = useState({ name: '', type: 'MALE' as SalonType, address: '', location: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const point = parseLatLng(f.location);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = useAction((body: unknown) => api<InfoSalonView>(base, { body }), { invalidate: [invalidate], success: 'Salon listed (info only)', onSuccess: onClose, silentError: true });

  const useMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return setError("This browser can't read your location. Paste coordinates or a Google Maps link instead.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        set('location', `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
      },
      () => {
        setLocating(false);
        setError('Could not get your location. Allow location for this site, or paste coordinates.');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
  };

  const submit = () => {
    const p = infoSalonInputSchema.safeParse({ name: f.name, type: f.type, address: f.address, lat: point?.lat ?? Number.NaN, lng: point?.lng ?? Number.NaN, phone: f.phone.trim() || null });
    if (!point) return setError('Add the location: coordinates like "22.5176, 88.3639" or a Google Maps link with the pin in it.');
    if (!p.success) return setError(firstIssue(p.error));
    setError(null);
    save.mutate(p.data);
  };

  return (
    <Modal open onClose={onClose} title="Add an info-only salon">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Salon name" required>
            <Input value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Type" required>
            <Select value={f.type} onChange={(e) => set('type', e.target.value)}>
              {SALON_TYPES.map((t) => (
                <option key={t} value={t}>
                  {salonTypeLabel(t)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Address" required>
          <Input value={f.address} maxLength={200} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <Field
          label="Location"
          required
          hint="Coordinates (22.5176, 88.3639) or a full Google Maps link with the pin. Short maps.app.goo.gl links don't contain the point."
          error={f.location.trim() && !point ? 'No coordinates found in this text.' : null}
        >
          <div className="flex gap-2">
            <Input value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="22.5176, 88.3639" />
            <Button tone="outline" size="sm" loading={locating} onClick={useMyLocation}>
              Use my location
            </Button>
          </div>
        </Field>
        {point && (
          <Notice tone="ok">
            Pin at {point.lat}, {point.lng}.{' '}
            <a href={mapsLink(point.lat, point.lng)} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
              Check it on Google Maps
            </a>
          </Notice>
        )}
        <Field label="Phone" hint="Optional. Shown to customers so they can call ahead.">
          <Input value={f.phone} inputMode="tel" onChange={(e) => set('phone', e.target.value)} placeholder="98300 12345" />
        </Field>
        {error && <Notice tone="bad">{error}</Notice>}
        {save.error && <ErrorBox error={save.error} />}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={save.isPending} onClick={submit}>
          List salon
        </Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- CSV upload

function CsvUpload({ base, onDone }: { base: string; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ReturnType<typeof rowFromCsv>[] | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<InfoSalonImportResult | null>(null);
  const upload = useAction((body: unknown) => api<InfoSalonImportResult>(`${base}/import`, { body }), { silentError: true, onSuccess: (r) => (setResult(r as InfoSalonImportResult), setRows(null), onDone()) });

  const checked = useMemo(() => (rows ?? []).map((r) => ({ r, p: infoSalonInputSchema.safeParse(r) })), [rows]);
  const valid = checked.filter((c) => c.p.success).length;

  const onFile = async (file?: File) => {
    setResult(null);
    setFileError(null);
    if (!file) return;
    const { headers, rows: raw } = parseCsvObjects(await file.text());
    const lower = headers.map((h) => h.trim().toLowerCase());
    const hasLoc = lower.includes('location') || lower.includes('maps') || lower.includes('maps_link') || (lower.includes('lat') && lower.includes('lng'));
    const missing = ['name', 'type', 'address'].filter((c) => !lower.includes(c));
    if (missing.length || !hasLoc) return setFileError(`Missing column(s): ${[...missing, ...(hasLoc ? [] : ['lat + lng (or location)'])].join(', ')}.`);
    if (raw.length > 500) return setFileError(`${raw.length} rows: upload at most 500 at a time.`);
    setRows(raw.map(rowFromCsv));
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <Card
      className="mt-5"
      title="Upload from CSV"
      icon="upload"
      subtitle="Columns: name, type (barbershop / beauty parlour / unisex), address, lat, lng, phone (optional). A location column with coordinates or a Google Maps link can replace lat + lng. Up to 500 rows."
      actions={
        <>
          <Button
            size="sm"
            tone="ghost"
            onClick={() =>
              downloadText(
                'qcut-info-salons-template.csv',
                toCsv([[...CSV_COLUMNS], ['Gariahat Gents Corner', 'barbershop', '12 Rash Behari Avenue, Gariahat, Kolkata', 22.5176, 88.3639, '9830012345'], ['Glow Ladies Parlour', 'beauty parlour', '4 Hindustan Park, Kolkata', 22.5153, 88.3612, '']]),
              )
            }
          >
            Download template
          </Button>
          <Button size="sm" tone="outline" onClick={() => fileRef.current?.click()}>
            Choose CSV
          </Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
        </>
      }
    >
      {fileError && <Notice tone="bad">{fileError}</Notice>}
      {rows && (
        <div className="space-y-3">
          <Notice tone={valid === rows.length ? 'ok' : 'warn'}>
            {rows.length} row{rows.length === 1 ? '' : 's'} read: {valid} ready, {rows.length - valid} with problems (those are skipped and listed after the upload).
          </Notice>
          <Table
            rows={checked.slice(0, 50)}
            rowKey={(_, i) => String(i)}
            cols={[
              { h: '#', c: (c) => checked.indexOf(c) + 1 },
              { h: 'Name', c: (c) => c.r.name || '—' },
              { h: 'Type', c: (c) => ((SALON_TYPES as readonly string[]).includes(String(c.r.type)) ? salonTypeLabel(c.r.type as SalonType) : <span className="text-chip-bad-fg">{String(c.r.type) || '—'}</span>) },
              { h: 'Location', c: (c) => (Number.isFinite(c.r.lat) ? <span className="font-mono text-xs">{c.r.lat}, {c.r.lng}</span> : <span className="text-chip-bad-fg">missing</span>) },
              { h: 'Check', c: (c) => (c.p.success ? <Chip tone="ok">Ready</Chip> : <span className="text-xs text-chip-bad-fg">{firstIssue(c.p.error)}</span>) },
            ]}
          />
          {checked.length > 50 && <p className="text-xs text-muted">Showing the first 50 rows.</p>}
          {upload.error && <ErrorBox error={upload.error} />}
          <div className="flex justify-end gap-2">
            <Button tone="ghost" onClick={() => setRows(null)}>
              Cancel
            </Button>
            <Button loading={upload.isPending} disabled={valid === 0} onClick={() => upload.mutate({ rows })}>
              Upload {valid} salon{valid === 1 ? '' : 's'}
            </Button>
          </div>
        </div>
      )}
      {result && (
        <div className="space-y-3">
          <Notice tone={result.skipped || result.flagged ? 'warn' : 'ok'}>
            {result.created} listed, {result.skipped} skipped{result.flagged ? `, ${result.flagged} flagged as possible duplicates for an admin to review` : ''}.
          </Notice>
          {(result.skipped > 0 || result.flagged > 0) && (
            <Table
              rows={result.results.filter((r) => !r.ok || r.warning)}
              rowKey={(r) => String(r.row)}
              cols={[
                { h: 'Row', c: (r) => r.row },
                { h: 'Name', c: (r) => r.name ?? '—' },
                { h: 'Result', c: (r) => (r.ok ? <span className="text-xs">Listed · {r.warning}</span> : <span className="text-xs text-chip-bad-fg">Skipped · {r.error}</span>) },
              ]}
            />
          )}
        </div>
      )}
      {!rows && !result && !fileError && <p className="text-sm text-muted">Choose a CSV file to preview it before anything is uploaded.</p>}
    </Card>
  );
}
