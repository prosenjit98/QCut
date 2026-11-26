import { Platform, TurboModuleRegistry } from 'react-native';
import { API_URL_OVERRIDE } from '../env';

/** API port in development (docs/API.md: http://localhost:4100/api/v1). */
const API_PORT = 4100;

/**
 * In development the API runs on the same computer as Metro, so take the host the JS bundle was loaded from:
 *   - Android emulator        → bundle from 10.0.2.2:8098    → API http://10.0.2.2:4100
 *   - USB phone (adb reverse) → bundle from localhost:8098   → API http://localhost:4100 (adb reverse tcp:4100 tcp:4100)
 *   - Phone on the same Wi-Fi → bundle from <PC LAN IP>:8098 → API http://<PC LAN IP>:4100
 * Release builds have no dev server; they use API_URL_OVERRIDE (set it to the production URL) or the emulator default.
 */
function devServerHost(): string | null {
  if (!__DEV__) return null;
  try {
    const url = TurboModuleRegistry.get<{ getConstants(): { scriptURL?: string } }>('SourceCode')?.getConstants().scriptURL;
    const m = url?.match(/^https?:\/\/([^/:]+)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

const fallback = Platform.OS === 'android' ? `http://10.0.2.2:${API_PORT}` : `http://localhost:${API_PORT}`;
const devHost = devServerHost();
/** Server origin (Socket.IO connects to `${API_URL}/rt`). */
export const API_URL = (API_URL_OVERRIDE ?? (devHost ? `http://${devHost}:${API_PORT}` : fallback)).replace(/\/$/, '');
export const API_BASE = `${API_URL}/api/v1`;
export const SOCKET_URL = API_URL;
export const IS_DEV = __DEV__;
