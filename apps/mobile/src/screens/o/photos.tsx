import { useQueryClient } from '@tanstack/react-query';
import type { OwnerSalonView } from '@qcut/shared';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { launchCamera, launchImageLibrary, type ImagePickerResponse } from 'react-native-image-picker';
import { PinGate } from '@/components/common';
import { toast } from '@/components/Toast';
import { Badge, Button, Card, Icon, Row, Screen, T } from '@/components/ui';
import { api, fileForm } from '@/lib/api';
import { confirm, useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { usePinToken } from '@/lib/owner';
import { C } from '@/lib/theme';

/**
 * SAL-01 photos: a required shop-front photo with the signboard, plus up to 5 more. Images are resized on the phone
 * (≤ 1280 px, JPEG 0.7) so uploads stay small on Indian mobile data.
 */
export default function Photos() {
  const { t } = useI18n();
  return (
    <PinGate title={t('owner.photos')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const q = useApi<OwnerSalonView>(['ownerSalon'], '/owner/salon');
  const [busy, setBusy] = useState(false);
  const photos = q.data?.photos ?? [];
  const hasShopFront = photos.some((p) => p.isShopFront);

  const upload = async (r: ImagePickerResponse, isShopFront: boolean) => {
    const a = r.assets?.[0];
    if (!a?.uri) return;
    setBusy(true);
    try {
      const s = await api<OwnerSalonView>('/owner/salon/photos', {
        form: fileForm({ uri: a.uri, name: a.fileName ?? 'photo.jpg', type: a.type ?? 'image/jpeg' }, { isShopFront: String(isShopFront) }),
      });
      qc.setQueryData(['ownerSalon'], s);
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };
  const opts = { mediaType: 'photo' as const, maxWidth: 1280, maxHeight: 1280, quality: 0.7 as const, includeBase64: false };
  const take = async (isShopFront: boolean) => upload(await launchCamera({ ...opts, saveToPhotos: false }), isShopFront);
  const pick = async (isShopFront: boolean) => upload(await launchImageLibrary({ ...opts, selectionLimit: 1 }), isShopFront);
  const remove = async (id: string) => {
    if (!(await confirm(t('owner.photos'), t('owner.deletePhoto'), t('common.ok'), true))) return;
    try {
      qc.setQueryData(['ownerSalon'], await api<OwnerSalonView>(`/owner/salon/photos/${id}`, { method: 'DELETE', pinToken }));
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    }
  };

  return (
    <Screen title={t('owner.photos')} back>
      <Card>
        <T variant="small">{t('owner.photosHint')}</T>
      </Card>
      <Row wrap gap={10}>
        {photos.map((p) => (
          <View key={p.id} style={{ width: 150 }}>
            <Image source={{ uri: p.url }} style={{ width: 150, height: 110, borderRadius: 12, backgroundColor: C.line }} />
            <Row style={{ marginTop: 4 }}>
              {p.isShopFront && <Badge text={t('owner.shopFront')} tone="ok" icon="storefront-outline" />}
              <View style={{ flex: 1 }} />
              <Pressable onPress={() => remove(p.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Delete">
                <Icon name="trash-outline" size={20} color={C.bad} />
              </Pressable>
            </Row>
          </View>
        ))}
      </Row>
      <View style={{ gap: 10, marginTop: 16 }}>
        {!hasShopFront && (
          <>
            <T variant="h3">{t('owner.addShopFront')}</T>
            <Button title={t('owner.takePhoto')} icon="camera-outline" big onPress={() => take(true)} loading={busy} />
            <Button title={t('owner.choosePhoto')} icon="images-outline" tone="outline" onPress={() => pick(true)} disabled={busy} />
          </>
        )}
        {hasShopFront && photos.length < 6 && (
          <>
            <T variant="h3">{t('owner.addPhoto')}</T>
            <Row wrap>
              <Button title={t('owner.takePhoto')} icon="camera-outline" tone="outline" onPress={() => take(false)} loading={busy} />
              <Button title={t('owner.choosePhoto')} icon="images-outline" tone="outline" onPress={() => pick(false)} disabled={busy} />
            </Row>
          </>
        )}
      </View>
    </Screen>
  );
}
