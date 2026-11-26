import { FALLBACK_CHANNELS, type Language, type MeUser } from '@qcut/shared';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Wordmark } from '@/components/Brand';
import { SUPPORT } from '../../env';
import { LanguageChips } from '@/components/common';
import { toast } from '@/components/Toast';
import { Button, Card, Chip, Icon, Input, ListItem, Row, Screen, Section, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirm, useClientConfig, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { ownerPin } from '@/lib/owner';
import { avatarShade, C, initials, S } from '@/lib/theme';

/** Language (bn / en / hi) saved on the device and on the account (server texts use the stored language). */
export function LanguageSection() {
  const { t, lang, setLang } = useI18n();
  const { setUser } = useAuth();
  const change = async (l: Language) => {
    setLang(l);
    try {
      setUser(await api<MeUser>('/me', { method: 'PATCH', body: { language: l } }));
    } catch {
      /* the device language still changed; the server copy updates next time */
    }
  };
  return (
    <Section title={t('account.language')}>
      <Card>
        <LanguageChips value={lang} onChange={change} />
      </Card>
    </Section>
  );
}

/** AUTH-04: support contacts are always shown (to be supplied by the owner before launch, OS-3). */
export function SupportSection() {
  const { t } = useI18n();
  return (
    <Section title={t('account.support')}>
      <Card>
        {SUPPORT.email || SUPPORT.whatsapp ? (
          <>
            {!!SUPPORT.email && <ListItem icon="mail-outline" title={t('account.supportEmail', { email: SUPPORT.email })} onPress={() => Linking.openURL(`mailto:${SUPPORT.email}`)} />}
            {!!SUPPORT.whatsapp && <ListItem icon="logo-whatsapp" title={t('account.supportWhatsApp', { number: SUPPORT.whatsapp })} onPress={() => Linking.openURL(`https://wa.me/${SUPPORT.whatsapp!.replace(/\D/g, '')}`)} />}
          </>
        ) : (
          <T variant="small">{t('common.comingSoon')}</T>
        )}
        <ListItem icon="shield-checkmark-outline" title={t('account.privacy')} onPress={() => router.push('/privacy')} />
        <ListItem icon="notifications-outline" title={t('account.notifications')} onPress={() => Linking.openSettings()} />
      </Card>
    </Section>
  );
}

/** Sign out + AUTH-04 account deletion (owners need the PIN token; open queues block it server-side, D-07). */
export function DangerSection() {
  const { t } = useI18n();
  const { logout, forget, user } = useAuth();
  const errText = useErrorText();
  const [busy, setBusy] = useState(false);
  const del = async () => {
    if (!(await confirm(t('account.delete'), t('account.deleteConfirm'), t('account.delete'), true))) return;
    setBusy(true);
    try {
      const pinToken = user?.role === 'OWNER' ? ownerPin.token() : null;
      await api('/me', { method: 'DELETE', body: { confirm: true }, pinToken });
      toast(t('account.deleted'), 'ok');
      ownerPin.clear();
      await forget();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title=" ">
      <Button title={t('common.signOut')} tone="outline" icon="log-out-outline" onPress={async () => (await confirm(t('common.signOut'), t('account.signOutConfirm'))) && (ownerPin.clear(), logout())} />
      <Button title={t('account.delete')} tone="danger" icon="trash-outline" onPress={del} loading={busy} style={{ marginTop: 10 }} />
      <View style={{ alignItems: 'center', marginTop: S.xxl, gap: 6, opacity: 0.9 }}>
        <Wordmark width={84} />
        <T variant="small" center>
          {t('account.version', { v: '0.1.0' })}
        </T>
      </View>
    </Section>
  );
}

/** Customer Account tab (AUTH-03, AUTH-04): name, language, turn-alert fallback, support, privacy, deletion. */
export default function CustomerAccount() {
  const { t } = useI18n();
  const { user, setUser } = useAuth();
  const cfg = useClientConfig();
  const errText = useErrorText();
  const [name, setName] = useState(user?.displayName ?? '');
  const allowed = FALLBACK_CHANNELS.filter((c) => c === 'NONE' || cfg['notify.turn_fallback'].includes(c));
  const patch = async (body: Record<string, unknown>) => {
    try {
      setUser(await api<MeUser>('/me', { method: 'PATCH', body }));
      toast(t('common.saved'), 'ok', 'checkmark');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    }
  };
  return (
    <Screen title={t('account.title')} tabs>
      <Card>
        <ProfileHeader name={user?.displayName ?? null} phone={user?.phone ?? null} />
        <Input label={t('account.name')} value={name} onChangeText={setName} maxLength={40} />
        <Button title={t('common.save')} small tone="outline" disabled={!name.trim() || name.trim() === user?.displayName} onPress={() => patch({ displayName: name.trim() })} />
      </Card>
      <LanguageSection />
      {allowed.length > 1 && (
        <Section title={t('account.fallback')}>
          <Card>
            <T variant="small" style={{ marginBottom: 8 }}>
              {t('auth.fallbackHint')}
            </T>
            <Row wrap>
              {allowed.map((c) => (
                <Chip key={c} label={t(`auth.fallback.${c}`)} active={user?.fallbackChannel === c} onPress={() => patch({ fallbackChannel: c })} />
              ))}
            </Row>
          </Card>
        </Section>
      )}
      <SupportSection />
      <DangerSection />
    </Screen>
  );
}

/** Initials avatar (deterministic navy / teal shade), the name and the account's own number. */
export function ProfileHeader({ name, phone }: { name: string | null; phone: string | null }) {
  const shade = avatarShade(name || phone || 'QCut');
  return (
    <Row gap={14} style={{ marginBottom: S.lg }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: shade.bg, alignItems: 'center', justifyContent: 'center' }}>
        {name ? (
          <T variant="h2" color={shade.fg}>
            {initials(name)}
          </T>
        ) : (
          <Icon name="person" size={26} color={shade.fg} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        {!!name && <T variant="h3">{name}</T>}
        {!!phone && (
          <Row gap={5}>
            <Icon name="call-outline" size={13} color={C.mutedText} />
            <T variant="small" tabular>
              {phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2')}
            </T>
          </Row>
        )}
      </View>
    </Row>
  );
}
