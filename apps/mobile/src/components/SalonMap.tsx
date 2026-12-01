import type { SalonCard, SalonCardStatus } from '@qcut/shared';
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import MapView, { Circle, Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { C } from '@/lib/theme';

/**
 * Google map (DSC-02, MAP-01). Only rendered when a Maps key is configured AND `discovery.map.enabled`; callers check
 * `useMapsConfigured()` first, so a build without a key never initialises the Maps SDK. Straight-line distances only;
 * pins are QCut's own on-site fixes.
 */
const PIN: Record<SalonCardStatus, string> = {
  OPEN: 'green',
  ONLINE_JOINS_OFF: 'orange',
  ON_BREAK: 'orange',
  CLOSING: 'orange',
  NOT_RESPONDING: 'red',
  CLOSED: 'azure',
  NOT_OPENED_TODAY: 'azure',
};

export const SalonsMap = memo(function SalonsMap({
  salons,
  center,
  onSelect,
  style,
}: {
  salons: SalonCard[];
  center: { lat: number; lng: number };
  onSelect: (s: SalonCard) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ borderRadius: 18, overflow: 'hidden', backgroundColor: C.line }, style]}>
      <MapView
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.06, longitudeDelta: 0.06 }}
        showsUserLocation
        toolbarEnabled={false}
        loadingEnabled
      >
        {salons.map((s) => (
          <Marker key={s.id} coordinate={{ latitude: s.lat, longitude: s.lng }} pinColor={s.infoOnly ? 'wheat' : PIN[s.status]} title={s.name} tracksViewChanges={false} onPress={() => onSelect(s)} />
        ))}
      </MapView>
    </View>
  );
});

/** Rough metres between two points (equirectangular; fine at these distances). */
function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const k = 111_320;
  const dx = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const dy = (b.lat - a.lat) * k;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Live map for the on-site pin screen. GPS fixes arrive every 1-2 s while the device sharpens its position, so this
 * map stays mounted and glides the camera to each fix instead of being rebuilt (a fresh Google map starts at the world
 * view, which flashed on every fix). It stays covered until the tiles have loaded, ignores jitter under 2 m, and
 * draws the accuracy radius around the pin.
 */
export function LivePinMap({ lat, lng, accuracyM, style }: { lat: number; lng: number; accuracyM: number; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<MapView>(null);
  const shown = useRef({ lat, lng });
  const [loaded, setLoaded] = useState(false);
  const cover = useRef(new Animated.Value(1)).current;
  // Camera fixed when the map mounts; later fixes only pan, so the zoom never jumps.
  const [initialCamera] = useState(() => ({ center: { latitude: lat, longitude: lng }, zoom: 17, heading: 0, pitch: 0 }));

  useEffect(() => {
    if (!loaded || metresBetween(shown.current, { lat, lng }) < 2) return;
    shown.current = { lat, lng };
    ref.current?.animateCamera({ center: { latitude: lat, longitude: lng } }, { duration: 450 });
  }, [lat, lng, loaded]);

  const onLoaded = () => {
    if (loaded) return;
    // Snap to the newest fix (it may have moved while the tiles loaded), then reveal.
    shown.current = { lat, lng };
    ref.current?.setCamera({ center: { latitude: lat, longitude: lng }, zoom: 17 });
    setLoaded(true);
    Animated.timing(cover, { toValue: 0, duration: 250, useNativeDriver: true }).start();
  };

  return (
    <View style={[{ height: 180, borderRadius: 16, overflow: 'hidden', backgroundColor: C.line }, style]}>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialCamera={initialCamera}
        onMapLoaded={onLoaded}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        moveOnMarkerPress={false}
      >
        {accuracyM > 0 && accuracyM < 500 && (
          <Circle center={{ latitude: lat, longitude: lng }} radius={accuracyM} strokeWidth={1} strokeColor="rgba(14,124,123,0.55)" fillColor="rgba(14,124,123,0.14)" />
        )}
        <Marker coordinate={{ latitude: lat, longitude: lng }} tracksViewChanges={false} />
      </MapView>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.line, opacity: cover }} />
    </View>
  );
}

/** Small non-interactive map on the salon page (DSC-03). */
export function MiniMap({ lat, lng, style }: { lat: number; lng: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ height: 150, borderRadius: 16, overflow: 'hidden', backgroundColor: C.line }, style]}>
      <MapView
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        liteMode
      >
        <Marker coordinate={{ latitude: lat, longitude: lng }} tracksViewChanges={false} />
      </MapView>
    </View>
  );
}
