import { SALON_TYPES, type SalonType } from '@qcut/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useClientConfig } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import type { AreasResponse } from '@/lib/types';
import { Chip, Input, Row, Sheet, ListItem, Stepper, T, Toggle, Button } from './ui';

export interface SalonFields {
  name: string;
  type: SalonType;
  address: string;
  areaId: string;
  areaName: string;
  pinCode: string;
  chairsTotal: number;
  phone: string;
  showPhone: boolean;
  privacyBoard: boolean;
  womenKidsOnly: boolean;
}

/** FEMALE salons default to phone hidden and privacy board on (SAL-04, BR-22). */
export function defaultsFor(type: SalonType): Pick<SalonFields, 'showPhone' | 'privacyBoard'> {
  return type === 'FEMALE' ? { showPhone: false, privacyBoard: true } : { showPhone: true, privacyBoard: false };
}

/**
 * PIN code after picking an area (registration and Salon details alike): a different area fills in its PIN code;
 * picking the same area again keeps whatever the owner typed (or fills an empty field).
 */
export function pinCodeForArea(value: Pick<SalonFields, 'areaId' | 'pinCode'>, area: { id: string; pinCode: string }): string {
  return area.id !== value.areaId ? area.pinCode || value.pinCode : value.pinCode || area.pinCode;
}

/**
 * SAL-01 / SAL-04 salon details: name, type, typed address (no Places / Geocoding in v1, MAP-02), area and PIN code
 * from QCut's list, chairs 1–20, optional phone with "Show to customers", privacy board, "Women & kids only".
 */
export function SalonForm({ value, onChange, typeLocked }: { value: SalonFields; onChange: (v: SalonFields) => void; typeLocked?: boolean }) {
  const { t, lang } = useI18n();
  const cfg = useClientConfig();
  const areas = useApi<AreasResponse>(['areas'], '/areas', { staleTime: 60 * 60_000 });
  const [pickArea, setPickArea] = useState(false);
  const [filter, setFilter] = useState('');
  const set = (p: Partial<SalonFields>) => onChange({ ...value, ...p });
  const types = SALON_TYPES.filter((x) => cfg['salon_types.enabled'].includes(x));
  const f = filter.trim().toLowerCase();
  const enabledZones = new Set((areas.data?.zones ?? []).filter((z) => z.enabled).map((z) => z.id));
  const list = (areas.data?.areas ?? []).filter((a) => a.enabled && enabledZones.has(a.zoneId) && (!f || a.name.toLowerCase().includes(f) || a.pinCode.startsWith(f)));
  return (
    <View>
      <Input label={t('owner.name')} value={value.name} onChangeText={(name) => set({ name })} maxLength={80} />
      <T variant="label" style={{ marginBottom: 6 }}>
        {t('owner.type')}
      </T>
      <Row wrap style={{ marginBottom: 14 }}>
        {types.map((x) => (
          <Chip key={x} label={t(`salonType.${x}`)} active={value.type === x} onPress={typeLocked ? undefined : () => set({ type: x, ...defaultsFor(x) })} />
        ))}
      </Row>
      <Input label={t('owner.address')} hint={t('owner.addressHint')} value={value.address} onChangeText={(address) => set({ address })} multiline maxLength={300} style={{ minHeight: 72, textAlignVertical: 'top' }} />
      <T variant="label" style={{ marginBottom: 6 }}>
        {t('owner.area')}
      </T>
      <Button title={value.areaName || t('explore.pickArea')} tone="outline" icon="location-outline" onPress={() => setPickArea(true)} style={{ marginBottom: 14 }} />
      <Input label={t('owner.pinCode')} value={value.pinCode} onChangeText={(v) => set({ pinCode: v.replace(/\D/g, '').slice(0, 6) })} keyboardType="number-pad" maxLength={6} />
      <Stepper label={t('owner.chairs')} value={value.chairsTotal} min={1} max={20} onChange={(chairsTotal) => set({ chairsTotal })} />
      <Input label={t('owner.phone')} value={value.phone} onChangeText={(v) => set({ phone: v.replace(/[^\d+]/g, '').slice(0, 13) })} keyboardType="phone-pad" maxLength={13} />
      <Toggle label={t('owner.showPhone')} value={value.showPhone} onChange={(showPhone) => set({ showPhone })} disabled={!value.phone} />
      <Toggle label={t('owner.privacyBoard')} hint={t('owner.privacyBoardHint')} value={value.privacyBoard} onChange={(privacyBoard) => set({ privacyBoard })} />
      <Toggle label={t('owner.womenKidsOnly')} value={value.womenKidsOnly} onChange={(womenKidsOnly) => set({ womenKidsOnly })} />
      <Sheet visible={pickArea} onClose={() => setPickArea(false)} title={t('owner.area')}>
        <Input value={filter} onChangeText={setFilter} placeholder={t('explore.search')} />
        {list.map((a) => {
          const name = lang === 'bn' && a.nameBn ? a.nameBn : a.name;
          return (
            <ListItem
              key={a.id}
              icon="location-outline"
              title={name}
              subtitle={a.pinCode}
              onPress={() => {
                set({ areaId: a.id, areaName: name, pinCode: pinCodeForArea(value, a) });
                setPickArea(false);
              }}
            />
          );
        })}
      </Sheet>
    </View>
  );
}
