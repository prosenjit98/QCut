import { useState } from 'react';
import { Card, ErrorView, Input, ListItem, Loading, Screen, Section } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import type { AreasResponse as Areas } from '@/lib/types';
import { prefs } from '@/lib/storage';

/** DSC-01 / MAP-02: QCut's own area list (enabled zones only) when location is off. Bengali names where present. */
export default function AreaPicker() {
  const { t, lang } = useI18n();
  const q = useApi<Areas>(['areas'], '/areas', { staleTime: 60 * 60_000 });
  const [filter, setFilter] = useState('');
  const pick = async (id: string, name: string) => {
    await prefs.set('area', { id, name });
    router.back();
  };
  const f = filter.trim().toLowerCase();
  return (
    <Screen title={t('explore.pickArea')} back>
      <Input value={filter} onChangeText={setFilter} placeholder={t('explore.search')} />
      {q.isLoading && <Loading />}
      {q.error && <ErrorView error={q.error} onRetry={() => q.refetch()} />}
      {q.data?.zones
        .filter((z) => z.enabled)
        .map((z) => {
          const areas = q.data!.areas.filter((a) => a.zoneId === z.id && a.enabled && (!f || a.name.toLowerCase().includes(f) || (a.nameBn ?? '').includes(filter.trim()) || a.pinCode.startsWith(f)));
          if (!areas.length) return null;
          return (
            <Section key={z.id} title={z.name}>
              <Card>
                {areas.map((a) => {
                  const name = lang === 'bn' && a.nameBn ? a.nameBn : a.name;
                  return <ListItem key={a.id} icon="location-outline" title={name} subtitle={a.pinCode} onPress={() => pick(a.id, name)} />;
                })}
              </Card>
            </Section>
          );
        })}
    </Screen>
  );
}
