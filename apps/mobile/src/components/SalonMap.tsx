import type { SalonCard, SalonCardStatus } from '@qcut/shared';
import { memo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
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
          <Marker key={s.id} coordinate={{ latitude: s.lat, longitude: s.lng }} pinColor={PIN[s.status]} title={s.name} tracksViewChanges={false} onPress={() => onSelect(s)} />
        ))}
      </MapView>
    </View>
  );
});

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
