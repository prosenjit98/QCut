'use client';

import { nextBusinessDayStart, type ConfigDefinition } from '@qcut/shared';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { boundsLabel, defFor, EXPOSED_DEFS, formatValue, optionLabel, sameValue, SOURCE_LABEL, toWireValue, validateValue } from '@/lib/config';
import { dtFull } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import type { ConfigEffectiveItem, ConfigEffectiveResponse, ConfigHistoryResponse } from '@/lib/types';
import { Button, Checkbox, Chip, ConfirmDialog, cx, Field, Input, Modal, Notice, Pagination, QueryState, Select, Table, Toggle, type ChipTone } from './ui';

/* ================================================================== value input, generic over the catalogue type */

export function ValueInput({ def, value, onChange, disabled }: { def: ConfigDefinition; value: unknown; onChange: (v: unknown) => void; disabled?: boolean }) {
  switch (def.type) {
    case 'boolean':
      return (
        <span className="inline-flex items-center gap-2">
          <Toggle checked={value === true} onChange={onChange} disabled={disabled} label={def.key} />
          <span className="text-sm font-semibold text-navy-900">{value === true ? 'On' : 'Off'}</span>
        </span>
      );
    case 'int':
    case 'number':
      return (
        <span className="inline-flex items-center gap-2">
          <Input
            type="number"
            className="w-32"
            aria-label={def.key}
            disabled={disabled}
            min={def.min as number | undefined}
            max={def.max as number | undefined}
            step={def.type === 'int' ? 1 : 'any'}
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(e) => onChange(e.target.value)}
          />
          {def.unit && <span className="text-xs text-muted">{def.unit}</span>}
        </span>
      );
    case 'time':
      return (
        <span className="inline-flex items-center gap-2">
          <Input type="time" className="w-36" aria-label={def.key} disabled={disabled} min={def.min as string | undefined} max={def.max as string | undefined} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
          <span className="text-xs text-muted">IST</span>
        </span>
      );
    case 'enumList':
    case 'channelSet': {
      const cur = Array.isArray(value) ? (value as string[]) : [];
      const opts = def.options ?? [];
      return (
        <span className="flex flex-wrap gap-3">
          {opts.map((o) => (
            <Checkbox
              key={o}
              disabled={disabled}
              label={optionLabel(def.key, o)}
              checked={cur.includes(o)}
              onChange={(c) => onChange(opts.filter((x) => (x === o ? c : cur.includes(x))))}
            />
          ))}
        </span>
      );
    }
  }
}

/* ================================================================== badges */

export function DefBadges({ def }: { def: ConfigDefinition }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {def.flag && <Chip tone="info">Feature flag</Chip>}
      {def.effective === 'next_day' && <Chip tone="warn">Next business day</Chip>}
      {def.ownerEditable && <Chip tone="tealOutline">{def.ownerDirection === 'lower' ? 'Owner may lower' : 'Owner-editable'}</Chip>}
      <Chip tone="muted">{def.scopes.map((s) => (s === 'GLOBAL' ? 'G' : 'S')).join(' · ')}</Chip>
      {boundsLabel(def) && <Chip tone="muted">{boundsLabel(def)}</Chip>}
      {!def.exposed && <Chip tone="muted">Internal</Chip>}
    </span>
  );
}

const sourceTone = (s: string): ChipTone => (s.endsWith('LOCKED') ? 'warn' : s === 'SALON_OWNER' ? 'tealOutline' : s === 'DEFAULT' ? 'muted' : 'info');
export const SourceChip = ({ source }: { source: string }) => <Chip tone={sourceTone(source)} icon={source.endsWith('LOCKED') ? 'lock' : undefined}>{SOURCE_LABEL[source] ?? source}</Chip>;

/** "Takes effect next business day" note (D-18): the date it will apply from under the current cutover. */
export function nextDayNote(cutover: unknown) {
  const at = nextBusinessDayStart(Date.now(), typeof cutover === 'string' ? cutover : '04:00');
  return `Takes effect from the next business day (${dtFull(at)}). Running queue days keep the current value.`;
}

/* ================================================================== diff */

export interface DiffRow {
  key: string;
  before: { value: unknown; locked: boolean };
  after: { value: unknown; locked: boolean; reset?: boolean };
}

export function DiffTable({ rows, cutover, resetLabel = 'Remove value (fall back)' }: { rows: DiffRow[]; cutover: unknown; resetLabel?: string }) {
  return (
    <div className="space-y-2">
      {rows.map((r) => {
        const def = defFor(r.key);
        return (
          <div key={r.key} className="rounded-2xl border border-line bg-slate-50 p-3 text-sm">
            <div className="font-mono text-[12.5px] font-bold text-navy-900">{r.key}</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-chip-bad-bg px-2 py-0.5 text-chip-bad-fg line-through decoration-1">
                {formatValue(def, r.before.value)}
                {r.before.locked ? ' · locked' : ''}
              </span>
              <span aria-hidden>→</span>
              <span className="rounded-lg bg-chip-ok-bg px-2 py-0.5 font-semibold text-chip-ok-fg">
                {r.after.reset ? resetLabel : `${formatValue(def, r.after.value)}${r.after.locked ? ' · locked' : ''}`}
              </span>
            </div>
            {def?.effective === 'next_day' && <p className="mt-1.5 text-xs font-semibold text-chip-warn-fg">{nextDayNote(cutover)}</p>}
          </div>
        );
      })}
    </div>
  );
}

/* ================================================================== history (who changed what) */

export function ConfigHistoryTable({ scope, scopeId, keyFilter, pageSize = 20 }: { scope?: 'GLOBAL' | 'SALON'; scopeId?: string; keyFilter?: string; pageSize?: number }) {
  const [page, setPage] = useState(1);
  const [key, setKey] = useState(keyFilter ?? '');
  const [revertId, setRevertId] = useState<string | null>(null);
  const q = useApi<ConfigHistoryResponse>(['config-history'], '/admin/config/history', { query: { page, pageSize, key: key || undefined, scope, scopeId } });
  const revert = useAction((v: { id: string; note: string }) => api(`/admin/config/history/${v.id}/revert`, { body: { note: v.note } }), {
    invalidate: [['config-history'], ['config-global'], ['config-salon']],
    success: 'Change reverted.',
    silentError: true,
  });
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Setting">
          <Select
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setPage(1);
            }}
            className="w-72"
          >
            <option value="">All settings</option>
            {EXPOSED_DEFS.filter((d) => !scope || d.scopes.includes(scope)).map((d) => (
              <option key={d.key} value={d.key}>
                {d.key}
              </option>
            ))}
          </Select>
        </Field>
        <p className="pb-2 text-xs text-muted">
          Every change is also in the <Link href="/admin/audit" className="font-semibold text-teal-deep underline underline-offset-2">audit log</Link>.
        </p>
      </div>
      <QueryState q={q}>
        {(d) => (
          <>
            <Table
              rows={d.items}
              rowKey={(r) => r.id}
              empty="No changes recorded yet."
              cols={[
                { h: 'When', c: (r) => <span className="whitespace-nowrap">{dtFull(r.at)}</span> },
                { h: 'Setting', c: (r) => <span className="font-mono text-[12.5px]">{r.key}</span> },
                {
                  h: 'Scope',
                  c: (r) =>
                    r.scope === 'SALON' && r.scopeId ? (
                      <Link href={`/admin/salons/${r.scopeId}`} className="font-semibold text-teal-deep underline underline-offset-2">
                        Salon
                      </Link>
                    ) : (
                      'Global'
                    ),
                },
                { h: 'By', c: (r) => <span className="text-xs">{r.source === 'OWNER' ? 'Owner' : 'Admin'} <span className="font-mono text-muted">{r.byId}</span></span> },
                {
                  h: 'Change',
                  c: (r) => {
                    const def = defFor(r.key);
                    return (
                      <span className="text-xs">
                        {formatValue(def, r.oldValue)} → <b>{r.newValue === null ? 'removed' : formatValue(def, r.newValue)}</b>
                        {r.oldLocked !== r.newLocked && r.newLocked !== null && <span className="ml-1 text-chip-warn-fg">({r.newLocked ? 'locked' : 'unlocked'})</span>}
                      </span>
                    );
                  },
                },
                { h: 'Note', c: (r) => <span className="text-xs text-muted">{r.note ?? '—'}</span> },
                {
                  h: '',
                  c: (r) =>
                    r.source === 'ADMIN' ? (
                      <Button size="sm" tone="outline" onClick={() => setRevertId(r.id)}>
                        Revert
                      </Button>
                    ) : null,
                },
              ]}
            />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </QueryState>
      <ConfirmDialog
        open={!!revertId}
        onClose={() => setRevertId(null)}
        title="Revert this change?"
        description="The setting goes back to the value it had before this change. The revert is itself recorded."
        confirmLabel="Revert"
        onConfirm={(note) => revert.mutateAsync({ id: revertId!, note })}
      />
    </div>
  );
}

/* ================================================================== per-salon overrides (ADM-02, BR-24) */

/**
 * Salon-scope config: admin values and owner values shown separately, with admin locks.
 * Effective value + source come from `GET /admin/config/salons/:salonId`.
 */
export function SalonConfigOverrides({ salonId }: { salonId: string }) {
  const q = useApi<ConfigEffectiveResponse>(['config-salon', salonId], `/admin/config/salons/${salonId}`);
  const [editing, setEditing] = useState<ConfigEffectiveItem | null>(null);
  const [clearing, setClearing] = useState<ConfigEffectiveItem | null>(null);
  const del = useAction((v: { key: string; note: string }) => api(`/admin/config/salons/${salonId}/${encodeURIComponent(v.key)}`, { method: 'DELETE', body: { note: v.note } }), {
    invalidate: [['config-salon', salonId], ['config-history']],
    success: 'Salon admin value removed.',
    silentError: true,
  });
  const salonDefs = EXPOSED_DEFS.filter((d) => d.scopes.includes('SALON'));
  const cutover = q.data?.items.find((i) => i.key === 'queue.day_cutover')?.value;

  return (
    <QueryState q={q}>
      {(d) => {
        const byKey = new Map(d.items.map((i) => [i.key, i]));
        return (
          <>
            <Table
              rows={salonDefs}
              rowKey={(r) => r.key}
              cols={[
                {
                  h: 'Setting',
                  c: (def) => (
                    <div className="max-w-xs">
                      <div className="font-mono text-[12.5px] font-bold">{def.key}</div>
                      <div className="mt-1 text-xs leading-snug text-muted">{def.description}</div>
                      <div className="mt-1.5">
                        <DefBadges def={def} />
                      </div>
                    </div>
                  ),
                },
                {
                  h: 'Effective',
                  c: (def) => {
                    const it = byKey.get(def.key);
                    return it ? (
                      <div className="space-y-1">
                        <div className="font-semibold">{formatValue(def, it.value)}</div>
                        <SourceChip source={it.source} />
                        {it.pending && <div className="text-xs text-chip-warn-fg">From {dtFull(it.pending.effectiveFrom)}: {formatValue(def, it.pending.value)}</div>}
                      </div>
                    ) : (
                      <span className="text-xs text-muted">Default: {formatValue(def, def.default)}</span>
                    );
                  },
                },
                {
                  h: 'Global',
                  c: (def) => {
                    const it = byKey.get(def.key);
                    return (
                      <span className="text-sm">
                        {it?.globalValue !== null && it?.globalValue !== undefined ? formatValue(def, it.globalValue) : <span className="text-muted">Default</span>}
                        {it?.globalLocked && <Chip tone="warn" icon="lock">Locked</Chip>}
                      </span>
                    );
                  },
                },
                {
                  h: 'Salon admin value',
                  c: (def) => {
                    const it = byKey.get(def.key);
                    return it?.salonAdminValue !== null && it?.salonAdminValue !== undefined ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <b>{formatValue(def, it.salonAdminValue)}</b>
                        {it.salonAdminLocked && <Chip tone="warn" icon="lock">Locked</Chip>}
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    );
                  },
                },
                {
                  h: 'Owner value',
                  c: (def) => {
                    if (!def.ownerEditable) return <span className="text-xs text-muted">Not owner-editable</span>;
                    const it = byKey.get(def.key);
                    if (it?.ownerValue === null || it?.ownerValue === undefined) return <span className="text-muted">—</span>;
                    return (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className={cx(it.ownerMasked && 'line-through')}>{formatValue(def, it.ownerValue)}</span>
                        {it.ownerMasked && <Chip tone="muted">Hidden by lock</Chip>}
                        {it.ownerClamped && <Chip tone="warn">Clamped</Chip>}
                      </span>
                    );
                  },
                },
                {
                  h: '',
                  c: (def) => {
                    const it = byKey.get(def.key);
                    const locked = !!it?.globalLocked;
                    return (
                      <div className="flex flex-col items-end gap-1.5">
                        <Button size="sm" tone="outline" disabled={locked} title={locked ? 'Locked at Global scope' : undefined} onClick={() => setEditing(it ?? emptyItem(def))}>
                          Override
                        </Button>
                        {it?.salonAdminValue !== null && it?.salonAdminValue !== undefined && (
                          <Button size="sm" tone="ghost" onClick={() => setClearing(it)}>
                            Clear
                          </Button>
                        )}
                      </div>
                    );
                  },
                },
              ]}
            />
            {editing && <SalonOverrideModal salonId={salonId} item={editing} cutover={cutover} onClose={() => setEditing(null)} />}
            <ConfirmDialog
              open={!!clearing}
              onClose={() => setClearing(null)}
              title={`Clear the salon admin value for ${clearing?.key ?? ''}?`}
              description="The salon falls back to the owner value (where allowed), then the Global value, then the default."
              confirmLabel="Clear value"
              onConfirm={(note) => del.mutateAsync({ key: clearing!.key, note })}
            />
          </>
        );
      }}
    </QueryState>
  );
}

const emptyItem = (def: ConfigDefinition): ConfigEffectiveItem => ({
  key: def.key,
  value: def.default,
  source: 'DEFAULT',
  locked: false,
  globalValue: null,
  globalLocked: false,
  salonAdminValue: null,
  salonAdminLocked: false,
  ownerValue: null,
  ownerMasked: false,
  ownerClamped: false,
  pending: null,
});

function SalonOverrideModal({ salonId, item, cutover, onClose }: { salonId: string; item: ConfigEffectiveItem; cutover: unknown; onClose: () => void }) {
  const def = defFor(item.key)!;
  const start = item.salonAdminValue ?? item.value;
  const [value, setValue] = useState<unknown>(start);
  const [locked, setLocked] = useState<boolean>(item.salonAdminLocked);
  const [review, setReview] = useState(false);
  const wire = toWireValue(def, value);
  const err = validateValue(def.key, 'SALON', wire);
  const changed = !sameValue(wire, item.salonAdminValue) || locked !== item.salonAdminLocked;
  const save = useAction((note: string) => api(`/admin/config/salons/${salonId}/${encodeURIComponent(def.key)}`, { method: 'PUT', body: { value: wire, locked, note } }), {
    invalidate: [['config-salon', salonId], ['config-history']],
    success: 'Salon override saved.',
    silentError: true,
  });
  if (review)
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title="Review salon override"
        confirmLabel="Save override"
        description={<DiffTable rows={[{ key: def.key, before: { value: item.salonAdminValue, locked: item.salonAdminLocked }, after: { value: wire, locked } }]} cutover={cutover} />}
        onConfirm={(note) => save.mutateAsync(note)}
      />
    );
  return (
    <Modal open onClose={onClose} title={`Override ${def.key}`}>
      <p className="text-sm text-muted">{def.description}</p>
      <div className="mt-4 space-y-4">
        <Field label="Salon admin value" error={err} hint={boundsLabel(def) ? `Allowed: ${boundsLabel(def)}` : undefined}>
          <ValueInput def={def} value={value} onChange={setValue} />
        </Field>
        <Checkbox checked={locked} onChange={setLocked} label="Lock at salon scope" />
        {def.ownerEditable && (
          <Notice tone={locked ? 'warn' : 'info'}>
            {locked
              ? 'Locked: the owner value is hidden (kept, not deleted) and the owner sees "Set by QCut".'
              : def.ownerDirection === 'lower'
                ? 'Unlocked: the owner may still lower this value, never above the admin value.'
                : 'Unlocked: an owner value, if set, still wins over this admin value (BR-24).'}
          </Notice>
        )}
        {def.effective === 'next_day' && <Notice tone="warn">{nextDayNote(cutover)}</Notice>}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!!err || !changed} onClick={() => setReview(true)}>
          Review change
        </Button>
      </div>
    </Modal>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between gap-3 first:mt-0">
      <h2 className="text-[13px] font-bold uppercase tracking-[0.14em] text-muted">{children}</h2>
      {right}
    </div>
  );
}

