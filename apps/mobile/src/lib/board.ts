import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommandResponse, OwnerBoardView } from '@qcut/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/components/Toast';
import { api, ApiError, localizedError } from './api';
import { useAppState, useOnline } from './hooks';
import { useI18n } from './i18n';
import { isNewer, useRooms, useSocketConnected } from './socket';
import { prefs } from './storage';
import type { NoticeEvent } from './types';

const BOARD_KEY = ['board'];
const CACHE_KEY = 'board.cache';

/** Read GET /owner/queue; "no queue day today" is a normal state (null), not an error. */
async function fetchBoard(): Promise<OwnerBoardView | null> {
  try {
    return await api<OwnerBoardView>('/owner/queue');
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'QUEUE_DAY_NOT_FOUND' || e.status === 404)) return null;
    throw e;
  }
}

let boardModeOn = false;
const boardModeListeners = new Set<(v: boolean) => void>();
/** Board mode (QUE-01, BR-16): the counter tablet keeps the screen on; heartbeats report it. */
export function setBoardMode(v: boolean) {
  boardModeOn = v;
  for (const l of boardModeListeners) l(v);
}
export function useBoardModeFlag() {
  const [v, setV] = useState(boardModeOn);
  useEffect(() => {
    boardModeListeners.add(setV);
    return () => {
      boardModeListeners.delete(setV);
    };
  }, []);
  return v;
}

/**
 * The owner's live board (QUE-02, QUE-08, NFR-01):
 *  - REST GET /owner/queue, polled every 15 s without the socket (60 s with it) while the app is active;
 *  - socket room `salon:<id>:owner`: `board` (full ownerBoardView after each committed change, versioned) and
 *    `notice` (I'm here unconfirmed, missed customer back, stale) shown as toasts;
 *  - the last board is saved on the device, so a cold start offline still shows a read-only board with its age.
 */
export function useBoard(salonId: string | null | undefined) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const connected = useSocketConnected();
  const appState = useAppState();
  const online = useOnline();
  const [cached, setCached] = useState<{ board: OwnerBoardView; savedAt: number } | null>(null);
  const skew = useRef(0);

  useEffect(() => {
    prefs.get<{ board: OwnerBoardView; savedAt: number } | null>(CACHE_KEY, null).then(setCached);
  }, []);

  const q = useQuery<OwnerBoardView | null, ApiError>({
    queryKey: BOARD_KEY,
    queryFn: fetchBoard,
    enabled: !!salonId,
    refetchInterval: appState === 'active' ? (connected ? 60_000 : 15_000) : false,
    retry: 1,
  });

  const board = q.data ?? null;
  useEffect(() => {
    if (!board) return;
    skew.current = board.serverTime - Date.now();
    const c = { board, savedAt: Date.now() };
    setCached(c);
    prefs.set(CACHE_KEY, c);
  }, [board]);

  useRooms(
    [salonId ? `salon:${salonId}:owner` : null],
    ['board', 'notice'],
    (event, p) => {
      if (event === 'board') {
        // boardEvent.version is the QueueDay version (= board.version); newer full views win, gaps are normal.
        const ev = p as { queueDayId?: string; version?: number; board?: OwnerBoardView };
        const b = ev?.board;
        if (!b || b.salonId !== salonId) return;
        const v = typeof ev.version === 'number' ? ev.version : b.version;
        qc.setQueryData<OwnerBoardView | null>(BOARD_KEY, (old) =>
          !old || old.queueDayId !== b.queueDayId || isNewer({ version: v }, old) ? { ...b, summary: b.summary ?? (old?.queueDayId === b.queueDayId ? old.summary : undefined) } : old,
        );
      } else {
        const n = p as NoticeEvent;
        const token = n?.vars?.token;
        if (n?.type === 'OWNER_IM_HERE_UNCONFIRMED') toast(t('console.unconfirmedNotice', { token }), 'info', 'hand-left-outline');
        else if (n?.type === 'OWNER_MISSED_CUSTOMER_BACK') toast(t('console.backNotice', { token }), 'info', 'return-down-back');
        else if (n?.type === 'OWNER_STALE_QUEUE') toast(t('console.stale'), 'warn', 'alert-circle');
      }
    },
    () => q.refetch(),
  );

  // QUE-08: offline tracking, "You were offline N min. Check the chairs." on reconnect.
  const reachable = online !== false && !(q.error instanceof ApiError && q.error.code === 'NETWORK');
  const offlineSince = useRef<number | null>(null);
  const [offlineAt, setOfflineAt] = useState<number | null>(null);
  useEffect(() => {
    if (!reachable && offlineSince.current == null) {
      offlineSince.current = Date.now();
      setOfflineAt(offlineSince.current);
    } else if (reachable && offlineSince.current != null) {
      const min = Math.round((Date.now() - offlineSince.current) / 60_000);
      offlineSince.current = null;
      setOfflineAt(null);
      q.refetch();
      if (min >= 1) toast(t('owner.reconnected', { min }), 'warn', 'cloud-done-outline');
    }
  }, [reachable, q, t]);

  return { q, board: reachable ? board : board ?? cached?.board ?? null, cachedAt: cached?.savedAt ?? null, online: reachable, offlineAt, skew };
}

/**
 * Queue commands (docs/API.md §8): every write carries an Idempotency-Key and, for entry commands, the entry version
 * (optimistic check). Online-only (L5): the console disables actions while offline instead of queueing writes.
 */
export function useCommands() {
  const qc = useQueryClient();
  const { lang, t } = useI18n();
  const [pending, setPending] = useState<string | null>(null);
  const run = useCallback(
    async (key: string, path: string, body: unknown = {}, opts: { method?: string; pinToken?: string | null } = {}) => {
      setPending(key);
      try {
        const r = await api<CommandResponse>(path, { method: opts.method ?? 'POST', body, idempotent: true, pinToken: opts.pinToken });
        if (r?.board) qc.setQueryData(BOARD_KEY, r.board);
        return r;
      } catch (e) {
        if (e instanceof ApiError && ['STALE_VERSION', 'ALREADY_DONE', 'INVALID_TRANSITION', 'QUEUE_DAY_NOT_FOUND'].includes(e.code)) qc.invalidateQueries({ queryKey: BOARD_KEY });
        toast(localizedError(e, lang, t('common.network')), 'bad', 'alert-circle');
        return null;
      } finally {
        setPending(null);
      }
    },
    [qc, lang, t],
  );
  return { run, pending };
}
