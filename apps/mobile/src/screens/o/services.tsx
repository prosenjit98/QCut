import { useQueryClient } from '@tanstack/react-query';
import type { OwnerSalonView } from '@qcut/shared';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { PinGate } from '@/components/common';
import { toast } from '@/components/Toast';
import { Button, Card, Chip, Icon, Input, Loading, Row, Screen, Section, T, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { usePinToken } from '@/lib/owner';
import type { ServiceTemplate } from '@/lib/types';
import { C } from '@/lib/theme';

interface Svc {
  id?: string;
  templateCode?: string;
  name: string;
  durationMin: number;
  priceFrom: number | null;
  queueable: boolean;
}

/**
 * SAL-03 services: start from the template list for the salon type, or add custom ones. Each has a name, minutes,
 * an optional "from ₹" price and a Queueable switch (off → "Call to book" for customers).
 */
export default function Services() {
  const { t } = useI18n();
  return (
    <PinGate title={t('owner.servicesTitle')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const salon = useApi<OwnerSalonView>(['ownerSalon'], '/owner/salon');
  const type = salon.data?.type;
  const templates = useApi<ServiceTemplate[]>(['templates', type], type ? `/service-templates?type=${type}` : null, { staleTime: 60 * 60_000 });
  const [list, setList] = useState<Svc[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (salon.data && !list) setList(salon.data.services.map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, priceFrom: s.priceFrom, queueable: s.queueable })));
  }, [salon.data, list]);
  if (!list) return <Screen title={t('owner.servicesTitle')} back><Loading /></Screen>;

  const tName = (x: ServiceTemplate) => (lang === 'bn' && x.nameBn ? x.nameBn : lang === 'hi' && x.nameHi ? x.nameHi : x.name);
  const unused = (templates.data ?? []).filter((x) => !list.some((s) => s.templateCode === x.code || s.name === x.name || s.name === tName(x)));
  const set = (i: number, p: Partial<Svc>) => setList(list.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const valid = list.every((s) => s.name.trim().length > 0 && s.durationMin >= 1 && s.durationMin <= 600);
  const save = async () => {
    setBusy(true);
    try {
      const body = { services: list.map((s) => ({ id: s.id, templateCode: s.templateCode, name: s.name.trim(), durationMin: s.durationMin, priceFrom: s.priceFrom, queueable: s.queueable })) };
      qc.setQueryData(['ownerSalon'], await api<OwnerSalonView>('/owner/salon/services', { method: 'PUT', body, pinToken }));
      toast(t('common.saved'), 'ok', 'checkmark');
      router.back();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={t('owner.servicesTitle')} back>
      {unused.length > 0 && (
        <Section title={t('owner.fromTemplate')}>
          <Row wrap>
            {unused.map((x) => (
              <Chip
                key={x.id}
                icon="add"
                label={`${tName(x)} · ${t('common.min', { n: x.durationMin })}`}
                onPress={() => setList([...list, { templateCode: x.code, name: tName(x), durationMin: x.durationMin, priceFrom: null, queueable: x.queueable }])}
              />
            ))}
          </Row>
        </Section>
      )}
      <Section title={t('owner.servicesTitle')}>
        {list.map((s, i) => (
          <Card key={s.id ?? `n${i}`}>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Input label={t('owner.serviceName')} value={s.name} onChangeText={(name) => set(i, { name })} maxLength={60} />
              </View>
              <Pressable onPress={() => setList(list.filter((_, j) => j !== i))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove" style={{ paddingTop: 30 }}>
                <Icon name="trash-outline" size={22} color={C.bad} />
              </Pressable>
            </Row>
            <Row>
              <View style={{ flex: 1 }}>
                <Input label={t('owner.duration')} value={String(s.durationMin)} onChangeText={(v) => set(i, { durationMin: Math.min(600, Number(v.replace(/\D/g, '')) || 0) })} keyboardType="number-pad" maxLength={3} />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label={t('owner.priceFrom')}
                  value={s.priceFrom == null ? '' : String(s.priceFrom)}
                  onChangeText={(v) => set(i, { priceFrom: v.replace(/\D/g, '') ? Number(v.replace(/\D/g, '')) : null })}
                  keyboardType="number-pad"
                  maxLength={7}
                />
              </View>
            </Row>
            <Toggle label={t('owner.queueable')} hint={t('owner.queueableHint')} value={s.queueable} onChange={(queueable) => set(i, { queueable })} />
          </Card>
        ))}
        <Button title={t('owner.addService')} tone="outline" icon="add" onPress={() => setList([...list, { name: '', durationMin: 20, priceFrom: null, queueable: true }])} />
      </Section>
      <Button title={t('common.save')} big onPress={save} loading={busy} disabled={!valid} style={{ marginTop: 16 }} />
      {!list.length && <T variant="small">{t('owner.step.services')}</T>}
    </Screen>
  );
}
