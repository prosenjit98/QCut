import { useEffect, useReducer, useRef, useState } from 'react';
import { Animated, AppState, Easing, Pressable, StyleSheet, Vibration, View, type LayoutChangeEvent } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { prefs } from '@/lib/storage';
import { BIG_TARGET, C, R, SHADOW } from '@/lib/theme';
import { Confetti, PopIn } from './Motion';
import { Button, Card, Icon, Row, T, useReducedMotion, type IconName } from './ui';

/*
 * Mini block game for "While you wait": an original falling-block game in QCut's palette. A block drops from the top
 * of a 12 x 12 board; the player can only move it left or right, or drop it to place it at once. Blocks do not
 * rotate and come in QCut's own mixed sizes (one to six squares). Full rows clear; several at once multiply the
 * bonus; the fall speeds up as lines are cleared. The game ends when a new block has no room at the top. It pauses
 * when the app goes to the background, when the customer is called, or with the pause button. Best score is kept on
 * the phone.
 */

const N = 12;
const GAP = 2;
const BEST_KEY = 'blockFallBest';
const CLEAR_MS = 260;

type Cell = { x: number; y: number };
type Piece = { cells: Cell[]; color: string; w: number; h: number };
type Board = (string | null)[];
type Falling = { piece: Piece; x: number; y: number };

const SHAPES: Cell[][] = [
  [{ x: 0, y: 0 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }],
  [{ x: 0, y: 0 }, { x: 0, y: 1 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
  [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }],
  [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }],
  [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }],
  [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }],
  [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
];
const COLORS = [C.teal, C.tealDeep, C.navy700, C.emerald, '#0EA5E9', C.warn];

function randomPiece(): Piece {
  const cells = SHAPES[Math.floor(Math.random() * SHAPES.length)]!;
  return { cells, color: COLORS[Math.floor(Math.random() * COLORS.length)]!, w: Math.max(...cells.map((c) => c.x)) + 1, h: Math.max(...cells.map((c) => c.y)) + 1 };
}
const emptyBoard = (): Board => Array<string | null>(N * N).fill(null);

function fits(board: Board, p: Piece, ox: number, oy: number) {
  return p.cells.every(({ x, y }) => {
    const cx = ox + x;
    const cy = oy + y;
    return cx >= 0 && cx < N && cy >= 0 && cy < N && !board[cy * N + cx];
  });
}
function landingY(board: Board, f: Falling) {
  let y = f.y;
  while (fits(board, f.piece, f.x, y + 1)) y++;
  return y;
}
const fallMs = (lines: number) => Math.max(220, 720 - lines * 30);

// ---------------------------------------------------------------- game state

type Game = {
  status: 'idle' | 'playing' | 'paused' | 'over';
  board: Board;
  cur: Falling | null;
  next: Piece;
  score: number;
  lines: number;
  /** Rows being cleared (shown vanishing; gravity waits until they are gone). */
  clearing: number[] | null;
  /** Bumped on every lock / clear so effects can buzz and animate once. */
  lockKey: number;
  clearKey: number;
  lastGain: number;
  lastLines: number;
};
type Action = { type: 'start' } | { type: 'tick' } | { type: 'move'; dx: number } | { type: 'drop' } | { type: 'pause' } | { type: 'resume' } | { type: 'cleared' };

const initial = (): Game => ({ status: 'idle', board: emptyBoard(), cur: null, next: randomPiece(), score: 0, lines: 0, clearing: null, lockKey: 0, clearKey: 0, lastGain: 0, lastLines: 0 });

function spawn(g: Game): Game {
  const piece = g.next;
  const cur = { piece, x: Math.floor((N - piece.w) / 2), y: 0 };
  if (!fits(g.board, piece, cur.x, cur.y)) return { ...g, cur: null, status: 'over' };
  return { ...g, cur, next: randomPiece() };
}

/** Fix the falling block where it is; full rows start clearing, otherwise the next block appears. */
function lock(g: Game, y: number): Game {
  if (!g.cur) return g;
  const board = g.board.slice();
  for (const c of g.cur.piece.cells) board[(y + c.y) * N + g.cur.x + c.x] = g.cur.piece.color;
  const full: number[] = [];
  for (let r = 0; r < N; r++) if (board.slice(r * N, r * N + N).every(Boolean)) full.push(r);
  const gain = g.cur.piece.cells.length + full.length * 10 * Math.max(1, full.length);
  const locked: Game = { ...g, board, cur: null, score: g.score + gain, lockKey: g.lockKey + 1, lastGain: gain, lastLines: full.length };
  if (full.length) return { ...locked, clearing: full, clearKey: g.clearKey + 1, lines: g.lines + full.length };
  return spawn(locked);
}

function reducer(g: Game, a: Action): Game {
  switch (a.type) {
    case 'start':
      return spawn({ ...initial(), status: 'playing', lockKey: g.lockKey, clearKey: g.clearKey });
    case 'pause':
      return g.status === 'playing' ? { ...g, status: 'paused' } : g;
    case 'resume':
      return g.status === 'paused' ? { ...g, status: 'playing' } : g;
    case 'cleared': {
      if (!g.clearing) return g;
      // Remove the cleared rows; everything above drops down.
      const keep: (string | null)[][] = [];
      for (let r = 0; r < N; r++) if (!g.clearing.includes(r)) keep.push(g.board.slice(r * N, r * N + N));
      const board = [...Array.from({ length: g.clearing.length }, () => Array<string | null>(N).fill(null)), ...keep].flat();
      return spawn({ ...g, board, clearing: null });
    }
  }
  if (g.status !== 'playing' || !g.cur || g.clearing) return g;
  switch (a.type) {
    case 'tick':
      return fits(g.board, g.cur.piece, g.cur.x, g.cur.y + 1) ? { ...g, cur: { ...g.cur, y: g.cur.y + 1 } } : lock(g, g.cur.y);
    case 'move': {
      const x = g.cur.x + a.dx;
      return fits(g.board, g.cur.piece, x, g.cur.y) ? { ...g, cur: { ...g.cur, x } } : g;
    }
    case 'drop':
      return lock(g, landingY(g.board, g.cur));
  }
  return g;
}

// ---------------------------------------------------------------- pieces of UI

/** A cleared square: shrinks and fades away. */
function Vanish({ color, size }: { color: string; size: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) return;
    const a = Animated.timing(v, { toValue: 0, duration: CLEAR_MS, easing: Easing.in(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, reduced]);
  return <Animated.View style={[bs.block, { width: size, height: size, backgroundColor: color, opacity: reduced ? 0.5 : v, transform: [{ scale: reduced ? 1 : v.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1.1] }) }] }]} />;
}

function MiniPiece({ piece, size }: { piece: Piece; size: number }) {
  return (
    <View style={{ width: piece.w * (size + 2), height: piece.h * (size + 2) }}>
      {piece.cells.map(({ x, y }) => (
        <View key={`${x}-${y}`} style={[bs.block, { position: 'absolute', left: x * (size + 2), top: y * (size + 2), width: size, height: size, borderRadius: 3, backgroundColor: piece.color }]} />
      ))}
    </View>
  );
}

/**
 * Press to move once; hold to keep moving. Driven by raw touch events, not Pressable: when the finger drifts, the
 * page's ScrollView takes over the gesture and a Pressable may never get its press-out, so the repeat ran on by
 * itself (it kept sliding the next blocks to the wall). Raw touchend / touchcancel always arrive. Every repeat also
 * checks it still belongs to the current press, and repeating stops whenever `resetKey` changes (a block landed).
 */
function HoldButton({ icon, label, onStep, disabled, resetKey }: { icon: IconName; label: string; onStep: () => void; disabled: boolean; resetKey: number }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const press = useRef(0);
  const [down, setDown] = useState(false);
  const step = useRef(onStep);
  step.current = onStep;

  const stop = () => {
    press.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setDown(false);
  };
  const begin = () => {
    if (disabled) return;
    stop();
    const id = press.current;
    setDown(true);
    step.current();
    const repeat = (delay: number) => {
      timer.current = setTimeout(() => {
        if (press.current !== id) return;
        step.current();
        repeat(90);
      }, delay);
    };
    repeat(240);
  };

  useEffect(() => stop, []);
  // Paused / over / called mid-hold, or the block landed: stop repeating.
  useEffect(() => {
    if (disabled) stop();
  }, [disabled]);
  useEffect(() => {
    stop();
  }, [resetKey]);

  return (
    <View
      onTouchStart={begin}
      onTouchEnd={stop}
      onTouchCancel={stop}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() => !disabled && step.current()}
      style={[bs.ctrl, down && { backgroundColor: C.tealSoft, transform: [{ scale: 0.96 }] }, disabled && { opacity: 0.4 }]}
    >
      <Icon name={icon} size={28} color={C.tealDeep} />
    </View>
  );
}

// ---------------------------------------------------------------- game

export function BlockGame({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const [g, dispatch] = useReducer(reducer, undefined, initial);
  const [best, setBest] = useState(0);
  const [newBest, setNewBest] = useState(false);
  const [boardW, setBoardW] = useState(0);

  useEffect(() => {
    prefs.get(BEST_KEY, 0).then(setBest);
  }, []);

  // Gravity: one row per tick, faster as lines are cleared; waits while rows are clearing.
  const running = g.status === 'playing' && !g.clearing;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => dispatch({ type: 'tick' }), fallMs(g.lines));
    return () => clearInterval(id);
  }, [running, g.lines]);

  // Cleared rows vanish, then the rows above drop.
  useEffect(() => {
    if (!g.clearing) return;
    const id = setTimeout(() => dispatch({ type: 'cleared' }), CLEAR_MS + 20);
    return () => clearTimeout(id);
  }, [g.clearing]);

  // Buzz on lock (longer on a clear).
  useEffect(() => {
    if (g.lockKey) Vibration.vibrate(g.lastLines > 1 ? [0, 25, 40, 25] : g.lastLines ? 25 : 8);
  }, [g.lockKey, g.lastLines]);

  // Pause when called, or when the app goes to the background.
  useEffect(() => {
    if (!enabled) dispatch({ type: 'pause' });
  }, [enabled]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && dispatch({ type: 'pause' }));
    return () => sub.remove();
  }, []);

  // Game over: keep the best score on the phone.
  useEffect(() => {
    if (g.status !== 'over') return;
    if (g.score > best) {
      setBest(g.score);
      setNewBest(true);
      prefs.set(BEST_KEY, g.score);
    }
  }, [g.status, g.score, best]);

  const start = () => {
    setNewBest(false);
    dispatch({ type: 'start' });
  };

  const cell = boardW > 0 ? Math.floor((boardW - GAP * (N + 1)) / N) : 0;
  const playing = g.status === 'playing' && enabled;

  // What to draw in each square: the settled board, the falling block, and its landing outline.
  const fallingCells = new Map<number, string>();
  const ghostCells = new Set<number>();
  if (g.cur) {
    const gy = landingY(g.board, g.cur);
    for (const c of g.cur.piece.cells) {
      fallingCells.set((g.cur.y + c.y) * N + g.cur.x + c.x, g.cur.piece.color);
      if (gy !== g.cur.y) ghostCells.add((gy + c.y) * N + g.cur.x + c.x);
    }
  }

  return (
    <Card>
      <Row style={{ marginBottom: 8 }}>
        <Icon name="grid" size={18} color={C.tealDeep} />
        <T variant="h3" style={{ flex: 1 }}>
          {t('wait.game')}
        </T>
        <T variant="small" bold>
          {t('wait.best', { n: best })}
        </T>
        {(g.status === 'playing' || g.status === 'paused') && (
          <Pressable
            onPress={() => dispatch({ type: g.status === 'paused' ? 'resume' : 'pause' })}
            disabled={!enabled}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={g.status === 'paused' ? t('wait.resume') : t('wait.pause')}
            style={bs.pauseBtn}
          >
            <Icon name={g.status === 'paused' ? 'play' : 'pause'} size={18} color={C.tealDeep} />
          </Pressable>
        )}
      </Row>

      {/* Always shown (zeros before the first game) so the board and controls never jump when a game starts. */}
      {(
        <Row style={{ marginBottom: 8 }}>
          <T bold color={C.tealDeep} tabular>
            {t('wait.score', { n: g.score })}
          </T>
          <T variant="small" style={{ marginLeft: 12, flex: 1 }}>
            {t('wait.lines', { n: g.lines })}
          </T>
          <T variant="small" style={{ marginRight: 6 }}>
            {t('wait.next')}
          </T>
          <View style={bs.nextBox}>
            <MiniPiece piece={g.next} size={9} />
          </View>
        </Row>
      )}

      <View style={bs.boardWrap} onLayout={(e: LayoutChangeEvent) => setBoardW(Math.round(e.nativeEvent.layout.width))}>
        {cell > 0 && (
          <View style={{ padding: GAP / 2 }}>
            {Array.from({ length: N }, (_, y) => (
              <View key={y} style={{ flexDirection: 'row' }}>
                {Array.from({ length: N }, (_, x) => {
                  const i = y * N + x;
                  const settled = g.board[i];
                  const falling = fallingCells.get(i);
                  const vanishing = settled && g.clearing?.includes(y);
                  return (
                    <View key={x} style={{ width: cell, height: cell, margin: GAP / 2 }}>
                      <View style={[bs.slot, { width: cell, height: cell }]} />
                      {vanishing ? (
                        <View style={StyleSheet.absoluteFill}>
                          <Vanish key={`c${g.clearKey}`} color={settled} size={cell} />
                        </View>
                      ) : settled || falling ? (
                        <View style={[bs.block, StyleSheet.absoluteFill, { width: cell, height: cell, backgroundColor: settled ?? falling }]} />
                      ) : ghostCells.has(i) ? (
                        <View style={[StyleSheet.absoluteFill, bs.ghost, { borderColor: 'rgba(94,234,212,0.6)' }]} />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        )}

        {g.clearing && (
          <PopIn key={g.clearKey} from={0.4} style={bs.burst}>
            <T bold color={C.white} center>
              {g.lastLines > 1 ? t('wait.blockCombo', { n: g.lastLines, pts: g.lastGain }) : `+${g.lastGain}`}
            </T>
          </PopIn>
        )}

        {g.status !== 'playing' && (
          <View style={bs.overlay}>
            {g.status === 'over' && newBest && <Confetti count={22} spread={140} />}
            <View style={bs.overlayCard}>
              <Icon name={g.status === 'over' ? 'trophy' : g.status === 'paused' ? 'pause' : 'grid'} size={30} color={C.tealDeep} />
              <T variant="h3" center>
                {g.status === 'over' ? t('wait.gameOver', { n: g.score }) : g.status === 'paused' ? t('wait.paused') : t('wait.game')}
              </T>
              {g.status === 'over' && newBest && (
                <T bold color={C.tealDeep} center>
                  {t('wait.newBest')}
                </T>
              )}
              {g.status === 'idle' && (
                <T center color={C.mutedText} style={{ maxWidth: 240 }}>
                  {t('wait.gameHint')}
                </T>
              )}
              <Button
                title={g.status === 'over' ? t('wait.playAgain') : g.status === 'paused' ? t('wait.resume') : t('wait.play')}
                icon="play"
                small
                onPress={g.status === 'paused' ? () => dispatch({ type: 'resume' }) : start}
                disabled={!enabled}
                style={{ marginTop: 8, alignSelf: 'center' }}
              />
            </View>
          </View>
        )}
      </View>

      {/* Controls: left / right (hold to keep moving) and Drop to place the block now. */}
      <Row gap={10} style={{ marginTop: 12 }}>
        <HoldButton icon="chevron-back" label={t('wait.left')} onStep={() => dispatch({ type: 'move', dx: -1 })} disabled={!playing} resetKey={g.lockKey} />
        <Pressable
          disabled={!playing}
          onPress={() => dispatch({ type: 'drop' })}
          accessibilityRole="button"
          accessibilityLabel={t('wait.drop')}
          style={({ pressed }) => [bs.drop, pressed && { transform: [{ scale: 0.97 }] }, !playing && { opacity: 0.4 }]}
        >
          <Icon name="arrow-down" size={22} color={C.white} />
          <T bold color={C.white}>
            {t('wait.drop')}
          </T>
        </Pressable>
        <HoldButton icon="chevron-forward" label={t('wait.right')} onStep={() => dispatch({ type: 'move', dx: 1 })} disabled={!playing} resetKey={g.lockKey} />
      </Row>
      {g.status === 'playing' && (
        <T variant="small" center style={{ marginTop: 8 }}>
          {t('wait.blockHow')}
        </T>
      )}
    </Card>
  );
}

const bs = StyleSheet.create({
  boardWrap: { borderRadius: R.md, backgroundColor: C.navy900, padding: GAP / 2, overflow: 'hidden' },
  slot: { position: 'absolute', borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.06)' },
  block: { borderRadius: 4, borderTopWidth: 2, borderTopColor: 'rgba(255,255,255,0.35)', borderBottomWidth: 2, borderBottomColor: 'rgba(0,0,0,0.2)' },
  ghost: { borderRadius: 4, borderWidth: 1.5 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(7,29,41,0.55)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  overlayCard: { backgroundColor: C.white, borderRadius: R.md, paddingVertical: 16, paddingHorizontal: 18, alignItems: 'center', gap: 4, ...SHADOW.card },
  burst: { position: 'absolute', alignSelf: 'center', top: '40%', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, backgroundColor: C.tealDeep, ...SHADOW.glow },
  nextBox: { minWidth: 44, height: 34, paddingHorizontal: 6, borderRadius: 8, backgroundColor: C.mint, borderWidth: 1, borderColor: '#DDF1ED', alignItems: 'center', justifyContent: 'center' },
  pauseBtn: { width: 34, height: 34, marginLeft: 10, borderRadius: 10, borderWidth: 1.5, borderColor: C.tealDeep, alignItems: 'center', justifyContent: 'center' },
  ctrl: { width: BIG_TARGET + 8, height: BIG_TARGET, borderRadius: 16, borderWidth: 1.5, borderColor: C.tealDeep, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  drop: { flex: 1, height: BIG_TARGET, borderRadius: 16, backgroundColor: C.tealDeep, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', ...SHADOW.soft },
});
