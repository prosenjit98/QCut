/**
 * Local overrides (edit, don't commit secrets). Leave `null` in development: debug builds use the computer that
 * serves the JS bundle (Android emulator 10.0.2.2, USB phone with `adb reverse`, or a phone on the same Wi-Fi), see
 * src/lib/config.ts. Set this for release builds, e.g. 'https://api.example.in', or to force a specific API such as
 * 'http://192.168.1.20:4100'.
 */
export const API_URL_OVERRIDE: string | null = null;

/**
 * Support contacts shown on Account / More (AUTH-04). The owner supplies them before launch (PRD OS-3); until then
 * the app says they will be published. Never put personal numbers here.
 */
export const SUPPORT: { email: string | null; whatsapp: string | null } = { email: null, whatsapp: null };

/** Version of the privacy notice and terms the user accepts at sign-up (AUTH-03, versioned consent). */
export const CONSENT_VERSION = '2026-11-v1';
