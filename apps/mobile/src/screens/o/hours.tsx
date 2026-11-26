import { useQueryClient } from '@tanstack/react-query';
import { validateHours, WEEK_ORDER, type HoursRange, type OwnerSalonView, type Weekday } from '@qcut/shared';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { PinGate } from '@/components/common';
import { toast } from '@/components/Toast';
import { Banner, Button, Card, Chip, Icon, Loading, Row, Screen, Sheet, T } from '@/components/ui';
import { api } from '@/lib/api';
import { hm12, weekdayShort } from '@/lib/format';
import { useApi, useClientConfig, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { usePinToken } from '@/lib/owner';
import { C } from '@/lib/theme';

/**
 * SAL-02 hours: each weekday is closed (weekly off) or has up to 2 ranges. A range may cross midnight (close earlier
 * than open = next day) but must end by the business-day cutover; `validateHours` from @qcut/shared checks this
 * before saving, the server checks again (HOURS_INVALID). Times are picked from chips: no typing.
 */
export default function Hours() {
  const { t } = useI18n();
  return (
    <PinGate title={t('owner.hoursTitle')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const cfg = useClientConfig();
  const cutover = cfg['queue.day_cutover'];
  const salon = useApi<OwnerSalonView>(['ownerSalon'], '/owner/salon');
  const [hours, setHours] = useState<HoursRange[] | null>(null);
  const [edit, setEdit] = useState<{ index: number; field: 'open' | 'close' } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (salon.data && !hours) setHours(salon.data.hours.map((h) => ({ ...h })) as HoursRange[]);
  }, [salon.data, hours]);
  if (!hours) return <Screen title={t('owner.hoursTitle')} back><Loading /></Screen>;

  const problems = validateHours(hours, cutover);
  const badDays = new Set(problems.map((p) => p.day));
  const add = (day: Weekday) => {
    const n = hours.filter((h) => h.day === day).length;
    if (n >= 2) return;
    setHours([...hours, n === 0 ? { day, open: '10:00', close: '21:00' } : { day, open: '17:00', close: '21:00' }]);
  };
  const copyMonday = () => {
    const mon = hours.filter((h) => h.day === 1);
    setHours(WEEK_ORDER.flatMap((d) => mon.map((r) => ({ ...r, day: d }))));
  };
  const save = async () => {
    setBusy(true);
    try {
      qc.setQueryData(['ownerSalon'], await api<OwnerSalonView>('/owner/salon/hours', { method: 'PUT', body: { hours }, pinToken }));
      toast(t('common.saved'), 'ok', 'checkmark');
      router.back();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };

  const editing = edit ? hours[edit.index] : null;
  return (
    <Screen title={t('owner.hoursTitle')} back>
      <T variant="small" style={{ marginBottom: 10 }}>
        {t('owner.hoursHint', { cutover: hm12(cutover) })}
      </T>
      {WEEK_ORDER.map((day) => {
        const ranges = hours.map((h, i) => ({ h, i })).filter((x) => x.h.day === day);
        return (
          <Card key={day} style={badDays.has(day) ? { borderColor: C.bad, borderWidth: 2 } : undefined}>
            <Row>
              <T variant="h3" style={{ width: 56 }}>
                {weekdayShort(day)}
              </T>
              <View style={{ flex: 1, gap: 8 }}>
                {ranges.length === 0 && <T color={C.mutedText}>{t('owner.weeklyOff')}</T>}
                {ranges.map(({ h, i }) => (
                  <Row key={i} wrap>
                    <Chip label={`${t('owner.open')} ${hm12(h.open)}`} onPress={() => setEdit({ index: i, field: 'open' })} />
                    <Chip label={`${t('owner.close')} ${hm12(h.close)}`} onPress={() => setEdit({ index: i, field: 'close' })} />
                    <Pressable onPress={() => setHours(hours.filter((_, j) => j !== i))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove">
                      <Icon name="close-circle" size={26} color={C.muted} />
                    </Pressable>
                  </Row>
                ))}
                {ranges.length < 2 && <Button title={t('owner.addRange')} tone="ghost" small icon="add" onPress={() => add(day)} style={{ alignSelf: 'flex-start' }} />}
              </View>
            </Row>
          </Card>
        );
      })}
      <Button title={t('owner.copyToAll')} tone="outline" icon="copy-outline" onPress={copyMonday} disabled={!hours.some((h) => h.day === 1)} />
      {problems.length > 0 && <Banner tone="bad" text={t('error.HOURS_INVALID')} />}
      <Button title={t('common.save')} big onPress={save} loading={busy} disabled={problems.length > 0} style={{ marginTop: 12 }} />
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit ? t(edit.field === 'open' ? 'owner.open' : 'owner.close') : ''}>
        {editing && edit && (
          <TimeGrid
            value={editing[edit.field]}
            onPick={(v) => {
              setHours(hours.map((h, j) => (j === edit.index ? { ...h, [edit.field]: v } : h)));
              setEdit(null);
            }}
          />
        )}
      </Sheet>
    </Screen>
  );
}

/** Hour + minute chips (no typing). Hours run from 05:00 to 04:00 the next morning so late closes read naturally. */
function TimeGrid({ value, onPick }: { value: string; onPick: (hm: string) => void }) {
  const [h, setH] = useState(value.slice(0, 2));
  const hoursList = Array.from({ length: 24 }, (_, i) => String((i + 5) % 24).padStart(2, '0'));
  return (
    <View>
      <Row wrap gap={6}>
        {hoursList.map((x) => (
          <Chip key={x} label={hm12(`${x}:00`)} active={x === h} onPress={() => setH(x)} />
        ))}
      </Row>
      <Row wrap gap={8} style={{ marginTop: 14 }}>
        {['00', '15', '30', '45'].map((m) => (
          <Button key={m} title={hm12(`${h}:${m}`)} tone={value === `${h}:${m}` ? 'primary' : 'outline'} onPress={() => onPick(`${h}:${m}`)} />
        ))}
      </Row>
    </View>
  );
}
