import { useSyncExternalStore } from 'react';
import { prefs } from './storage';

/**
 * "Intro seen" flag for the first-launch introduction (screens/auth/intro.tsx). Stored in prefs
 * (AsyncStorage `qcut.introSeen`). `null` until the stored value has been read, so the root navigator keeps the
 * splash up instead of flashing the intro at returning users.
 */
const KEY = 'introSeen';
let seen: boolean | null = null;
let loading = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  if (loading || seen !== null) return;
  loading = true;
  prefs.get<boolean>(KEY, false).then((v) => {
    if (seen === null) {
      seen = v === true;
      emit();
    }
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  load();
  return () => {
    listeners.delete(listener);
  };
}

/** `true` once the intro was finished or skipped (or the user was ever signed in); `null` while loading. */
export function useIntroSeen(): boolean | null {
  return useSyncExternalStore(subscribe, () => seen);
}

/** Never show the intro again on this install. */
export function markIntroSeen() {
  if (seen === true) return;
  seen = true;
  emit();
  prefs.set(KEY, true);
}
