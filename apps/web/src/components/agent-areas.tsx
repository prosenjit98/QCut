'use client';

import { SALON_TYPES, type SalonType } from '@qcut/shared';
import { Select } from '@/components/ui';
import { salonTypeLabel } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { AreasResponse } from '@/lib/types';

/** Public reference data (GET /areas → zones + areas) used by the field-agent forms. */
export function useAgentAreas() {
  return useApi<AreasResponse>(['public', 'areas'], '/areas');
}

/** Area picker: enabled areas only, grouped by zone. */
export function AreaSelect({ value, onChange, data, disabled }: { value: string; onChange: (id: string) => void; data?: AreasResponse; disabled?: boolean }) {
  const zones = data?.zones ?? [];
  const areas = (data?.areas ?? []).filter((a) => a.enabled);
  const grouped = zones
    .map((z) => ({ zone: z, areas: areas.filter((a) => a.zoneId === z.id).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.areas.length);
  const orphans = areas.filter((a) => !zones.some((z) => z.id === a.zoneId));
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled || !data}>
      <option value="">{data ? 'Choose an area' : 'Loading areas…'}</option>
      {grouped.map((g) => (
        <optgroup key={g.zone.id} label={`${g.zone.name}${g.zone.enabled ? '' : ' (zone not live yet)'}`}>
          {g.areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.pinCode}
            </option>
          ))}
        </optgroup>
      ))}
      {orphans.length > 0 && (
        <optgroup label="Other">
          {orphans.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.pinCode}
            </option>
          ))}
        </optgroup>
      )}
    </Select>
  );
}

export function SalonTypeSelect({ value, onChange }: { value: SalonType; onChange: (t: SalonType) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as SalonType)}>
      {SALON_TYPES.map((t) => (
        <option key={t} value={t}>
          {salonTypeLabel(t)}
        </option>
      ))}
    </Select>
  );
}

/** Map zod issues to a { field: message } record (first issue per field). */
export function issuesByField(issues: { path: (string | number)[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? '');
    if (k && !out[k]) out[k] = i.message === 'INVALID_PHONE' ? 'Enter a valid 10-digit Indian mobile number.' : i.message;
  }
  return out;
}
