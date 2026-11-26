'use client';

import type { AdminRole } from '@qcut/shared';
import type { AdminMe } from './types';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api, ApiError, describeError, loadSession, logout, onSessionChange, saveSession, touchSession, type ApiInit, type Session } from './api';
import { ADMIN_IDLE_MS, SOCKET_URL } from './env';

// ---------------------------------------------------------------- providers

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            retry: (n, e) => !(e instanceof ApiError && e.status > 0 && e.status < 500) && n < 2,
            refetchOnWindowFocus: true,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

// ---------------------------------------------------------------- session

/** `undefined` while reading localStorage, `null` when signed out. */
export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setSession(loadSession());
    read();
    return onSessionChange(read);
  }, []);
  return session;
}

export const homeFor = (role: AdminRole) => (role === 'AGENT' ? '/agent' : '/admin');

/**
 * Gate a section to one admin role. Signed-out users go to /login; the other role goes to its own home.
 * The UI gate is a convenience only: the API enforces roles on every call (API.md §10).
 */
export function useRequireRole(role: AdminRole) {
  const session = useSession();
  const router = useRouter();
  const path = usePathname();
  // The current profile comes from GET /admin/me (SUPER_ADMIN only; a field agent gets AGENT_SCOPE, which
  // itself confirms the agent role). The stored profile is refreshed from it.
  const me = useQuery<AdminMe, ApiError>({ queryKey: ['admin-me', session?.admin.id ?? null], queryFn: () => api<AdminMe>('/admin/me'), enabled: !!session, retry: false, staleTime: 60_000 });
  const agentScope = me.error?.code === 'AGENT_SCOPE';
  const confirmedRole: AdminRole | null = me.data?.role ?? (agentScope ? 'AGENT' : me.isError ? (session?.admin.role ?? null) : null);
  useEffect(() => {
    if (!session) return;
    const next = me.data ?? (agentScope ? { ...session.admin, role: 'AGENT' as const, capabilities: [] } : null);
    if (next && JSON.stringify(next) !== JSON.stringify(session.admin)) saveSession({ ...session, admin: next });
  }, [me.data, agentScope, session]);
  useEffect(() => {
    if (session === null) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (session && confirmedRole && confirmedRole !== role) router.replace(homeFor(confirmedRole));
  }, [session, role, router, path, confirmedRole]);
  return session && confirmedRole === role ? session : undefined;
}

/** ADM-08 30-minute idle timeout: activity refreshes the clock; a minute-tick signs out when it runs out. */
export function useIdleTimeout() {
  useEffect(() => {
    let last = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - last > 15_000) {
        last = now;
        touchSession();
      }
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'visibilitychange'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    onActivity();
    const tick = setInterval(() => {
      const raw = localStorage.getItem('qcut.admin.session');
      if (!raw) return;
      try {
        const s = JSON.parse(raw) as Session;
        if (Date.now() - s.lastActiveAt > ADMIN_IDLE_MS) void logout();
      } catch {
        /* ignore */
      }
    }, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      clearInterval(tick);
    };
  }, []);
}

// ---------------------------------------------------------------- data

export function useApi<T = unknown>(key: QueryKey, path: string | null, opts: { query?: ApiInit['query']; refetchInterval?: number | false; enabled?: boolean } = {}) {
  return useQuery<T, ApiError>({
    queryKey: [...key, opts.query ?? null],
    queryFn: () => api<T>(path!, { query: opts.query }),
    enabled: !!path && opts.enabled !== false,
    refetchInterval: opts.refetchInterval,
  });
}

/** Mutation that toasts errors (localised from the error code) and invalidates the given query keys. */
export function useAction<V = void, R = unknown>(fn: (v: V) => Promise<R>, opts: { invalidate?: QueryKey[]; success?: string | ((r: R) => string); onSuccess?: (r: R) => void; silentError?: boolean } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation<R, ApiError, V>({
    mutationFn: fn,
    onSuccess: (r) => {
      for (const k of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: k });
      if (opts.success) toast(typeof opts.success === 'function' ? opts.success(r) : opts.success, 'ok');
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      if (!opts.silentError) toast(describeError(e), 'bad');
    },
  });
}

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    up();
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', up);
    };
  }, []);
  return online;
}

// ---------------------------------------------------------------- realtime (/rt namespace, API.md §9)

let socket: Socket | null = null;
let socketToken: string | undefined;
function getSocket(): Socket {
  const token = loadSession()?.tokens.accessToken;
  if (socket && socketToken !== token) {
    socket.disconnect();
    socket = null;
  }
  if (!socket) {
    socketToken = token;
    socket = io(`${SOCKET_URL}/rt`, { transports: ['websocket', 'polling'], auth: token ? { token } : {}, reconnection: true });
  }
  return socket;
}

export type RoomState = 'connecting' | 'live' | 'offline' | 'refused';

/**
 * Join a socket room and call `onEvent` for its events. Returns the live state so pages can show
 * "Live" vs "Refreshing every 15 s". On (re)connect, `onResync` runs so the page re-fetches over REST
 * (NFR-01: clients re-sync on reconnect and poll without the socket).
 */
export function useRoom(room: string | null, events: string[], onEvent: (event: string, payload: unknown) => void, onResync?: () => void): RoomState {
  const [state, setState] = useState<RoomState>('connecting');
  const handler = useRef(onEvent);
  const resync = useRef(onResync);
  handler.current = onEvent;
  resync.current = onResync;
  const evKey = events.join(',');
  useEffect(() => {
    if (!room) return;
    const s = getSocket();
    const subscribe = () => {
      s.timeout(5000).emit('subscribe', { room }, (err: unknown, ack?: { ok: boolean; code?: string }) => {
        if (err) setState('offline');
        else setState(ack?.ok === false ? 'refused' : 'live');
      });
      resync.current?.();
    };
    const down = () => setState('offline');
    if (s.connected) subscribe();
    s.on('connect', subscribe);
    s.on('disconnect', down);
    s.on('connect_error', down);
    const names = evKey.split(',').filter(Boolean);
    const handlers = names.map((e) => {
      const h = (p: unknown) => handler.current(e, p);
      s.on(e, h);
      return [e, h] as const;
    });
    return () => {
      s.emit('unsubscribe', { room });
      s.off('connect', subscribe);
      s.off('disconnect', down);
      s.off('connect_error', down);
      for (const [e, h] of handlers) s.off(e, h);
    };
  }, [room, evKey]);
  return state;
}

// ---------------------------------------------------------------- toasts

type Toast = { id: number; text: string; tone: 'ok' | 'bad' | 'info' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useMemo(
    () =>
      (text: string, tone: Toast['tone'] = 'info') => {
        const id = Date.now() + Math.random();
        setItems((x) => [...x, { id, text, tone }]);
        setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5000);
      },
    [],
  );
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="no-print fixed bottom-4 right-4 z-[60] flex max-w-sm flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role={t.tone === 'bad' ? 'alert' : 'status'} className={`ok-pop rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${t.tone === 'bad' ? 'bg-bad' : t.tone === 'ok' ? 'bg-teal-deep' : 'bg-navy-800'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Stable callback helper. */
export function useEvent<A extends unknown[], R>(fn: (...a: A) => R) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...a: A) => ref.current(...a), []);
}
