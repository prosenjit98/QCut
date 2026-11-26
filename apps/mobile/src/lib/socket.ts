import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { session } from './api';
import { SOCKET_URL } from './config';

/**
 * Realtime over Socket.IO namespace `/rt` (docs/API.md §9).
 *  - Rooms: `salon:<id>:owner` (board), `salon:<id>:public` (summary), `entry:<id>` (customer view), `user:<id>`.
 *  - Every payload carries `version`; callers drop payloads older than what they show.
 *  - The socket is only a speed-up: clients re-sync over REST on (re)connect and poll every 15 s without it (NFR-01).
 *    Owner presence never depends on it (BR-16).
 * Rooms and listeners live here, not on a particular socket, so the socket can be recreated when the access token
 * rotates and get every room and listener back.
 */
let socket: Socket | null = null;
const rooms = new Map<string, number>();
const listeners = new Set<{ event: string; fn: (payload: unknown) => void }>();
const connectionListeners = new Set<(connected: boolean) => void>();
let connected = false;

function setConnected(v: boolean) {
  connected = v;
  for (const l of connectionListeners) l(v);
}

function subscribe(s: Socket, room: string) {
  // Ack is { ok: true } or { ok: false, code }; a refused room simply falls back to REST polling.
  s.timeout(8000).emit('subscribe', { room }, () => undefined);
}

function getSocket(): Socket {
  if (!socket) {
    const s = io(`${SOCKET_URL}/rt`, {
      transports: ['websocket', 'polling'],
      // Read on every (re)connect, so a rotated access token is used after a reconnect.
      auth: (cb) => {
        const token = session.get()?.accessToken;
        cb(token ? { token } : {});
      },
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 15000,
    });
    s.on('connect', () => {
      for (const room of rooms.keys()) subscribe(s, room);
      setConnected(true);
    });
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', () => setConnected(false));
    for (const l of listeners) s.on(l.event, l.fn);
    socket = s;
  }
  return socket;
}

/** Socket state outside React (push handlers skip toasts the socket already showed). */
export const isSocketConnected = () => connected;

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
  setConnected(false);
}

/** Reconnect with the current access token (after sign-in), keeping every room and listener. */
export function refreshSocketAuth() {
  if (socket) {
    socket.disconnect();
    socket.connect();
  }
}

function retainRoom(room: string) {
  const n = (rooms.get(room) ?? 0) + 1;
  rooms.set(room, n);
  const s = getSocket();
  if (n === 1 && s.connected) subscribe(s, room);
  return () => {
    const left = (rooms.get(room) ?? 1) - 1;
    if (left > 0) {
      rooms.set(room, left);
      return;
    }
    rooms.delete(room);
    if (socket?.connected) socket.emit('unsubscribe', { room });
  };
}

function listen(event: string, fn: (payload: unknown) => void) {
  const l = { event, fn };
  listeners.add(l);
  getSocket().on(event, fn);
  return () => {
    listeners.delete(l);
    socket?.off(event, fn);
  };
}

/**
 * Join realtime rooms and receive events. `onReconnect` runs on every (re)connect so the caller re-syncs over REST.
 * Event names are shared by rooms (`notice` comes from owner and entry rooms), so handlers check the payload.
 */
export function useRooms(
  roomList: (string | null | undefined)[],
  events: string[],
  onEvent: (event: string, payload: any) => void,
  onReconnect?: () => void,
) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const reconnect = useRef(onReconnect);
  reconnect.current = onReconnect;
  const roomKey = roomList.filter(Boolean).join('|');
  const eventKey = events.join(',');
  useEffect(() => {
    const list = roomKey ? roomKey.split('|') : [];
    if (!list.length) return;
    const releases = list.map(retainRoom);
    const offs = events.map((e) => listen(e, (p) => handler.current(e, p)));
    let first = true;
    const onConn = (c: boolean) => {
      if (c && !first) reconnect.current?.();
      first = false;
    };
    connectionListeners.add(onConn);
    return () => {
      connectionListeners.delete(onConn);
      for (const off of offs) off();
      for (const r of releases) r();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomKey, eventKey]);
}

/** Whether the realtime socket is connected (callers poll over REST every 15 s when it isn't). */
export function useSocketConnected() {
  const [c, setC] = useState(connected);
  useEffect(() => {
    const l = (v: boolean) => setC(v);
    connectionListeners.add(l);
    setC(connected);
    return () => {
      connectionListeners.delete(l);
    };
  }, []);
  return c;
}

/** True when `incoming` should replace `current` (drop older or duplicate versions). */
export const isNewer = (incoming: { version: number } | null | undefined, current: { version: number } | null | undefined) =>
  !!incoming && (!current || incoming.version > current.version);
