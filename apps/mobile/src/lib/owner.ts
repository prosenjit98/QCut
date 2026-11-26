import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OwnerBoardView, OwnerSalonView } from '@qcut/shared';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, type ApiError } from './api';
import { useAuth } from './auth';
import { useRefetchOnFocus } from './hooks';
import { useRooms } from './socket';
import { getDeviceId } from './storage';

// ---------------------------------------------------------------- owner salon (SAL-04, SAL-05, BR-20)

/** Poll interval while the salon waits for review (SUBMITTED). Push may be off, so this is the fallback. */
const SUBMITTED_POLL_MS = 60_000;
/**
 * `user:<id>` room event for a salon status change (VERIFY / REQUEST_CHANGES / REJECT / SUSPEND / UNSUSPEND / ARCHIVE).
 * NOTE: the API doesn't emit it yet (admin `salons/:id/actions` only enqueues push + SMS); the listener is ready
 * for when it does. Focus, foreground and the SUBMITTED poll cover the gap meanwhile.
 */
const SALON_STATUS_EVENT = 'salon.status';

/**
 * The owner's salon (`GET /owner/salon`) under the shared ['ownerSalon'] key. Verification is done by an admin, so
 * the status can change behind the owner's back: the query refetches when the screen regains focus and when the app
 * returns to the foreground, every 60 s while the salon is SUBMITTED, and on a `salon.status` socket event.
 * Use this (not a bare `useApi(['ownerSalon'])`) on every screen that shows the verification status or listing.
 */
export function useOwnerSalon() {
  const { user } = useAuth();
  const q = useQuery<OwnerSalonView, ApiError>({
    queryKey: ['ownerSalon'],
    queryFn: () => api<OwnerSalonView>('/owner/salon'),
    refetchInterval: (query) => (query.state.data?.status === 'SUBMITTED' ? SUBMITTED_POLL_MS : false),
  });
  useRefetchOnFocus(q.refetch);
  useRooms(
    user?.role === 'OWNER' ? [`user:${user.id}`] : [],
    [SALON_STATUS_EVENT],
    () => q.refetch(),
    () => q.refetch(),
  );
  return q;
}

// ---------------------------------------------------------------- owner PIN token (SAL-04)

/**
 * Short-lived token from POST /owner/pin/verify. Kept in memory only, so a restarted app asks for the PIN again.
 * Sent as `X-Owner-Pin-Token` for protected actions (Salon, Feedback and More tabs, Close now, delete).
 */
let pin: { token: string; expiresAt: number } | null = null;
const pinListeners = new Set<() => void>();

export const ownerPin = {
  token: () => (pin && pin.expiresAt - 5_000 > Date.now() ? pin.token : null),
  set: (token: string, expiresAt: number) => {
    pin = { token, expiresAt };
    for (const l of pinListeners) l();
  },
  clear: () => {
    pin = null;
    for (const l of pinListeners) l();
  },
};

/** Re-renders when the PIN token changes or expires. */
export function usePinToken(): string | null {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    pinListeners.add(l);
    const id = setInterval(l, 15_000);
    return () => {
      pinListeners.delete(l);
      clearInterval(id);
    };
  }, []);
  return ownerPin.token();
}

export async function verifyPin(p: string): Promise<string> {
  const r = await api<{ pinToken: string; expiresAt: number }>('/owner/pin/verify', { body: { pin: p } });
  ownerPin.set(r.pinToken, r.expiresAt);
  return r.pinToken;
}

// ---------------------------------------------------------------- presence (BR-16, QUE-08)

/**
 * Foreground heartbeat every `presence.heartbeat_sec` (60 s) while the app is active. Presence never depends on the
 * socket. When the server's day version is ahead of the cached board, the board is refetched.
 */
export function useOwnerHeartbeat(enabled: boolean, intervalSec: number, boardMode: boolean) {
  const qc = useQueryClient();
  const board = useRef(boardMode);
  board.current = boardMode;
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const beat = async () => {
      try {
        const r = await api<{ serverTime: number; frozen: boolean; queueDayId: string | null; version: number | null }>('/owner/presence/heartbeat', {
          body: { deviceId: await getDeviceId(), foreground: true, boardMode: board.current },
        });
        const cached = qc.getQueryData<OwnerBoardView>(['board']);
        if (r.version != null && (!cached || r.version > cached.version || r.frozen !== cached.frozen)) qc.invalidateQueries({ queryKey: ['board'] });
      } catch {
        /* offline: the console shows its own banner */
      }
    };
    const start = () => {
      if (timer) return;
      beat();
      timer = setInterval(beat, Math.max(15, intervalSec) * 1000);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => {
      sub.remove();
      stop();
    };
  }, [enabled, intervalSec, qc]);
}
