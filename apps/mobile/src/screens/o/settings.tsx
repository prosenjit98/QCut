import { useQueryClient } from '@tanstack/react-query';
import { PinGate } from '@/components/common';
import { toast } from '@/components/Toast';
import { Badge, Card, ErrorView, Loading, Row, Screen, Stepper, T, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useErrorText } from '@/lib/hooks';
import { useI18n, type TKey } from '@/lib/i18n';
import { usePinToken } from '@/lib/owner';
import type { OwnerConfigItem, OwnerConfigResponse } from '@/lib/types';

/**
 * SAL-05 / §4.9 / BR-24: the 3 owner-editable keys (auto-call, grace minutes, max per chair) within the admin bounds.
 * Locked values say "Set by QCut"; lower-only keys can't go above the admin value; a clamped value is flagged.
 * The server validates every write (`validateOwnerConfigWrite`).
 */
export default function Settings() {
  const { t } = useI18n();
  return (
    <PinGate title={t('owner.queueSettings')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const q = useApi<OwnerConfigResponse>(['ownerConfig'], '/owner/config');
  const write = async (key: string, value: unknown) => {
    try {
      qc.setQueryData(['ownerConfig'], await api<OwnerConfigResponse>(`/owner/config/${encodeURIComponent(key)}`, { method: 'PUT', body: { value }, pinToken }));
      qc.invalidateQueries({ queryKey: ['board'] });
      toast(t('common.saved'), 'ok', 'checkmark');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    }
  };
  return (
    <Screen title={t('owner.queueSettings')} back>
      {q.isLoading && <Loading />}
      {q.error && <ErrorView error={q.error} onRetry={() => q.refetch()} />}
      {q.data?.items.map((it) => <Item key={it.key} it={it} onWrite={write} />)}
    </Screen>
  );
}

/**
 * Highest value the owner may pick. For lower-only keys (BR-24 step 3) that's the effective admin value, not the
 * catalogue max, so the range reads e.g. "2–10" and + stops at 10 (the Stepper disables + at `max`).
 *  - `adminValue` on the item, when the API sends it, is used as is.
 *  - Otherwise: when the value isn't the owner's own (DEFAULT / GLOBAL_ADMIN / SALON_ADMIN) or the owner's value was
 *    clamped, the shown value *is* the admin value. An unclamped owner value only says the ceiling is at least that
 *    much, so the last ceiling seen this session is used (when still ≥ the value), else the catalogue max (the server
 *    still rejects ABOVE_ADMIN_VALUE).
 */
const seenCeiling = new Map<string, number>();
function effectiveMax(it: OwnerConfigItem): number {
  const catalogueMax = typeof it.max === 'number' ? it.max : 99;
  if (it.ownerDirection !== 'lower') return catalogueMax;
  const rawAdmin = (it as OwnerConfigItem & { adminValue?: unknown }).adminValue;
  const value = Number(it.value);
  let ceiling: number | undefined;
  if (rawAdmin != null && Number.isFinite(Number(rawAdmin))) ceiling = Number(rawAdmin);
  else if (Number.isFinite(value) && (it.source !== 'SALON_OWNER' || it.clamped)) ceiling = value;
  if (ceiling != null) {
    seenCeiling.set(it.key, ceiling);
    return Math.min(catalogueMax, ceiling);
  }
  const seen = seenCeiling.get(it.key);
  return seen != null && seen >= value ? Math.min(catalogueMax, seen) : catalogueMax;
}

function Item({ it, onWrite }: { it: OwnerConfigItem; onWrite: (k: string, v: unknown) => void }) {
  const { t } = useI18n();
  const label = t(`owner.setting.${it.key}` as TKey);
  const min = typeof it.min === 'number' ? it.min : 0;
  const max = effectiveMax(it);
  return (
    <Card>
      {typeof it.value === 'boolean' ? (
        <Toggle label={label} value={it.value} disabled={it.locked} onChange={(v) => onWrite(it.key, v)} />
      ) : (
        <>
          <T bold>{label}</T>
          <Stepper value={Number(it.value)} min={min} max={max} disabled={it.locked} onChange={(v) => !it.locked && v <= max && v >= min && onWrite(it.key, v)} />
          <T variant="small">{t('owner.range', { min, max })}</T>
        </>
      )}
      <Row wrap gap={6} style={{ marginTop: 6 }}>
        {it.locked && <Badge text={t('owner.settingLocked')} tone="muted" icon="lock-closed-outline" />}
        {it.ownerDirection === 'lower' && !it.locked && <Badge text={t('owner.settingLowerOnly')} tone="info" icon="arrow-down" />}
        {it.clamped && <Badge text={t('owner.settingClamped')} tone="warn" icon="alert-circle-outline" />}
      </Row>
    </Card>
  );
}
