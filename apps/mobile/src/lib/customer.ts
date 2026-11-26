import { useQueryClient } from '@tanstack/react-query';
import type { CustomerEntryView } from '@qcut/shared';
import { useEffect, useRef } from 'react';
import { toast } from '@/components/Toast';
import { useApi, useAppState } from './hooks';
import { useI18n } from './i18n';
import { api } from './api';
import { useRooms, useSocketConnected } from './socket';
import type { MyEntryResponse, NoticeEvent } from './types';

const ACTIVE = ['WAITING', 'NEAR', 'SERVING', 'MISSED'];
export const isActiveEntry = (e: CustomerEntryView | null | undefined) => !!e && ACTIVE.includes(e.state) && !(e.state === 'MISSED' && e.finalised);

/**
 * The customer's live entry (CUS-02), mounted once under the customer tabs so the "Your turn" alert works on any tab:
 *  - REST `GET /me/entry`, polled every 15 s while the socket is down (NFR-01), 60 s otherwise;
 *  - socket room `entry:<id>`: `entry` (full customerEntryView) and `notice` (corrections, also pushed);
 *  - versions (API.md §9): `entryEvent.version` is the QueueDay version, so gaps are normal (presence commits);
 *    a payload is applied when its day version is newer than the last one applied and the view isn't older than
 *    the one shown (`updatedAt`); `entry.version` is the entry's own version and isn't compared here;
 *  - re-sync over REST on reconnect. `/me/entry` also returns the last 6 h's finished entry (outcome screens).
 */
export function useMyEntryLive() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const connected = useSocketConnected();
  const appState = useAppState();
  const q = useApi<MyEntryResponse>(['myEntry'], '/me/entry', { refetchInterval: appState === 'active' ? (connected ? 60_000 : 15_000) : false });
  const entry = q.data?.entry ?? null;
  const live = isActiveEntry(entry);
  const dayVersion = useRef(-1);
  useEffect(() => {
    dayVersion.current = -1;
  }, [entry?.entryId]);

  useRooms(
    [live && entry ? `entry:${entry.entryId}` : null],
    ['entry', 'notice'],
    (event, p) => {
      if (event === 'entry') {
        const ev = p as { entryId?: string; version?: number; entry?: CustomerEntryView };
        const e = ev?.entry;
        if (!e || e.entryId !== entry?.entryId || typeof ev.version !== 'number' || ev.version <= dayVersion.current) return;
        dayVersion.current = ev.version;
        qc.setQueryData<MyEntryResponse>(['myEntry'], (old) => (old && (!old.entry || e.updatedAt >= old.entry.updatedAt) ? { ...old, entry: e } : old));
      } else {
        const n = p as NoticeEvent;
        if (!n?.type || (n.entryId && n.entryId !== entry?.entryId)) return;
        const k = `queue.notice.${n.type}` as const;
        if (['CALL_WITHDRAWN', 'UNDO_CORRECTION', 'BACK_IN_LINE_RESTORED'].includes(n.type)) toast(t(k as 'queue.notice.CALL_WITHDRAWN', n.vars), 'warn', 'swap-horizontal');
        qc.invalidateQueries({ queryKey: ['myEntry'] });
      }
    },
    () => q.refetch(),
  );

  // Welcome back (CUS-05): MISSED → in line again after the owner tapped Back in line.
  const prev = useRef<CustomerEntryView | null>(null);
  useEffect(() => {
    const before = prev.current;
    if (before && entry && before.entryId === entry.entryId && before.state === 'MISSED' && (entry.state === 'NEAR' || entry.state === 'WAITING') && entry.position != null) {
      toast(t('queue.welcomeBack', { position: entry.position }), 'ok', 'happy-outline');
    }
    prev.current = entry;
  }, [entry, t]);

  // BR-16: the turn alert is acknowledged by entry (POST /me/entries/:id/ack-turn) when the app is in the foreground
  // showing the called state (the full-screen alert / My queue). Once per call and per foregrounding.
  const ackedFor = useRef<string | null>(null);
  const callKey = entry?.called && entry.state === 'NEAR' ? `${entry.entryId}:${entry.graceDeadline ?? ''}` : null;
  useEffect(() => {
    if (appState !== 'active') {
      ackedFor.current = null;
      return;
    }
    if (!callKey || !entry || ackedFor.current === callKey) return;
    ackedFor.current = callKey;
    api(`/me/entries/${entry.entryId}/ack-turn`, { body: {} }).catch(() => {
      ackedFor.current = null;
    });
  }, [appState, callKey, entry]);

  return q;
}
