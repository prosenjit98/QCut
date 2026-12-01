import { LANGUAGES, type EntryState, type Language, type SalonCard as SalonCardT, type SalonCardStatus } from '@qcut/shared';
import { useIsFocused } from '@react-navigation/native';
import { useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { clock, distance, hm12, inLine, waitRange } from '@/lib/format';
import { useErrorText, useOnline } from '@/lib/hooks';
import { LANGUAGE_NAMES, useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { usePinToken, verifyPin } from '@/lib/owner';
import { avatarShade, C, initials, stateLook, type Tone } from '@/lib/theme';
import { FadeIn } from './Motion';
import { Badge, Banner, Button, Card, Icon, Input, Row, Screen, Segmented, Sheet, T } from './ui';

/** Entry state chip per PRD §12 (icon + text + colour). Called names no chair: none is reserved (PRD v0.5). */
export function StateChip({ state, called }: { state: EntryState; called?: boolean }) {
  const { t } = useI18n();
  const look = stateLook(state, called && state === 'NEAR');
  const text = called && state === 'NEAR' ? t('state.CALLED') : t(`state.${state}`);
  return <Badge text={text} tone={look.tone} icon={look.icon} />;
}

const STATUS_TONE: Record<SalonCardStatus, Tone> = {
  OPEN: 'ok',
  ONLINE_JOINS_OFF: 'warn',
  ON_BREAK: 'warn',
  NOT_RESPONDING: 'bad',
  CLOSING: 'warn',
  CLOSED: 'muted',
  NOT_OPENED_TODAY: 'muted',
};
const STATUS_ICON: Record<SalonCardStatus, string> = {
  OPEN: 'checkmark-circle-outline',
  ONLINE_JOINS_OFF: 'pause-circle-outline',
  ON_BREAK: 'cafe-outline',
  NOT_RESPONDING: 'cloud-offline-outline',
  CLOSING: 'hourglass-outline',
  CLOSED: 'moon-outline',
  NOT_OPENED_TODAY: 'moon-outline',
};

export function SalonStatusChip({ status, breakUntil }: { status: SalonCardStatus; breakUntil?: number | null }) {
  const { t } = useI18n();
  return <Badge text={t(`salonStatus.${status}`, { time: clock(breakUntil) })} tone={STATUS_TONE[status]} icon={STATUS_ICON[status]} />;
}

/** Neutral type badge: no pink/blue gender coding (PRD §12). */
export function TypeBadge({ type }: { type: SalonCardT['type'] }) {
  const { t } = useI18n();
  return <Badge text={t(`salonType.${type}`)} tone="muted" icon="cut-outline" />;
}

/**
 * Salon avatar: the shop photo when there is one, otherwise the name's initials on a deterministic navy / teal shade
 * (same name → same colour, no gender coding).
 */
export function SalonAvatar({ name, uri, size = 60 }: { name: string; uri?: string | null; size?: number }) {
  const radius = Math.round(size * 0.27);
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius, backgroundColor: C.line }} accessibilityIgnoresInvertColors />;
  const shade = avatarShade(name);
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: shade.bg, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no">
      <T variant="h2" color={shade.fg} style={{ fontSize: Math.round(size * 0.36), lineHeight: Math.round(size * 0.5) }}>
        {initials(name)}
      </T>
    </View>
  );
}

const LIVE_STATUSES: ReadonlySet<SalonCardStatus> = new Set(['OPEN', 'ON_BREAK', 'ONLINE_JOINS_OFF', 'CLOSING', 'NOT_RESPONDING']);

/**
 * Explore card (DSC-01). Hierarchy: avatar · name · type and distance · status chip; then the queue strip ("N in
 * line" and the wait, the thing people decide on) and the opening hours. Rating shows from 5 ratings (L6).
 */
export function SalonCard({ s, onPress, index = 0 }: { s: SalonCardT; onPress: () => void; index?: number }) {
  const { t } = useI18n();
  const wait = waitRange(s.waitLowMin, s.waitHighMin, t);
  const live = LIVE_STATUSES.has(s.status);
  const where = s.distanceM != null ? t('explore.away', { d: distance(s.distanceM, t) }) : s.areaName;
  // Cards cascade in: a short stagger for the first screenful, none after that.
  return (
    <FadeIn delay={Math.min(index, 7) * 55} offset={18}>
    <Card onPress={onPress} accessibilityLabel={s.name} style={{ padding: 14 }}>
      <Row style={{ alignItems: 'flex-start' }} gap={12}>
        <SalonAvatar name={s.name} uri={s.thumbnailUrl} />
        <View style={{ flex: 1, gap: 3 }}>
          <T variant="h3" numberOfLines={2}>
            {s.name}
          </T>
          <Row wrap gap={5}>
            <Icon name="cut-outline" size={13} color={C.muted} />
            <T variant="small">{[t(`salonType.${s.type}`), where].filter(Boolean).join(' · ')}</T>
          </Row>
          <Row wrap gap={6} style={{ marginTop: 4 }}>
            {s.infoOnly ? <Badge text={t('salon.infoOnly')} tone="muted" icon="information-circle-outline" /> : <SalonStatusChip status={s.status} breakUntil={s.breakUntil} />}
            {s.womenKidsOnly && <Badge text={t('salon.womenKidsOnly')} tone="info" icon="people-outline" />}
            {s.rating && s.rating.count >= 5 && (
              <Row gap={3} style={{ minHeight: 24 }}>
                <Icon name="star" size={13} color={C.warn} />
                <T variant="small" bold color={C.text}>
                  {t('salon.rating', { avg: s.rating.avg.toFixed(1), count: s.rating.count })}
                </T>
              </Row>
            )}
          </Row>
        </View>
      </Row>
      {live && (
        <View style={cs.strip}>
          <Row gap={6} style={{ flexShrink: 1 }}>
            <Icon name="people" size={16} color={C.tealDeep} />
            <T variant="callout" bold color={C.text} style={{ flexShrink: 1 }}>
              {inLine(s.inLine, s.people)}
            </T>
          </Row>
          {!!wait && (
            <Row gap={5}>
              <Icon name="time" size={16} color={C.tealDeep} />
              <T variant="callout" bold color={C.tealDeep} tabular>
                {/^\d/.test(wait) ? `~${wait}` : wait}
              </T>
            </Row>
          )}
        </View>
      )}
      {!!s.openTill && (
        <Row gap={5} style={{ marginTop: live ? 8 : 10, paddingLeft: 2 }}>
          <Icon name="time-outline" size={14} color={C.muted} />
          <T variant="small">{t('queue.openTill', { time: hm12(s.openTill) })}</T>
        </Row>
      )}
    </Card>
    </FadeIn>
  );
}

/** Language switch (bn / en / hi), each name in its own script. Light segmented control. */
export function LanguageChips({ value, onChange }: { value: Language; onChange: (l: Language) => void }) {
  return <Segmented options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] }))} value={value} onChange={onChange} />;
}

const cs = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: C.mint,
    borderWidth: 1,
    borderColor: '#DDF1ED',
  },
});

/** Device offline banner (NFR-05: caches show their age; no offline writes). */
export function OfflineBanner() {
  const online = useOnline();
  const { t } = useI18n();
  if (online !== false) return null;
  return <Banner tone="bad" icon="cloud-offline-outline" text={t('common.offline')} />;
}

/**
 * Owner PIN gate (SAL-04): the Salon, Feedback and More tabs need a short-lived PIN token. The token is kept in
 * memory and shared, so one entry unlocks all three until it expires.
 * Once unlocked, the screen stays mounted when the token expires: the PIN is asked again in a sheet on top, so
 * unsaved edits (hours, services, details) are not lost.
 */
export function PinGate({ title, children }: { title: string; children: ReactNode }) {
  const token = usePinToken();
  const focused = useIsFocused();
  const [unlocked, setUnlocked] = useState(!!token);
  if (token && !unlocked) setUnlocked(true);
  if (token) return <>{children}</>;
  if (!unlocked) {
    return (
      <Screen title={title} tabs>
        <PinPrompt />
      </Screen>
    );
  }
  return (
    <>
      {children}
      <Sheet visible={focused} onClose={() => (router.canGoBack() ? router.back() : router.replace('/o/queue'))}>
        <PinPrompt />
      </Sheet>
    </>
  );
}

function PinPrompt() {
  const { t } = useI18n();
  const errText = useErrorText();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (p: string) => {
    setBusy(true);
    setErr(null);
    try {
      await verifyPin(p);
      setPin('');
    } catch (e) {
      setErr(errText(e));
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Row gap={10} style={{ marginBottom: 12 }}>
        <Icon name="lock-closed-outline" size={22} color={C.tealDeep} />
        <T variant="h3">{t('pin.enter')}</T>
      </Row>
      <Input
        value={pin}
        onChangeText={(v) => {
          const d = v.replace(/\D/g, '').slice(0, 4);
          setPin(d);
          if (d.length === 4) submit(d);
        }}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={4}
        autoFocus
        error={err ?? undefined}
        style={{ fontSize: 28, letterSpacing: 12, textAlign: 'center' }}
        accessibilityLabel={t('pin.enter')}
      />
      <Button title={t('common.continue')} onPress={() => submit(pin)} disabled={pin.length !== 4} loading={busy} />
      <Button title={t('pin.forgot')} tone="ghost" onPress={() => router.push('/o/pin-reset')} style={{ marginTop: 8 }} />
    </Card>
  );
}
