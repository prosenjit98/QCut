import { useQueryClient } from '@tanstack/react-query';
import type { OwnerSalonView } from '@qcut/shared';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { launchCamera, launchImageLibrary, type ImagePickerResponse } from 'react-native-image-picker';
import { PinGate } from '@/components/common';
import { FadeIn, PopIn } from '@/components/Motion';
import { toast } from '@/components/Toast';
import { Badge, Button, Card, Icon, Row, Screen, T } from '@/components/ui';
import { api, fileForm } from '@/lib/api';
import { confirm, useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { usePinToken } from '@/lib/owner';
import { C, R } from '@/lib/theme';

/**
 * SAL-01 photo: one shop-front photo with the signboard. Uploading again replaces it (the server swaps it, PIN
 * token sent because a photo is removed). Images are resized on the phone (≤ 1280 px, JPEG 0.7) so uploads stay small
 * on Indian mobile data. "Done" appears as soon as there is a photo.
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
  // The shop-front photo first (older salons may still have more than one from before the one-photo rule).
  const main = photos.find((p) => p.isShopFront) ?? photos[0] ?? null;
  const extra = photos.filter((p) => p.id !== main?.id);

  const upload = async (r: ImagePickerResponse) => {
    const a = r.assets?.[0];
    if (!a?.uri) return;
    setBusy(true);
    try {
      const s = await api<OwnerSalonView>('/owner/salon/photos', {
        pinToken,
        form: fileForm({ uri: a.uri, name: a.fileName ?? 'photo.jpg', type: a.type ?? 'image/jpeg' }, { isShopFront: 'true' }),
      });
      qc.setQueryData(['ownerSalon'], s);
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };
  const opts = { mediaType: 'photo' as const, maxWidth: 1280, maxHeight: 1280, quality: 0.7 as const, includeBase64: false };
  const take = async () => upload(await launchCamera({ ...opts, saveToPhotos: false }));
  const pick = async () => upload(await launchImageLibrary({ ...opts, selectionLimit: 1 }));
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

      {main ? (
        <FadeIn key={main.id}>
          <Card style={{ padding: 10 }}>
            <View>
              <Image source={{ uri: main.url }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: R.md, backgroundColor: C.line }} resizeMode="cover" />
              <PopIn delay={200} style={{ position: 'absolute', top: 10, left: 10 }}>
                <Badge text={t('owner.shopFront')} tone="ok" icon="storefront-outline" />
              </PopIn>
              <Pressable
                onPress={() => remove(main.id)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('owner.deletePhoto')}
                style={{ position: 'absolute', top: 8, right: 8, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="trash-outline" size={20} color={C.bad} />
              </Pressable>
            </View>
            <Row gap={8} style={{ marginTop: 10 }}>
              <Icon name="checkmark-circle" size={20} color={C.ok} />
              <T bold style={{ flex: 1 }}>
                {t('owner.photoReady')}
              </T>
            </Row>
          </Card>
        </FadeIn>
      ) : (
        <FadeIn>
          <Pressable onPress={take} disabled={busy} accessibilityRole="button" accessibilityLabel={t('owner.takePhoto')}>
            <View style={{ aspectRatio: 4 / 3, borderRadius: R.card, borderWidth: 2, borderStyle: 'dashed', borderColor: C.teal, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 12 }}>
              <Icon name="storefront-outline" size={44} color={C.tealDeep} />
              <T variant="h3" color={C.tealDeep}>
                {t('owner.addShopFront')}
              </T>
            </View>
          </Pressable>
        </FadeIn>
      )}

      {extra.length > 0 && (
        <Row wrap gap={10} style={{ marginBottom: 12 }}>
          {extra.map((p) => (
            <View key={p.id} style={{ width: 100 }}>
              <Image source={{ uri: p.url }} style={{ width: 100, height: 75, borderRadius: 10, backgroundColor: C.line }} />
              <Pressable onPress={() => remove(p.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('owner.deletePhoto')} style={{ alignSelf: 'flex-end', marginTop: 4 }}>
                <Icon name="trash-outline" size={18} color={C.bad} />
              </Pressable>
            </View>
          ))}
        </Row>
      )}

      <View style={{ gap: 10, marginTop: 4 }}>
        {main && <T variant="h3">{t('owner.replacePhoto')}</T>}
        <Row wrap>
          <Button title={t('owner.takePhoto')} icon="camera-outline" tone={main ? 'outline' : 'primary'} big={!main} onPress={take} loading={busy} style={{ flexGrow: 1 }} />
          <Button title={t('owner.choosePhoto')} icon="images-outline" tone="outline" big={!main} onPress={pick} disabled={busy} style={{ flexGrow: 1 }} />
        </Row>
        {main && (
          <PopIn>
            <Button title={t('common.done')} icon="checkmark-done" big glow onPress={() => (router.canGoBack() ? router.back() : router.replace('/o/salon'))} style={{ marginTop: 8 }} />
          </PopIn>
        )}
      </View>
    </Screen>
  );
}
