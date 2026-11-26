import { useQueryClient } from '@tanstack/react-query';
import type { OwnerSalonView } from '@qcut/shared';
import { useState } from 'react';
import { Button, Card, Empty, Input, KV, Loading, Screen, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { verifyPin } from '@/lib/owner';
import type { DraftList } from '@/lib/types';
import { toast } from '@/components/Toast';

/**
 * SAL-01 / ADM-04: accept a draft salon an agent created for this phone (the owner is signed in with OTP on their
 * own phone), set the owner PIN, then review and submit from the Salon tab.
 */
export default function Drafts() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { refreshMe } = useAuth();
  const errText = useErrorText();
  const q = useApi<DraftList>(['drafts'], '/owner/drafts');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const accept = async (draftId: string) => {
    setBusy(draftId);
    try {
      const s = await api<OwnerSalonView>(`/owner/drafts/${draftId}/accept`, { body: { draftId, ownerPin: pin } });
      qc.setQueryData(['ownerSalon'], s);
      await verifyPin(pin).catch(() => undefined);
      await refreshMe();
      router.replace('/o/salon');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title={t('owner.drafts')} back>
      {q.isLoading && <Loading />}
      {q.data && !q.data.items.length && <Empty title={t('owner.registerTitle')} action={t('common.back')} onAction={() => router.back()} />}
      {!!q.data?.items.length && (
        <Card>
          <T variant="small" style={{ marginBottom: 8 }}>
            {t('owner.ownerPinHint')}
          </T>
          <Input label={t('owner.ownerPin')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" secureTextEntry maxLength={4} />
        </Card>
      )}
      {q.data?.items.map((d) => (
        <Card key={d.id}>
          <T variant="h3">{d.name}</T>
          <KV k={t('owner.type')} v={t(`salonType.${d.type}`)} />
          <KV k={t('owner.address')} v={d.address} />
          <KV k={t('owner.pinCode')} v={d.pinCode} />
          <KV k={t('owner.chairs')} v={String(d.chairsTotal)} />
          <Button title={t('owner.draftAccept')} onPress={() => accept(d.id)} disabled={pin.length !== 4} loading={busy === d.id} style={{ marginTop: 8 }} />
        </Card>
      ))}
    </Screen>
  );
}
