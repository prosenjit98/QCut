import { useQueryClient } from '@tanstack/react-query';
import { normalizeIndianPhone, type OwnerSalonView } from '@qcut/shared';
import { useEffect, useRef, useState } from 'react';
import { defaultsFor, SalonForm, type SalonFields } from '@/components/SalonForm';
import { Banner, Button, Card, Input, Screen, Section, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { verifyPin } from '@/lib/owner';
import { prefs } from '@/lib/storage';
import type { DraftList } from '@/lib/types';
import { C } from '@/lib/theme';

/**
 * SAL-01 Register salon (owner with no salon yet). Sets the 4-digit owner PIN at registration (SAL-04). If a QCut
 * agent already created a draft for this phone (ADM-04), the owner can accept it instead.
 */
export default function RegisterSalon() {
  const { t } = useI18n();
  const { flow, refreshMe, user } = useAuth();
  const qc = useQueryClient();
  const errText = useErrorText();
  const drafts = useApi<DraftList>(['drafts'], '/owner/drafts');
  const type = flow.salonType ?? 'MALE';
  const [f, setF] = useState<SalonFields>({ name: '', type, address: '', chairsTotal: 2, phone: '', womenKidsOnly: false, ...defaultsFor(type) });
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Left half-way? What was typed is kept on the phone (per account, never the PIN) and restored next time.
  const draftKey = `registerDraft.${user?.id ?? 'anon'}`;
  const restored = useRef(false);
  useEffect(() => {
    prefs.get<Partial<SalonFields> | null>(draftKey, null).then((d) => {
      if (d) setF((cur) => ({ ...cur, ...d }));
      restored.current = true;
    });
  }, [draftKey]);
  useEffect(() => {
    if (!restored.current) return;
    const id = setTimeout(() => prefs.set(draftKey, f), 400);
    return () => clearTimeout(id);
  }, [f, draftKey]);

  const phone = f.phone ? normalizeIndianPhone(f.phone) : null;
  const valid = f.name.trim().length >= 2 && f.address.trim().length >= 5 && /^\d{4}$/.test(pin) && pin === pin2 && (!f.phone || !!phone);

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const s = await api<OwnerSalonView>('/owner/salon', {
        body: {
          name: f.name.trim(),
          type: f.type,
          address: f.address.trim(),
          chairsTotal: f.chairsTotal,
          ownerPin: pin,
          phone: phone ?? undefined,
          showPhone: phone ? f.showPhone : false,
          privacyBoard: f.privacyBoard,
          womenKidsOnly: f.womenKidsOnly,
        },
      });
      qc.setQueryData(['ownerSalon'], s);
      await prefs.set(draftKey, null);
      // The owner just chose the PIN: unlock the setup tabs without asking again.
      await verifyPin(pin).catch(() => undefined);
      await refreshMe();
      router.replace('/o/salon');
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={t('owner.registerTitle')}>
      {!!drafts.data?.items.length && (
        <Card>
          <T bold>{t('owner.drafts')}</T>
          <T variant="small">{drafts.data.items.map((d) => `${d.name} (${d.code})`).join(', ')}</T>
          <Button title={t('owner.draftAccept')} tone="outline" small onPress={() => router.push('/o/drafts')} style={{ marginTop: 8 }} />
        </Card>
      )}
      <Card>
        <SalonForm value={f} onChange={setF} />
      </Card>
      <Section title={t('owner.ownerPin')}>
        <Card>
          <T variant="small" style={{ marginBottom: 8 }}>
            {t('owner.ownerPinHint')}
          </T>
          <Input label={t('owner.ownerPin')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" secureTextEntry maxLength={4} />
          <Input
            label={t('owner.ownerPinRepeat')}
            value={pin2}
            onChangeText={(v) => setPin2(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={4}
            error={pin2.length === 4 && pin !== pin2 ? t('owner.pinMismatch') : undefined}
          />
        </Card>
      </Section>
      {!!err && <Banner tone="bad" text={err} />}
      <T variant="small" color={C.mutedText} style={{ marginVertical: 8 }}>
        {t('owner.unlistedNote')}
      </T>
      <Button title={t('owner.register')} big onPress={submit} disabled={!valid} loading={busy} />
    </Screen>
  );
}
