'use client';

import { areaUpsertRequestSchema, zoneUpsertRequestSchema } from '@qcut/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Button, Card, Chip, ConfirmDialog, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Spinner, Table, Toggle } from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { downloadText, parseCsvObjects, toCsv } from '@/lib/csv';
import { coords } from '@/lib/format';
import { useAction, useApi, useToast } from '@/lib/hooks';
import { asList, firstIssue } from '@/lib/lists';
import type { AreaUpsert, AreaView, CityView, Items, ZoneView } from '@/lib/types';

const ZONES_KEY = ['admin', 'zones'];
const AREAS_KEY = ['admin', 'areas'];

/**
 * ADM-07 zones & areas. Enabled zones are the lists of areas QCut serves (PRD §1.6): discovery and joins only
 * work in enabled zones. Write paths: POST /admin/zones|areas, PATCH /admin/zones|areas/:id; cities from GET /admin/cities.
 */
export default function ZonesPage() {
  const zonesQ = useApi<Items<ZoneView>>(ZONES_KEY, '/admin/zones');
  const areasQ = useApi<Items<AreaView>>(AREAS_KEY, '/admin/areas');
  const zones = useMemo(() => asList<ZoneView>(zonesQ.data), [zonesQ.data]);
  const areas = useMemo(() => asList<AreaView>(areasQ.data), [areasQ.data]);

  return (
    <>
      <PageHeader
        eyebrow="Reference data · ADM-07"
        title="Zones & areas"
        subtitle="Enabled zones decide where QCut lists salons and takes joins (PRD §1.6). Areas carry the Bengali name and PIN code owners pick from."
      />
      <div className="space-y-5">
        <ZonesCard q={zonesQ} zones={zones} />
        <AreasCard q={areasQ} zones={zones} areas={areas} zonesLoading={zonesQ.isLoading} />
        <CsvImportCard zones={zones} areas={areas} ready={!zonesQ.isLoading && !areasQ.isLoading} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ zones */

type Q = { data?: unknown; error: unknown; isLoading: boolean; refetch: () => unknown };

function ZonesCard({ q, zones }: { q: Q; zones: ZoneView[] }) {
  const [editing, setEditing] = useState<ZoneView | 'new' | null>(null);
  const citiesQ = useApi<Items<CityView>>(['admin', 'cities'], '/admin/cities');
  const cities = asList<CityView>(citiesQ.data);
  const cityName = (id: string) => cities.find((c) => c.id === id)?.name ?? id;
  return (
    <Card
      title="Zones"
      icon="map"
      subtitle="Pilot zones A, B and C. Disabling a zone hides its salons from Explore and stops joins (ZONE_NOT_ENABLED)."
      actions={
        <Button size="sm" onClick={() => setEditing('new')}>
          Add zone
        </Button>
      }
    >
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Table
          rows={zones}
          rowKey={(z) => z.id}
          empty="No zones yet. Add the first pilot zone."
          cols={[
            { h: 'Code', c: (z) => <span className="font-mono font-semibold">{z.code}</span> },
            { h: 'Name', c: (z) => z.name },
            { h: 'City', c: (z) => cityName(z.cityId) },
            { h: 'Status', c: (z) => <Chip tone={z.enabled ? 'ok' : 'muted'}>{z.enabled ? 'Enabled' : 'Disabled'}</Chip> },
            {
              h: '',
              className: 'text-right',
              c: (z) => (
                <Button size="sm" tone="outline" onClick={() => setEditing(z)}>
                  Edit
                </Button>
              ),
            },
          ]}
        />
      )}
      {editing && <ZoneModal zone={editing === 'new' ? null : editing} cities={cities} citiesError={citiesQ.error} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function ZoneModal({ zone, cities, citiesError, onClose }: { zone: ZoneView | null; cities: CityView[]; citiesError: unknown; onClose: () => void }) {
  const cityIds = cities.map((c) => c.id);
  const [code, setCode] = useState(zone?.code ?? '');
  const [name, setName] = useState(zone?.name ?? '');
  const [enabled, setEnabled] = useState(zone?.enabled ?? false);
  const [cityId, setCityId] = useState(zone?.cityId ?? cityIds[0] ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useAction(
    (body: unknown) => (zone ? api(`/admin/zones/${encodeURIComponent(zone.id)}`, { method: 'PATCH', body }) : api('/admin/zones', { body })),
    { invalidate: [ZONES_KEY, AREAS_KEY], success: zone ? 'Zone updated' : 'Zone created', onSuccess: onClose, silentError: true },
  );
  const submit = () => {
    const p = zoneUpsertRequestSchema.safeParse({ code, name, enabled, cityId });
    if (!p.success) return setError(firstIssue(p.error));
    setError(null);
    save.mutate(p.data);
  };
  return (
    <Modal open onClose={onClose} title={zone ? `Edit zone ${zone.code}` : 'Add zone'}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" required hint="Short code, e.g. A.">
            <Input value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="Name" required>
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Field label="City" required>
          {citiesError ? (
            <ErrorBox error={citiesError} />
          ) : (
            <Select value={cityId} onChange={(e) => setCityId(e.target.value)}>
              {!cityId && <option value="">Choose a city</option>}
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.nameBn ? ` (${c.nameBn})` : ''}
                  {c.enabled ? '' : ' · disabled'}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="flex items-center justify-between rounded-xl border border-line px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-navy-900">Enabled</div>
            <div className="text-xs text-muted">Salons in this zone are listed and take online joins.</div>
          </div>
          <Toggle checked={enabled} onChange={setEnabled} label="Zone enabled" />
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {save.error && <ErrorBox error={save.error} />}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={save.isPending} onClick={submit}>
          {zone ? 'Save zone' : 'Create zone'}
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ areas */

function AreasCard({ q, zones, areas, zonesLoading }: { q: Q; zones: ZoneView[]; areas: AreaView[]; zonesLoading: boolean }) {
  const [zoneId, setZoneId] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AreaView | 'new' | null>(null);
  const zoneName = (id: string) => zones.find((z) => z.id === id)?.code ?? id;
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return areas
      .filter((a) => !zoneId || a.zoneId === zoneId)
      .filter((a) => !s || a.name.toLowerCase().includes(s) || (a.nameBn ?? '').includes(search.trim()) || a.pinCode.includes(s))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [areas, zoneId, search]);
  return (
    <Card
      title="Areas"
      icon="pin"
      subtitle={`${areas.length} areas. Owners pick their area and PIN from this list (MAP-02: manual address, no geocoding in v1).`}
      actions={
        <Button size="sm" onClick={() => setEditing('new')} disabled={zonesLoading || !zones.length}>
          Add area
        </Button>
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-[220px_1fr]">
        <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)} aria-label="Filter by zone">
          <option value="">All zones</option>
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.code} · {z.name}
            </option>
          ))}
        </Select>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or PIN code" aria-label="Search areas" />
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Table
          rows={rows}
          rowKey={(a) => a.id}
          empty={areas.length ? 'No areas match these filters.' : 'No areas yet. Add one or import a CSV below.'}
          cols={[
            { h: 'Name', c: (a) => <span className="font-semibold">{a.name}</span> },
            { h: 'Bengali', c: (a) => <span lang="bn">{a.nameBn ?? '—'}</span> },
            { h: 'PIN', c: (a) => <span className="font-mono">{a.pinCode}</span> },
            { h: 'Zone', c: (a) => zoneName(a.zoneId) },
            { h: 'Centroid', c: (a) => <span className="font-mono text-xs text-muted">{coords(a.centroid?.lat, a.centroid?.lng)}</span> },
            { h: 'Status', c: (a) => <Chip tone={a.enabled ? 'ok' : 'muted'}>{a.enabled ? 'Enabled' : 'Disabled'}</Chip> },
            {
              h: '',
              className: 'text-right',
              c: (a) => (
                <Button size="sm" tone="outline" onClick={() => setEditing(a)}>
                  Edit
                </Button>
              ),
            },
          ]}
        />
      )}
      {editing && <AreaModal area={editing === 'new' ? null : editing} zones={zones} defaultZone={zoneId} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function AreaModal({ area, zones, defaultZone, onClose }: { area: AreaView | null; zones: ZoneView[]; defaultZone: string; onClose: () => void }) {
  const [name, setName] = useState(area?.name ?? '');
  const [nameBn, setNameBn] = useState(area?.nameBn ?? '');
  const [pinCode, setPinCode] = useState(area?.pinCode ?? '');
  const [zoneId, setZoneId] = useState(area?.zoneId ?? (defaultZone || zones[0]?.id || ''));
  const [lat, setLat] = useState(area?.centroid ? String(area.centroid.lat) : '');
  const [lng, setLng] = useState(area?.centroid ? String(area.centroid.lng) : '');
  const [enabled, setEnabled] = useState(area?.enabled ?? true);
  const [error, setError] = useState<string | null>(null);
  const save = useAction(
    (body: AreaUpsert) => (area ? api(`/admin/areas/${encodeURIComponent(area.id)}`, { method: 'PATCH', body }) : api('/admin/areas', { body })),
    { invalidate: [AREAS_KEY], success: area ? 'Area updated' : 'Area created', onSuccess: onClose, silentError: true },
  );
  const submit = () => {
    const p = areaUpsertRequestSchema.safeParse({
      name,
      nameBn: nameBn.trim() ? nameBn : null,
      pinCode: pinCode.trim(),
      zoneId,
      centroid: { lat: lat.trim() === '' ? NaN : Number(lat), lng: lng.trim() === '' ? NaN : Number(lng) },
      enabled,
    });
    if (!p.success) return setError(firstIssue(p.error));
    setError(null);
    save.mutate(p.data);
  };
  return (
    <Modal open onClose={onClose} title={area ? `Edit ${area.name}` : 'Add area'}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name (English)" required>
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Name (Bengali)">
            <Input lang="bn" value={nameBn} maxLength={80} onChange={(e) => setNameBn(e.target.value)} />
          </Field>
          <Field label="PIN code" required hint="6 digits.">
            <Input value={pinCode} inputMode="numeric" maxLength={6} onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="Zone" required>
            <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.code} · {z.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Centroid latitude" required>
            <Input value={lat} inputMode="decimal" onChange={(e) => setLat(e.target.value)} placeholder="22.5726" />
          </Field>
          <Field label="Centroid longitude" required>
            <Input value={lng} inputMode="decimal" onChange={(e) => setLng(e.target.value)} placeholder="88.3639" />
          </Field>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-line px-4 py-3">
          <div className="text-sm font-semibold text-navy-900">Enabled</div>
          <Toggle checked={enabled} onChange={setEnabled} label="Area enabled" />
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {save.error && <ErrorBox error={save.error} />}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={save.isPending} onClick={submit}>
          {area ? 'Save area' : 'Create area'}
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ CSV import */

const CSV_COLUMNS = ['name', 'nameBn', 'pinCode', 'zone', 'lat', 'lng', 'enabled'] as const;

type PreviewRow = {
  line: number;
  raw: Record<string, string>;
  status: 'valid' | 'error' | 'exists';
  message: string;
  body?: AreaUpsert;
  result?: { ok: boolean; message: string };
};

const parseBool = (v: string | undefined): boolean | null => {
  const s = (v ?? '').trim().toLowerCase();
  if (s === '') return true;
  if (['true', 'yes', 'y', '1'].includes(s)) return true;
  if (['false', 'no', 'n', '0'].includes(s)) return false;
  return null;
};

function buildPreview(text: string, zones: ZoneView[], areas: AreaView[]): { rows: PreviewRow[]; missing: string[] } {
  const { headers, rows } = parseCsvObjects(text);
  const lower = headers.map((h) => h.toLowerCase());
  const missing = CSV_COLUMNS.filter((c) => c !== 'nameBn' && c !== 'enabled' && !lower.includes(c.toLowerCase()));
  if (missing.length) return { rows: [], missing };
  const get = (r: Record<string, string>, col: string) => {
    const h = headers.find((x) => x.toLowerCase() === col.toLowerCase());
    return h ? r[h] : '';
  };
  const seen = new Set<string>();
  const existing = new Set(areas.map((a) => `${a.zoneId}|${a.name.trim().toLowerCase()}|${a.pinCode}`));
  const out = rows.map((r, i): PreviewRow => {
    const line = i + 2;
    const zoneRef = get(r, 'zone').trim();
    const zone = zones.find((z) => z.id === zoneRef) ?? zones.find((z) => z.code.toLowerCase() === zoneRef.toLowerCase());
    if (!zone) return { line, raw: r, status: 'error', message: zoneRef ? `Unknown zone "${zoneRef}"` : 'Zone is required' };
    const enabled = parseBool(get(r, 'enabled'));
    if (enabled === null) return { line, raw: r, status: 'error', message: 'enabled must be true/false' };
    const lat = get(r, 'lat');
    const lng = get(r, 'lng');
    const p = areaUpsertRequestSchema.safeParse({
      name: get(r, 'name'),
      nameBn: get(r, 'nameBn') || null,
      pinCode: get(r, 'pinCode'),
      zoneId: zone.id,
      centroid: { lat: lat === '' ? NaN : Number(lat), lng: lng === '' ? NaN : Number(lng) },
      enabled,
    });
    if (!p.success) return { line, raw: r, status: 'error', message: firstIssue(p.error) };
    const key = `${zone.id}|${p.data.name.trim().toLowerCase()}|${p.data.pinCode}`;
    if (existing.has(key)) return { line, raw: r, status: 'exists', message: 'Already exists (same name and PIN in this zone): will be skipped', body: p.data };
    if (seen.has(key)) return { line, raw: r, status: 'exists', message: 'Duplicate of an earlier row in this file: will be skipped', body: p.data };
    seen.add(key);
    return { line, raw: r, status: 'valid', message: 'Ready to import', body: p.data };
  });
  return { rows: out, missing: [] };
}

function CsvImportCard({ zones, areas, ready }: { zones: ZoneView[]; areas: AreaView[]; ready: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const valid = rows?.filter((r) => r.status === 'valid') ?? [];
  const counts = { valid: valid.length, error: rows?.filter((r) => r.status === 'error').length ?? 0, exists: rows?.filter((r) => r.status === 'exists').length ?? 0 };
  const running = !!progress && progress.done < progress.total;

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    setProgress(null);
    const text = await f.text();
    const p = buildPreview(text, zones, areas);
    setMissing(p.missing);
    setRows(p.rows);
  };

  const template = () =>
    downloadText(
      'qcut-areas-template.csv',
      toCsv([
        [...CSV_COLUMNS],
        ['Gariahat', 'গড়িয়াহাট', '700019', zones[0]?.code ?? 'A', '22.5188', '88.3653', 'true'],
      ]),
    );

  const runImport = async () => {
    const targets = rows?.filter((r) => r.status === 'valid') ?? [];
    setProgress({ done: 0, total: targets.length });
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      const row = targets[i];
      let result: PreviewRow['result'];
      try {
        await api('/admin/areas', { body: row.body });
        result = { ok: true, message: 'Imported' };
        ok++;
      } catch (e) {
        result = { ok: false, message: describeError(e) };
      }
      setRows((rs) => rs?.map((r) => (r.line === row.line ? { ...r, result } : r)) ?? null);
      setProgress({ done: i + 1, total: targets.length });
    }
    await qc.invalidateQueries({ queryKey: AREAS_KEY });
    toast(`${ok} of ${targets.length} areas imported`, ok === targets.length ? 'ok' : 'bad');
  };

  return (
    <Card
      title="Import areas from CSV"
      icon="upload"
      subtitle="Preview first: each row is validated before anything is written. The API has no bulk endpoint, so valid rows are created one by one."
      actions={
        <Button size="sm" tone="outline" onClick={template}>
          Download template
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Columns: <span className="font-mono text-xs text-navy-900">{CSV_COLUMNS.join(', ')}</span>. <span className="font-mono text-xs">zone</span> is the zone code (or id);{' '}
          <span className="font-mono text-xs">nameBn</span> and <span className="font-mono text-xs">enabled</span> are optional (enabled defaults to true).
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <Button tone="outline" onClick={() => fileRef.current?.click()} disabled={!ready || running}>
            Choose CSV file
          </Button>
          {fileName && <span className="text-sm text-muted">{fileName}</span>}
          {!ready && <span className="text-xs text-muted">Loading zones and areas…</span>}
        </div>
        {missing.length > 0 && <Notice tone="bad">Missing required column(s): {missing.join(', ')}. Use the template.</Notice>}
        {rows && !missing.length && (
          <>
            {rows.length === 0 ? (
              <Empty text="The file has a header but no data rows." icon="file" />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Chip tone="ok">{counts.valid} valid</Chip>
                  <Chip tone="bad">{counts.error} with errors</Chip>
                  <Chip tone="muted">{counts.exists} skipped</Chip>
                  <div className="ml-auto flex gap-2">
                    <Button
                      tone="ghost"
                      size="sm"
                      disabled={running}
                      onClick={() => {
                        setRows(null);
                        setFileName(null);
                        setProgress(null);
                        if (fileRef.current) fileRef.current.value = '';
                      }}
                    >
                      Clear
                    </Button>
                    <Button size="sm" disabled={!counts.valid || running || (!!progress && progress.done === progress.total)} onClick={() => setConfirm(true)}>
                      Import {counts.valid} area{counts.valid === 1 ? '' : 's'}
                    </Button>
                  </div>
                </div>
                {progress && (
                  <div>
                    <div className="mb-1 text-xs text-muted">
                      {progress.done} / {progress.total} processed
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
                      <div className="h-full rounded-full bg-teal-deep transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} />
                    </div>
                  </div>
                )}
                <Table
                  rows={rows}
                  rowKey={(r) => String(r.line)}
                  cols={[
                    { h: 'Line', c: (r) => <span className="font-mono text-xs">{r.line}</span> },
                    { h: 'Name', c: (r) => r.raw.name || r.raw.Name || '—' },
                    { h: 'PIN', c: (r) => <span className="font-mono">{r.raw.pinCode || r.raw.pincode || '—'}</span> },
                    { h: 'Zone', c: (r) => r.raw.zone || r.raw.Zone || '—' },
                    {
                      h: 'Status',
                      c: (r) =>
                        r.result ? (
                          <Chip tone={r.result.ok ? 'ok' : 'bad'}>{r.result.ok ? 'Imported' : 'Failed'}</Chip>
                        ) : (
                          <Chip tone={r.status === 'valid' ? 'info' : r.status === 'error' ? 'bad' : 'muted'}>{r.status === 'valid' ? 'Valid' : r.status === 'error' ? 'Error' : 'Skip'}</Chip>
                        ),
                    },
                    { h: 'Detail', c: (r) => <span className="text-xs text-muted">{r.result?.message ?? r.message}</span> },
                  ]}
                />
              </>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Import areas"
        description={`Create ${counts.valid} new area${counts.valid === 1 ? '' : 's'}. ${counts.error + counts.exists} row(s) with errors or duplicates will be skipped. Each create is recorded in the audit log.`}
        confirmLabel="Import"
        noteRequired={false}
        onConfirm={() => {
          void runImport();
        }}
      />
    </Card>
  );
}
