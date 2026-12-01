import { SALON_TYPES, type SalonType } from '@qcut/shared';
import { View } from 'react-native';
import { useClientConfig } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Chip, Input, Row, Stepper, T, Toggle } from './ui';

export interface SalonFields {
  name: string;
  type: SalonType;
  address: string;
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
 * SAL-01 / SAL-04 salon details: name, type, typed address (no Places / Geocoding in v1, MAP-02), chairs 1–20,
 * optional phone with "Show to customers", privacy board, "Women & kids only". QCut is open anywhere in India: there
 * is no area or PIN code to pick — the on-site pin is the salon's location.
 */
export function SalonForm({ value, onChange, typeLocked }: { value: SalonFields; onChange: (v: SalonFields) => void; typeLocked?: boolean }) {
  const { t } = useI18n();
  const cfg = useClientConfig();
  const set = (p: Partial<SalonFields>) => onChange({ ...value, ...p });
  const types = SALON_TYPES.filter((x) => cfg['salon_types.enabled'].includes(x));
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
      <Stepper label={t('owner.chairs')} value={value.chairsTotal} min={1} max={20} onChange={(chairsTotal) => set({ chairsTotal })} />
      <Input label={t('owner.phone')} value={value.phone} onChangeText={(v) => set({ phone: v.replace(/[^\d+]/g, '').slice(0, 13) })} keyboardType="phone-pad" maxLength={13} />
      <Toggle label={t('owner.showPhone')} value={value.showPhone} onChange={(showPhone) => set({ showPhone })} disabled={!value.phone} />
      <Toggle label={t('owner.privacyBoard')} hint={t('owner.privacyBoardHint')} value={value.privacyBoard} onChange={(privacyBoard) => set({ privacyBoard })} />
      <Toggle label={t('owner.womenKidsOnly')} value={value.womenKidsOnly} onChange={(womenKidsOnly) => set({ womenKidsOnly })} />
    </View>
  );
}
