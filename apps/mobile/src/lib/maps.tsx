import { createContext, useContext, type ReactNode } from 'react';
import { Linking, Platform } from 'react-native';

/**
 * Whether a Google Maps key was supplied at build time (android: local.properties / Gradle property / env →
 * manifest placeholder; iOS: ios/QCut/Config/Maps.local.xcconfig). Native code passes it as the root launch prop
 * `mapsKeyConfigured`. Without a key the app never mounts a MapView: Explore shows the list with a notice and the
 * salon page shows Directions only (MAP-01, DSC-02 "the list is the fallback").
 */
const Ctx = createContext(false);

export function MapsProvider({ configured, children }: { configured: boolean; children: ReactNode }) {
  return <Ctx.Provider value={configured}>{children}</Ctx.Provider>;
}

export const useMapsConfigured = () => useContext(Ctx);

/** Directions link-out (MAP-01: no Routes / Distance Matrix APIs, we just open Google Maps). */
export function openDirections(lat: number, lng: number, label?: string) {
  const dest = `${lat},${lng}`;
  const url =
    Platform.OS === 'android'
      ? `https://www.google.com/maps/dir/?api=1&destination=${dest}`
      : `https://maps.google.com/?daddr=${dest}${label ? `&q=${encodeURIComponent(label)}` : ''}`;
  Linking.openURL(url).catch(() => undefined);
}
