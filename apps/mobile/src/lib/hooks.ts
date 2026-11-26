import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { CONFIG_DEFAULTS, type ConfigValues } from '@qcut/shared';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import { api, ApiError, localizedError } from './api';
import { getLang, tr, useI18n } from './i18n';

export function useApi<T = unknown>(key: QueryKey, path: string | null, opts: { refetchInterval?: number | false; enabled?: boolean; staleTime?: number } = {}) {
  return useQuery<T, ApiError>({
    queryKey: key,
    queryFn: () => api<T>(path!),
    enabled: !!path && opts.enabled !== false,
    refetchInterval: opts.refetchInterval,
    staleTime: opts.staleTime,
  });
}

/** Localised error text for an alert or inline message. */
export function useErrorText() {
  const { lang, t } = useI18n();
  return (e: unknown) => localizedError(e, lang, t('common.network'));
}

export function showError(e: unknown) {
  const lang = getLang();
  Alert.alert('QCut', localizedError(e, lang, tr(lang, 'common.network')));
}

/** Mutation with a localised error alert and cache invalidation. */
export function useAction<V = void, R = unknown>(
  fn: (v: V) => Promise<R>,
  opts: { invalidate?: QueryKey[]; onSuccess?: (r: R, v: V) => void; onError?: (e: ApiError, v: V) => boolean | void; silent?: boolean } = {},
) {
  const qc = useQueryClient();
  return useMutation<R, ApiError, V>({
    mutationFn: fn,
    onSuccess: (r, v) => {
      for (const k of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: k });
      opts.onSuccess?.(r, v);
    },
    onError: (e, v) => {
      if (opts.onError?.(e, v) === true) return;
      if (!opts.silent) showError(e);
    },
  });
}

export const confirm = (title: string, message: string, ok?: string, destructive = false) =>
  new Promise<boolean>((resolve) => {
    const lang = getLang();
    Alert.alert(title, message, [
      { text: tr(lang, 'common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: ok ?? tr(lang, 'common.ok'), style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });

/** Re-render every `ms` (countdowns, "Updated 20 s ago", clocks). */
export function useNow(ms = 1000, enabled = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
  return now;
}

/** Debounced value (search boxes: one request after typing stops, NFR-04 data use). */
export function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Device connectivity (NetInfo). `null` = not known yet. */
export function useOnline(): boolean | null {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(
    () =>
      NetInfo.addEventListener((s) => {
        setOnline(s.isConnected !== false && s.isInternetReachable !== false);
      }),
    [],
  );
  return online;
}

export function useAppState(): AppStateStatus {
  const [st, setSt] = useState<AppStateStatus>((AppState.currentState as AppStateStatus | null) ?? 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', setSt);
    return () => sub.remove();
  }, []);
  return st;
}

/**
 * Run `refetch` when the screen regains focus (tab switch, coming back from a pushed screen) and when the app comes
 * back to the foreground while the screen is focused. React Query's own refetch-on-focus isn't wired to AppState
 * in this app, so screens that show server-side changes made by someone else (e.g. an admin verifying the salon)
 * use this. The first focus is skipped: the query has just mounted and fetched (or is fresh in the cache).
 * Must be used inside a navigator screen.
 */
export function useRefetchOnFocus(refetch: () => unknown, enabled = true) {
  const fn = useRef(refetch);
  fn.current = refetch;
  const on = useRef(enabled);
  on.current = enabled;
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      if (on.current) fn.current();
    }, []),
  );
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    let prev: AppStateStatus = AppState.currentState as AppStateStatus;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && prev !== 'active' && on.current) fn.current();
      prev = s;
    });
    return () => sub.remove();
  }, [focused]);
}

/**
 * Effective client-visible config (`GET /config/client?salonId=`, `clientConfig(values)` on the server) on top of the
 * code defaults. Only used for hints and previews; the server stays authoritative for every rule.
 */
export function useClientConfig(salonId?: string | null): ConfigValues {
  const q = useApi<{ values: Partial<ConfigValues>; serverTime: number; version: number }>(
    ['config', salonId ?? 'global'],
    `/config/client${salonId ? `?salonId=${encodeURIComponent(salonId)}` : ''}`,
    { staleTime: 5 * 60_000 },
  );
  return { ...CONFIG_DEFAULTS, ...(q.data?.values ?? {}) } as ConfigValues;
}
