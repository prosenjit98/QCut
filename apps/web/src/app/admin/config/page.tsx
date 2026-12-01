'use client';

import { PRESENCE_STEP_KEYS, type ConfigDefinition } from '@qcut/shared';
import { useMemo, useState } from 'react';
import { ConfigHistoryTable, DefBadges, DiffTable, nextDayNote, SectionTitle, SourceChip, ValueInput, type DiffRow } from '@/components/config-editor';
import { Button, Card, Checkbox, Chip, ConfirmDialog, cx, ErrorBox, Notice, PageHeader, QueryState, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { defFor, EXPOSED_DEFS, formatValue, groupDefs, orderForSave, presenceOrderError, sameValue, toWireValue, TUNABLE_DEFS, validateValue } from '@/lib/config';
import { dtFull } from '@/lib/format';
import { useApi, useToast } from '@/lib/hooks';
import type { ConfigEffectiveItem, ConfigEffectiveResponse, ConfigHistoryResponse } from '@/lib/types';
import { useQueryClient } from '@tanstack/react-query';

interface Draft {
  value: unknown;
  locked: boolean;
  /** Remove the Global admin value (DELETE): fall back to the code default. */
  reset?: boolean;
}

/**
 * ADM-02 Global configuration and feature flags. Rendered generically from the shared catalogue
 * (type, bounds, scopes, owner-editable, next-day, description). Edits are staged, reviewed as a diff with a
 * required note, then written one key at a time (PUT/DELETE /admin/config/global/:key).
 */
export default function ConfigPage() {
  const [tab, setTab] = useState<'values' | 'history'>('values');
  return (
    <>
      <PageHeader
        eyebrow="ADM-02 · §4.9"
        title="Configuration & feature flags"
        subtitle="Global values and locks. A Global lock masks every salon value (they are kept, not deleted). Salon overrides live on each salon's page."
      />
      <Tabs
        tabs={[
          { id: 'values', label: 'Global values & flags' },
          { id: 'history', label: 'Change history' },
        ]}
        value={tab}
        onChange={(t) => setTab(t as 'values' | 'history')}
      />
      {tab === 'values' ? (
        <GlobalValues />
      ) : (
        <Card title="Who changed what" icon="history" subtitle="Admin and owner config changes (ConfigChange), newest first. Admin changes can be reverted.">
          <ConfigHistoryTable />
        </Card>
      )}
    </>
  );
}

function GlobalValues() {
  const q = useApi<ConfigEffectiveResponse>(['config-global'], '/admin/config/global');
  const recent = useApi<ConfigHistoryResponse>(['config-history', 'latest-global'], '/admin/config/history', { query: { scope: 'GLOBAL', page: 1, pageSize: 100 } });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [showTunables, setShowTunables] = useState(false);
  const [review, setReview] = useState(false);
  const [failures, setFailures] = useState<{ key: string; error: unknown }[]>([]);
  const qc = useQueryClient();
  const toast = useToast();

  const byKey = useMemo(() => new Map((q.data?.items ?? []).map((i) => [i.key, i])), [q.data]);
  const lastChange = useMemo(() => {
    const m = new Map<string, { byId: string; at: number }>();
    for (const c of recent.data?.items ?? []) if (!m.has(c.key)) m.set(c.key, { byId: c.byId, at: c.at });
    return m;
  }, [recent.data]);
  const cutover = byKey.get('queue.day_cutover')?.value;

  const stored = (def: ConfigDefinition) => {
    const it = byKey.get(def.key);
    return { value: it?.globalValue ?? null, locked: it?.globalLocked ?? false };
  };

  const changes: DiffRow[] = Object.entries(drafts).flatMap(([key, d]) => {
    const def = [...EXPOSED_DEFS, ...TUNABLE_DEFS].find((x) => x.key === key)!;
    const before = stored(def);
    if (d.reset) return before.value === null && !before.locked ? [] : [{ key, before, after: { value: null, locked: false, reset: true } }];
    const v = toWireValue(def, d.value);
    const baseline = before.value ?? byKey.get(key)?.value ?? def.default;
    if (sameValue(v, baseline) && d.locked === before.locked) return [];
    return [{ key, before, after: { value: v, locked: d.locked } }];
  });
  // Value each salon response step would have after saving (draft, reset → default, else current).
  const stepAfter = (key: (typeof PRESENCE_STEP_KEYS)[number]) => {
    const d = drafts[key];
    const def = [...EXPOSED_DEFS, ...TUNABLE_DEFS].find((x) => x.key === key)!;
    if (!d) return Number(byKey.get(key)?.value ?? def.default);
    return Number(d.reset ? def.default : toWireValue(def, d.value));
  };
  const orderError = PRESENCE_STEP_KEYS.some((k) => drafts[k])
    ? presenceOrderError({ 'presence.ping_after_min': stepAfter('presence.ping_after_min'), 'presence.freeze_after_min': stepAfter('presence.freeze_after_min'), 'presence.join_block_after_min': stepAfter('presence.join_block_after_min') })
    : null;
  const errors = [
    ...Object.entries(drafts).flatMap(([key, d]) => {
      if (d.reset) return [];
      const def = [...EXPOSED_DEFS, ...TUNABLE_DEFS].find((x) => x.key === key)!;
      const e = validateValue(key, 'GLOBAL', toWireValue(def, d.value));
      return e ? [{ key, e }] : [];
    }),
    // Shown on each step row the admin edited.
    ...(orderError ? PRESENCE_STEP_KEYS.filter((k) => drafts[k]).map((k) => ({ key: k as string, e: orderError })) : []),
  ];

  const setDraft = (def: ConfigDefinition, patch: Partial<Draft>) =>
    setDrafts((cur) => {
      const it = byKey.get(def.key);
      const base: Draft = cur[def.key] ?? { value: it?.globalValue ?? it?.value ?? def.default, locked: it?.globalLocked ?? false };
      return { ...cur, [def.key]: { ...base, reset: false, ...patch } };
    });
  const discard = (key: string) =>
    setDrafts((cur) => {
      const { [key]: _drop, ...rest } = cur;
      void _drop;
      return rest;
    });

  const saveAll = async (note: string) => {
    const failed: { key: string; error: unknown }[] = [];
    const current = (key: string) => Number(byKey.get(key)?.value ?? defFor(key)?.default ?? 0);
    const ordered = orderForSave(changes, (c) => (c.after.reset ? Number(defFor(c.key)?.default ?? 0) : Number(c.after.value)), current);
    for (const c of ordered) {
      try {
        if (c.after.reset) await api(`/admin/config/global/${encodeURIComponent(c.key)}`, { method: 'DELETE', body: { note } });
        else await api(`/admin/config/global/${encodeURIComponent(c.key)}`, { method: 'PUT', body: { value: c.after.value, locked: c.after.locked, note } });
        discard(c.key);
      } catch (e) {
        failed.push({ key: c.key, error: e });
      }
    }
    setFailures(failed);
    qc.invalidateQueries({ queryKey: ['config-global'] });
    qc.invalidateQueries({ queryKey: ['config-history'] });
    if (failed.length === 0) toast(`${changes.length} change${changes.length === 1 ? '' : 's'} saved.`, 'ok');
    else toast(`${changes.length - failed.length} saved, ${failed.length} failed.`, 'bad');
  };

  const flags = EXPOSED_DEFS.filter((d) => d.flag);
  const others = EXPOSED_DEFS.filter((d) => !d.flag);

  const row = (def: ConfigDefinition) => (
    <ConfigRow
      key={def.key}
      def={def}
      item={byKey.get(def.key)}
      draft={drafts[def.key]}
      last={lastChange.get(def.key)}
      error={errors.find((e) => e.key === def.key)?.e ?? null}
      cutover={cutover}
      onChange={(p) => setDraft(def, p)}
      onReset={() => setDrafts((cur) => ({ ...cur, [def.key]: { value: def.default, locked: false, reset: true } }))}
      onDiscard={() => discard(def.key)}
    />
  );

  return (
    <QueryState q={q}>
      {() => (
        <div className="pb-24">
          {failures.length > 0 && (
            <div className="mb-5 space-y-2">
              {failures.map((f) => (
                <div key={f.key}>
                  <p className="mb-1 font-mono text-xs font-bold text-chip-bad-fg">{f.key}</p>
                  <ErrorBox error={f.error} />
                </div>
              ))}
            </div>
          )}
          <SectionTitle>Feature flags</SectionTitle>
          <div className="space-y-3">{flags.map(row)}</div>
          {groupDefs(others).map((g) => (
            <div key={g.group}>
              <SectionTitle>{g.label}</SectionTitle>
              <div className="space-y-3">{g.defs.map(row)}</div>
            </div>
          ))}
          <SectionTitle
            right={
              <Button size="sm" tone="outline" onClick={() => setShowTunables((s) => !s)}>
                {showTunables ? 'Hide' : 'Show'} internal tunables ({TUNABLE_DEFS.length})
              </Button>
            }
          >
            Internal tunables (engineering)
          </SectionTitle>
          {showTunables && (
            <>
              <Notice tone="warn">These are engineering tunables (exposed = false). Change them only on engineering advice; they apply platform-wide.</Notice>
              {groupDefs(TUNABLE_DEFS).map((g) => (
                <div key={g.group}>
                  <SectionTitle>{g.label}</SectionTitle>
                  <div className="space-y-3">{g.defs.map(row)}</div>
                </div>
              ))}
            </>
          )}

          {(changes.length > 0 || errors.length > 0) && (
            <div className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 backdrop-blur md:left-[264px]">
              <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-8">
                <div className="text-sm">
                  <b>{changes.length}</b> unsaved change{changes.length === 1 ? '' : 's'}
                  {errors.length > 0 && <span className="ml-2 font-semibold text-chip-bad-fg">· {errors.length} invalid</span>}
                </div>
                <div className="flex gap-2">
                  <Button tone="ghost" onClick={() => setDrafts({})}>
                    Discard all
                  </Button>
                  <Button disabled={errors.length > 0 || changes.length === 0} onClick={() => setReview(true)}>
                    Review &amp; save
                  </Button>
                </div>
              </div>
            </div>
          )}

          <ConfirmDialog
            open={review}
            onClose={() => setReview(false)}
            wide
            title={`Review ${changes.length} change${changes.length === 1 ? '' : 's'}`}
            description="Check the difference before saving. Live keys apply at once and are pushed to clients; next-day keys apply from the next business day."
            extra={<DiffTable rows={changes} cutover={cutover} resetLabel="Remove Global value (use default)" />}
            confirmLabel="Save changes"
            noteLabel="Why are you changing this? (required, saved with each change)"
            onConfirm={saveAll}
          />
        </div>
      )}
    </QueryState>
  );
}

function ConfigRow({
  def,
  item,
  draft,
  last,
  error,
  cutover,
  onChange,
  onReset,
  onDiscard,
}: {
  def: ConfigDefinition;
  item?: ConfigEffectiveItem;
  draft?: Draft;
  last?: { byId: string; at: number };
  error: string | null;
  cutover: unknown;
  onChange: (p: Partial<Draft>) => void;
  onReset: () => void;
  onDiscard: () => void;
}) {
  const globalOk = def.scopes.includes('GLOBAL');
  const storedValue = item?.globalValue ?? null;
  const editValue = draft ? draft.value : (storedValue ?? item?.value ?? def.default);
  const editLocked = draft ? draft.locked : (item?.globalLocked ?? false);
  const dirty = !!draft && (draft.reset || !sameValue(toWireValue(def, draft.value), storedValue ?? item?.value ?? def.default) || draft.locked !== (item?.globalLocked ?? false));
  return (
    <div className={cx('rounded-[18px] border bg-white p-4 shadow-sm transition sm:p-5', dirty ? 'border-teal-brand ring-2 ring-teal-500/15' : 'border-slate-200/70')}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-xl flex-1">
          <div className="font-mono text-[13px] font-bold text-navy-900">{def.key}</div>
          <p className="mt-1 text-sm leading-snug text-muted">{def.description}</p>
          <div className="mt-2">
            <DefBadges def={def} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              Effective: <b className="text-navy-900">{formatValue(def, item?.value ?? def.default)}</b> {item && <SourceChip source={item.source} />}
            </span>
            <span>Default: {formatValue(def, def.default)}</span>
            {last && (
              <span>
                Last changed {dtFull(last.at)} by <span className="font-mono">{last.byId}</span>
              </span>
            )}
          </div>
          {item?.pending && (
            <p className="mt-2 text-xs font-semibold text-chip-warn-fg">
              Pending: {formatValue(def, item.pending.value)} from {dtFull(item.pending.effectiveFrom)}
            </p>
          )}
          {def.effective === 'next_day' && dirty && <p className="mt-2 text-xs font-semibold text-chip-warn-fg">{nextDayNote(cutover)}</p>}
        </div>
        {globalOk ? (
          <div className="flex flex-col items-start gap-2.5 sm:items-end">
            {draft?.reset ? (
              <Chip tone="warn">Will reset to default</Chip>
            ) : (
              <ValueInput def={def} value={editValue} onChange={(v) => onChange({ value: v })} />
            )}
            {error && <span className="text-xs font-semibold text-chip-bad-fg">{error}</span>}
            <Checkbox checked={editLocked} onChange={(l) => onChange({ locked: l })} disabled={draft?.reset} label={<span className="text-xs font-semibold">Lock (masks salon values)</span>} />
            <div className="flex gap-1.5">
              {dirty && (
                <Button size="sm" tone="ghost" onClick={onDiscard}>
                  Undo
                </Button>
              )}
              {(storedValue !== null || item?.globalLocked) && !draft?.reset && (
                <Button size="sm" tone="ghost" onClick={onReset}>
                  Reset to default
                </Button>
              )}
            </div>
          </div>
        ) : (
          <Chip tone="muted">Salon scope only</Chip>
        )}
      </div>
    </div>
  );
}

