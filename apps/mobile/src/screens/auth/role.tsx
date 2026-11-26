import { SALON_TYPES, type SalonType, type UserRole } from '@qcut/shared';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Banner, Button, Chip, Icon, Row, Screen, T, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirm, useClientConfig } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { C, R, SHADOW } from '@/lib/theme';

/**
 * AUTH-03 / §2.1 / L1 / L2: the role is chosen once and is permanent. Owners also pick the salon type here
 * (Male = barbershop, Female = beauty parlour, Unisex); it pre-fills salon registration.
 */
export default function Role() {
  const { t } = useI18n();
  const { flow, setFlow } = useAuth();
  const cfg = useClientConfig();
  const bound = flow.boundRole ?? null;
  const [role, setRole] = useState<UserRole | null>(bound ?? flow.role ?? null);
  const enabledTypes = SALON_TYPES.filter((x) => cfg['salon_types.enabled'].includes(x));
  const [type, setType] = useState<SalonType | null>(flow.salonType ?? null);

  const next = async () => {
    if (!role || (role === 'OWNER' && !type)) return;
    const roleName = t(`auth.role.${role}`);
    const label = role === 'OWNER' && type ? `${roleName} · ${t(`salonType.${type}`)}` : roleName;
    if (!(await confirm(t('auth.roleConfirmTitle'), t('auth.roleConfirm', { role: label }), t('common.continue')))) return;
    setFlow({ role, salonType: role === 'OWNER' ? type ?? undefined : undefined });
    router.push('/consent');
  };

  return (
    <Screen title={t('auth.roleTitle')} back banner={bound ? <Banner tone="info" icon="information-circle" text={t('auth.roleBound', { role: t(`auth.role.${bound}`) })} /> : undefined}>
      <T style={{ marginBottom: 14 }}>{t('auth.roleHint')}</T>
      <RoleCard
        icon="person-outline"
        title={t('auth.roleCustomer')}
        hint={t('auth.roleCustomerHint')}
        active={role === 'CUSTOMER'}
        disabled={!!bound && bound !== 'CUSTOMER'}
        onPress={() => setRole('CUSTOMER')}
      />
      <RoleCard
        icon="storefront-outline"
        title={t('auth.roleOwner')}
        hint={t('auth.roleOwnerHint')}
        active={role === 'OWNER'}
        disabled={!!bound && bound !== 'OWNER'}
        onPress={() => setRole('OWNER')}
      />
      {role === 'OWNER' && (
        <View style={{ marginTop: 6, marginBottom: 12 }}>
          <T variant="label" style={{ marginBottom: 8 }}>
            {t('auth.salonType')}
          </T>
          <Row wrap>
            {enabledTypes.map((x) => (
              <Chip key={x} label={t(`salonType.${x}`)} active={type === x} onPress={() => setType(x)} icon="cut-outline" />
            ))}
          </Row>
        </View>
      )}
      <Button title={t('common.continue')} big onPress={next} disabled={!role || (role === 'OWNER' && !type)} style={{ marginTop: 12 }} />
    </Screen>
  );
}

function RoleCard({ icon, title, hint, active, disabled, onPress }: { icon: IconName; title: string; hint: string; active: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: active, disabled }}
      style={[
        { flexDirection: 'row', gap: 14, padding: 16, borderRadius: R.card, backgroundColor: C.white, marginBottom: 12, borderWidth: 2, borderColor: active ? C.teal : C.line, ...SHADOW.card },
        disabled && { opacity: 0.45 },
      ]}
    >
      <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color={C.tealDeep} />
      </View>
      <View style={{ flex: 1 }}>
        <T variant="h3">{title}</T>
        <T variant="small">{hint}</T>
      </View>
      <Icon name={active ? 'radio-button-on' : 'radio-button-off'} size={24} color={active ? C.tealDeep : C.muted} />
    </Pressable>
  );
}
