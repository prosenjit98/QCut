import { useQueryClient } from '@tanstack/react-query';
import { normalizeIndianPhone, type OwnerSalonView } from '@qcut/shared';
import { useEffect, useState } from 'react';
import { PinGate } from '@/components/common';
import { SalonForm, type SalonFields } from '@/components/SalonForm';
import { toast } from '@/components/Toast';
import { Button, Card, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { usePinToken } from '@/lib/owner';
import type { AreasResponse } from '@/lib/types';

/** SAL-01 / SAL-04: edit salon details (PATCH /owner/salon, PIN-protected). The type can't change after registration. */
export default function EditDetails() {
  const { t } = useI18n();
  return (
    <PinGate title={t('owner.details')}>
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
  const areas = useApi<AreasResponse>(['areas'], '/areas', { staleTime: 60 * 60_000 });
  const [f, setF] = useState<SalonFields | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = salon.data;
    if (!s) return;
    const areaLabel = (id: string) => {
      const a = areas.data?.areas.find((x) => x.id === id);
      return a ? (lang === 'bn' && a.nameBn ? a.nameBn : a.name) : '';
    };
    if (f) {
      // The area list can arrive after the salon: fill in the area's name without touching anything else.
      if (!f.areaName && f.areaId && areaLabel(f.areaId)) setF({ ...f, areaName: areaLabel(f.areaId) });
      return;
    }
    setF({
      name: s.name,
      type: s.type,
      address: s.address,
      areaId: s.areaId,
      areaName: areaLabel(s.areaId),
      pinCode: s.pinCode,
      chairsTotal: s.chairsTotal,
      phone: s.phone ?? '',
      showPhone: s.showPhone,
      privacyBoard: s.privacyBoard,
      womenKidsOnly: s.womenKidsOnly,
    });
  }, [salon.data, areas.data, f, lang]);

  if (!f) return <Screen title={t('owner.details')} back><Loading /></Screen>;
  const phone = f.phone ? normalizeIndianPhone(f.phone) : null;
  const save = async () => {
    setBusy(true);
    try {
      const s = await api<OwnerSalonView>('/owner/salon', {
        method: 'PATCH',
        pinToken,
        body: {
          name: f.name.trim(),
          address: f.address.trim(),
          areaId: f.areaId,
          pinCode: f.pinCode,
          chairsTotal: f.chairsTotal,
          phone: f.phone ? phone : null,
          showPhone: f.showPhone,
          privacyBoard: f.privacyBoard,
          womenKidsOnly: f.womenKidsOnly,
        },
      });
      qc.setQueryData(['ownerSalon'], s);
      toast(t('common.saved'), 'ok', 'checkmark');
      router.back();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };
  const valid = f.name.trim().length >= 2 && f.address.trim().length >= 5 && !!f.areaId && /^[1-9]\d{5}$/.test(f.pinCode) && (!f.phone || !!phone);
  return (
    <Screen title={t('owner.details')} back>
      <Card>
        <SalonForm value={f} onChange={setF} typeLocked />
      </Card>
      <Button title={t('common.save')} big onPress={save} loading={busy} disabled={!valid} />
    </Screen>
  );
}
