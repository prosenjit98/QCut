import { useKeepAwake } from '@sayem314/react-native-keep-awake';
import { businessDateFor, hoursForBusinessDate, OWNER_REMOVAL_REASONS, type BoardEntryRow, type HoursRange, type OwnerBoardView, type OwnerRemovalReason, type OwnerSalonView } from '@qcut/shared';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyChairScene, FadeIn, HaircutScene, PopOnChange } from '@/components/Motion';
import { toast } from '@/components/Toast';
import { Badge, Banner, Button, Card, Chip, ErrorView, Icon, Input, Loading, Row, Sheet, Stepper, T } from '@/components/ui';
import { setBoardMode, useBoard, useCommands } from '@/lib/board';
import { clock, dateShort, inLine, mmss } from '@/lib/format';
import { useApi, useClientConfig, useNow } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { useOwnerSalon, usePinToken, verifyPin } from '@/lib/owner';
import type { DaySummary } from '@/lib/types';
import { BIG_TARGET, C, R, SHADOW, TAB_BAR_SPACE } from '@/lib/theme';

/** Owner Queue tab. */
export default function QueueTab() {
  return <Console boardMode={false} />;
}

/** Board mode (QUE-01): counter tablet, screen kept on, bigger type, two panes when wide. */
export function BoardMode() {
  useKeepAwake();
  useEffect(() => {
    setBoardMode(true);
    return () => setBoardMode(false);
  }, []);
  return <Console boardMode />;
}

type Sheets =
  | { kind: 'entry'; row: BoardEntryRow }
  | { kind: 'walkIn' }
  | { kind: 'break' }
  | { kind: 'close' }
  | { kind: 'chairs' }
  | { kind: 'remove'; row: BoardEntryRow }
  | { kind: 'start'; row: BoardEntryRow }
  | null;

/**
 * QUE-01..08 queue console, built one-handed for an owner who is cutting hair: ≥ 56 dp targets, icon-first labels,
 * no typing for any action, the walk-in button in the thumb zone. Every command goes to the server (online-only,
 * L5); the board shown is always the server's `ownerBoardView` (no client-side queue rules).
 */
function Console({ boardMode }: { boardMode: boolean }) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Shared salon query: refetches on focus / foreground and polls while SUBMITTED (verification status, QA bug c).
  const salon = useOwnerSalon();
  const salonId = salon.data?.id;
  const { q, board, cachedAt, online, offlineAt, skew } = useBoard(salonId);
  const { run, pending } = useCommands();
  const cfg = useClientConfig(salonId);
  const now = useNow(1000) + skew.current;
  const [sheet, setSheet] = useState<Sheets>(null);
  const [showDone, setShowDone] = useState(false);
  const wide = width >= 720;
  const disabled = !online;
  const services = useMemo(() => new Map((salon.data?.services ?? []).map((s) => [s.id, s.name])), [salon.data?.services]);

  if (!board) {
    if (q.isLoading || salon.isLoading) return <Shell boardMode={boardMode} title={salon.data?.name}><Loading /></Shell>;
    if ((q.error || salon.error) && online) return <Shell boardMode={boardMode} title={salon.data?.name}><ErrorView error={q.error ?? salon.error} onRetry={() => (q.refetch(), salon.refetch())} /></Shell>;
    return (
      <Shell boardMode={boardMode} title={salon.data?.name} banner={!online ? <Banner tone="bad" icon="cloud-offline-outline" text={t('owner.offline')} /> : undefined}>
        <OpenPanel salon={salon.data ?? null} disabled={disabled} run={run} pending={pending} />
      </Shell>
    );
  }

  const b = board;
  const free = b.chairs.filter((c) => c.active && c.state === 'FREE');
  const undo = b.undos.filter((u) => u.expiresAt > now).at(-1) ?? null;
  const rowLabel = (r: BoardEntryRow) => r.label ?? t('queue.walkInLabel', { token: r.token });
  const ev = (r: BoardEntryRow) => ({ entryVersion: r.version });
  const closed = b.status === 'CLOSED';

  const statusText =
    b.status === 'CLOSING' ? t('console.closing') : b.status === 'CLOSED' ? t('console.closedDay') : b.breakUntil ? t('console.onBreak', { time: clock(b.breakUntil) }) : t('salonStatus.OPEN');

  const banners = (
    <>
      {!online && (
        <Banner
          tone="bad"
          icon="cloud-offline-outline"
          text={[t('owner.offline'), offlineAt ? t('console.offlineSince', { min: Math.max(0, Math.round((Date.now() - offlineAt) / 60_000)) }) : null, cachedAt ? t('console.readOnly', { time: clock(cachedAt) }) : null]
            .filter(Boolean)
            .join(' · ')}
        />
      )}
      {b.frozen && <Banner tone="bad" icon="pause-circle-outline" text={t('console.frozen')} />}
      {b.stale && <Banner tone="warn" icon="alert-circle" text={t('console.stale')} />}
      {!b.onlineJoins && b.status === 'OPEN' && <Banner tone="info" icon="globe-outline" text={t('console.onlineJoinsOff')} />}
      {!b.autoCall && b.status !== 'CLOSED' && <Banner tone="info" icon="hand-right-outline" text={t('console.callNextHint')} />}
    </>
  );

  // Chairs are FREE or BUSY only (PRD v0.5): a call never reserves a chair. Called people are listed in "Up next"
  // with their grace countdown and take whichever chair is free when they arrive (Start → lowest free chair).
  // Chairs in explicit rows (no flex-wrap): each row stretches its tiles to one height, so a free tile's scene can fill
  // the space next to a busy tile. Short last rows are padded with empty slots so every tile keeps the same width.
  const stripWidth = wide ? (width - 28 - 16) / 2 : width - 28;
  const cols = Math.max(1, Math.min(b.chairs.length, Math.floor((stripWidth + 10) / ((wide ? 200 : 150) + 10))));
  const tiles = b.chairs.map((c) => {
          // BUSY chairs: the entry is in `board.serving` (version, label, party, services, startedAt).
          const serving = c.active && c.state === 'BUSY';
          const row = serving && c.entryId ? b.serving.find((r) => r.id === c.entryId) ?? null : null;
          // A chair turning busy (or getting a new customer) pops with a teal ring; turning free, with a green one.
          return (
            <PopOnChange key={c.number} trigger={`${c.active}:${c.state}:${c.entryId ?? ''}`} ringColor={serving ? C.teal : C.ok} radius={R.card} style={{ flex: 1 }}>
            <View
              style={[
                { flexGrow: 1, borderRadius: R.card, padding: 12, gap: 6, borderWidth: 2, ...SHADOW.card },
                !c.active ? { backgroundColor: C.line, borderColor: C.line, opacity: 0.6 } : serving ? { backgroundColor: C.white, borderColor: C.tealDeep } : { backgroundColor: C.okSoft, borderColor: C.ok },
              ]}
            >
              <Row>
                <Icon name={serving ? 'cut' : 'checkmark-circle-outline'} size={20} color={C.text} />
                <T variant="h3" style={{ flex: 1 }}>
                  {t('chair.label', { chair: c.number })}
                </T>
                {/* "More" for the person in the chair sits in the header, so the busy tile stays short. */}
                {c.active && serving && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('console.more')}
                    disabled={disabled || !row}
                    onPress={() => row && setSheet({ kind: 'entry', row })}
                    hitSlop={8}
                    style={({ pressed }) => ({
                      width: 40,
                      height: 32,
                      marginVertical: -4,
                      borderRadius: 12,
                      borderWidth: 1.5,
                      borderColor: C.tealDeep,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: pressed ? C.tealSoft : C.white,
                      opacity: disabled || !row ? 0.4 : 1,
                    })}
                  >
                    <Icon name="ellipsis-horizontal" size={20} color={C.tealDeep} />
                  </Pressable>
                )}
              </Row>
              {!c.active ? (
                <T variant="small">{t('console.inactive')}</T>
              ) : serving ? (
                <>
                  <HaircutScene height={boardMode ? 130 : 88} style={{ marginVertical: 2 }} />
                  {/* Token and minutes in the chair share one line to keep the busy tile short. */}
                  <Row>
                    <T variant="h2" style={[{ flex: 1 }, boardMode ? { fontSize: 30, lineHeight: 38 } : null]}>
                      {t('console.busy', { token: c.token })}
                    </T>
                    {(row?.startedAt ?? c.since) != null && (
                      <Row gap={4}>
                        <Icon name="time-outline" size={16} color={C.muted} />
                        <T variant="small">{t('console.elapsed', { min: Math.max(0, Math.floor((now - (row?.startedAt ?? c.since)!) / 60_000)) })}</T>
                      </Row>
                    )}
                  </Row>
                  <T variant="small" bold color={C.text}>
                    {[
                      row ? rowLabel(row) : c.label,
                      (row?.partySize ?? c.partySize ?? 1) > 1 ? t('console.party', { n: row?.partySize ?? c.partySize ?? 1 }) : null,
                      b.privacyBoard || !row ? null : row.serviceIds.map((id) => services.get(id) ?? '').filter(Boolean).join(', '),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </T>
                  <Button
                    title={t('action.done')}
                    icon="checkmark-done"
                    big
                    disabled={disabled || closed}
                    loading={pending === `done:${c.entryId}`}
                    onPress={() => c.entryId && run(`done:${c.entryId}`, `/owner/queue/entries/${c.entryId}/done`, row ? ev(row) : {})}
                  />
                </>
              ) : (
                <>
                  <EmptyChairScene height={boardMode ? 130 : 88} style={{ marginVertical: 2, flexGrow: 1 }} />
                  <T variant="h2" color={C.okText}>
                    {t('chair.FREE')}
                  </T>
                  <T variant="small" color={C.okText}>
                    {t('console.readyNext')}
                  </T>
                  {!b.autoCall && b.status !== 'CLOSED' && b.openChairs > 0 && (
                    <Button title={t('action.callNext')} icon="megaphone-outline" big disabled={disabled || !!b.breakUntil} loading={pending === 'callNext'} onPress={() => run('callNext', '/owner/queue/call-next')} />
                  )}
                </>
              )}
            </View>
            </PopOnChange>
          );
        });
  const chairRows = Array.from({ length: Math.ceil(tiles.length / cols) }, (_, i) => tiles.slice(i * cols, i * cols + cols));
  const chairStrip = (
    <View style={{ gap: 10 }}>
      {chairRows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'stretch', gap: 10 }}>
          {row}
          {Array.from({ length: cols - row.length }, (_, k) => (
            <View key={`pad${k}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );

  const entryRow = (r: BoardEntryRow, section: 'waiting' | 'missed' | 'done', flush = false) => {
    const hideDetails = b.privacyBoard;
    const graceLeft = r.graceDeadline ? r.graceDeadline - now : r.graceRemainingMs;
    return (
      <Pressable
        key={r.id}
        onPress={() => setSheet({ kind: 'entry', row: r })}
        accessibilityRole="button"
        accessibilityLabel={t('console.actionsFor', { token: r.token })}
        style={({ pressed }) => [
          { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: BIG_TARGET + 8, backgroundColor: C.white, borderRadius: 14, marginBottom: flush ? 6 : 8, borderWidth: 1, borderColor: C.line },
          r.called && { borderColor: r.graceExpired ? C.bad : C.warn, borderWidth: 2 },
          pressed && { backgroundColor: C.mint },
        ]}
      >
        <View style={{ minWidth: 64, height: 56, borderRadius: 14, backgroundColor: section === 'missed' ? C.badSoft : C.tealSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
          <T variant="h2" style={{ fontVariant: ['tabular-nums'], ...(boardMode ? { fontSize: 28, lineHeight: 34 } : null) }}>
            #{r.token}
          </T>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Row wrap gap={6}>
            <T bold>{rowLabel(r)}</T>
            {r.partySize > 1 && <Badge text={t('console.party', { n: r.partySize })} tone="muted" icon="people-outline" />}
            <Badge text={r.source === 'APP' ? t('board.app') : t('action.walkIn')} tone="muted" icon={r.source === 'APP' ? 'phone-portrait-outline' : 'walk-outline'} />
          </Row>
          {!hideDetails && (r.serviceIds.length > 0 || r.note) && (
            <T variant="small">{[r.serviceIds.map((id) => services.get(id) ?? '').filter(Boolean).join(', '), r.note].filter(Boolean).join(' · ')}</T>
          )}
          <Row wrap gap={6}>
            {r.called && (
              <Badge
                text={`${t('console.called')} · ${r.graceExpired ? t('console.graceOver') : graceLeft != null ? mmss(graceLeft) : ''}`}
                tone={r.graceExpired ? 'bad' : 'warn'}
                icon="notifications"
              />
            )}
            {r.heldUntil != null && r.heldUntil > now && <Badge text={t('console.held')} tone="info" icon="pause-outline" />}
            {r.badges.imHereUnconfirmed && <Badge text={t('board.badge.imHereUnconfirmed')} tone="warn" icon="hand-left-outline" />}
            {r.badges.locationNotConfirmed && <Badge text={t('board.badge.locationNotConfirmed')} tone="info" icon="location-outline" />}
            {r.badges.missCount30d > 0 && <Badge text={t('board.badge.missCount', { count: r.badges.missCount30d })} tone="bad" icon="time-outline" />}
            {section === 'missed' && r.badges.backAfterMiss && !r.finalised && <Badge text={t('console.isBack')} tone="ok" icon="hand-left" />}
            {section === 'missed' && r.rejoinUntil != null && !r.finalised && <Badge text={t('console.rejoinUntil', { time: clock(r.rejoinUntil) })} tone="muted" icon="return-down-back" />}
            {section === 'missed' && r.finalised && <Badge text={t('console.finalised')} tone="muted" />}
            {section === 'done' && (
              <Badge
                text={t('console.ended', {
                  time: clock(r.endedAt),
                  what: r.state === 'REMOVED' && r.removalReason ? t(`removal.${r.removalReason}`) : t(`state.${r.state}`),
                })}
                tone={r.state === 'COMPLETED' ? 'ok' : 'muted'}
              />
            )}
          </Row>
        </View>
        <Icon name="ellipsis-vertical" size={22} color={C.muted} />
      </Pressable>
    );
  };

  const freeNos = free.map((c) => c.number);
  // A called person: Start (takes the lowest free chair), optionally on another free chair, or Not here.
  const calledCard = (r: BoardEntryRow) => (
    <View key={r.id} style={{ marginBottom: 10 }}>
      {entryRow(r, 'waiting', true)}
      <Row gap={8} wrap>
        <Button
          title={freeNos.length ? t('console.startChair', { chair: freeNos[0] }) : t('action.start')}
          icon="play"
          big
          disabled={disabled || closed || freeNos.length === 0}
          loading={pending === `start:${r.id}`}
          onPress={() => run(`start:${r.id}`, `/owner/queue/entries/${r.id}/start`, ev(r))}
          style={{ flexGrow: 1 }}
        />
        {freeNos.length > 1 && <Button title={t('console.otherChair')} tone="outline" disabled={disabled || closed} onPress={() => setSheet({ kind: 'start', row: r })} />}
        <Button title={t('action.notHere')} tone="danger" disabled={disabled || closed} loading={pending === `nothere:${r.id}`} onPress={() => run(`nothere:${r.id}`, `/owner/queue/entries/${r.id}/not-here`, ev(r))} />
      </Row>
    </View>
  );
  // A missed person: Back in line is a visible button (QA bug e), primary once they said they're back.
  const missedCard = (r: BoardEntryRow) =>
    !r.rejoinUsed && !r.finalised && b.status !== 'CLOSED' ? (
      <View key={r.id} style={{ marginBottom: 10 }}>
        {entryRow(r, 'missed', true)}
        <Button
          title={t('action.backInLine')}
          icon="return-down-back"
          tone={r.badges.backAfterMiss ? 'primary' : 'outline'}
          big={r.badges.backAfterMiss}
          disabled={disabled}
          loading={pending === `back:${r.id}`}
          onPress={() => run(`back:${r.id}`, `/owner/queue/entries/${r.id}/back-in-line`, ev(r))}
        />
      </View>
    ) : (
      entryRow(r, 'missed')
    );
  const calledIds = new Set(b.called.map((r) => r.id));
  const nextUp = b.upNext && !b.upNext.called ? b.upNext : null;
  const rest = b.waiting.filter((r) => !calledIds.has(r.id) && r.id !== nextUp?.id);

  const lists = (
    <View>
      {(b.called.length > 0 || nextUp) && (
        <View style={{ marginTop: 14 }}>
          <T variant="label" style={{ marginBottom: 6 }}>
            {t('board.upNext')}
          </T>
          {b.called.length > 0 && (
            <T variant="small" style={{ marginBottom: 6 }}>
              {t('console.upNextHint')}
            </T>
          )}
          {b.called.map(calledCard)}
          {nextUp && entryRow(nextUp, 'waiting')}
        </View>
      )}
      <Row style={{ marginTop: 14, marginBottom: 6 }}>
        <T variant="h3" style={{ flex: 1 }}>
          {t('console.waiting')} · {inLine(b.counters.inLine, b.counters.people)}
        </T>
      </Row>
      {rest.length === 0 && !nextUp && b.called.length === 0 ? <T color={C.mutedText}>{t('console.noOne')}</T> : rest.map((r) => entryRow(r, 'waiting'))}
      {b.missed.length > 0 && (
        <>
          <T variant="h3" style={{ marginTop: 14, marginBottom: 6 }}>
            {t('console.missed')}
          </T>
          {b.missed.map(missedCard)}
        </>
      )}
      <Pressable onPress={() => setShowDone(!showDone)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, minHeight: BIG_TARGET }} accessibilityRole="button" accessibilityState={{ expanded: showDone }}>
        <Icon name={showDone ? 'chevron-down' : 'chevron-forward'} size={20} color={C.text} />
        <T variant="h3">
          {t('board.doneRemoved')} ({b.doneRemoved.length})
        </T>
      </Pressable>
      {showDone && b.doneRemoved.map((r) => entryRow(r, 'done'))}
    </View>
  );

  const header = (
    <View style={{ backgroundColor: C.navy950, paddingTop: insets.top + 8, paddingHorizontal: 14, paddingBottom: 12, gap: 6 }}>
      <Row>
        <View style={{ flex: 1 }}>
          <T variant="h3" color={C.white} numberOfLines={1}>
            {salon.data?.name ?? ''}
          </T>
          <T variant="small" color={C.onDarkMuted}>
            {dateShort(b.businessDate)} · {clock(now)} · {statusText}
          </T>
        </View>
        {boardMode ? (
          <HeaderBtn icon="contract-outline" label={t('console.exitBoard')} onPress={() => router.back()} />
        ) : (
          <HeaderBtn icon="tablet-landscape-outline" label={t('console.boardMode')} onPress={() => router.push('/o/board')} />
        )}
      </Row>
      <T variant="small" bold color={C.white}>
        {t('board.counters', b.counters)}
      </T>
      {!closed && (
        <Row wrap gap={8}>
          <HeaderBtn icon={b.breakUntil ? 'play-circle-outline' : 'cafe-outline'} label={b.breakUntil ? t('action.endBreak') : t('action.break')} disabled={disabled} onPress={() => (b.breakUntil ? run('endBreak', '/owner/queue/break', {}, { method: 'DELETE' }) : setSheet({ kind: 'break' }))} />
          {b.status === 'OPEN' && (
            <HeaderBtn
              icon={b.onlineJoins ? 'globe-outline' : 'globe'}
              label={b.onlineJoins ? t('action.stopOnlineJoins') : t('console.onlineJoins')}
              disabled={disabled}
              onPress={() => run('joins', '/owner/queue/online-joins', { enabled: !b.onlineJoins }, { method: 'PUT' })}
            />
          )}
          <HeaderBtn icon="grid-outline" label={t('console.chairs', { n: b.activeChairs })} disabled={disabled} onPress={() => setSheet({ kind: 'chairs' })} />
          <HeaderBtn icon="lock-closed-outline" label={t('console.closeTitle')} disabled={disabled} onPress={() => setSheet({ kind: 'close' })} />
        </Row>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {header}
      {banners}
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: (boardMode ? 120 : TAB_BAR_SPACE + 90) + insets.bottom }}>
        {closed ? (
          <ClosedPanel board={b} disabled={disabled} run={run} pending={pending} />
        ) : wide ? (
          <Row style={{ alignItems: 'flex-start' }} gap={16}>
            <View style={{ flex: 1 }}>{chairStrip}</View>
            <View style={{ flex: 1 }}>{lists}</View>
          </Row>
        ) : (
          <>
            {chairStrip}
            {lists}
          </>
        )}
      </ScrollView>

      {/* Thumb zone: undo snackbar + walk-in */}
      <View style={{ position: 'absolute', left: 12, right: 12, bottom: (boardMode ? 12 : TAB_BAR_SPACE - 8) + insets.bottom, gap: 8 }}>
        {undo && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.navy900, borderRadius: 16, padding: 10, paddingLeft: 16, ...SHADOW.raised }}>
            <T bold color={C.white} style={{ flex: 1 }}>
              {t('console.undoIn', { action: t(`console.undoKind.${undo.kind}`), token: undo.token })} · {Math.max(0, Math.ceil((undo.expiresAt - now) / 1000))}s
            </T>
            <Button title={t('action.undo')} icon="arrow-undo" tone="soft" disabled={disabled} loading={pending === 'undo'} onPress={() => run('undo', '/owner/queue/undo', { undoId: undo.id })} />
          </View>
        )}
        {b.status === 'OPEN' && (
          <Row gap={8}>
            <Button
              title={t('action.walkIn')}
              icon="person-add"
              big
              disabled={disabled}
              loading={pending === 'walkIn'}
              style={{ flex: 1, ...SHADOW.raised }}
              onPress={async () => {
                const r = await run('walkIn', '/owner/queue/walk-ins', { partySize: 1 });
                if (r?.created) toast(t('console.walkInAdded', { token: r.created.token }), 'ok', 'person-add');
              }}
            />
            <Button title={t('console.walkInWithName')} icon="create-outline" tone="outline" disabled={disabled} onPress={() => setSheet({ kind: 'walkIn' })} style={{ minHeight: BIG_TARGET + 8 }} />
          </Row>
        )}
      </View>

      <EntrySheet sheet={sheet} setSheet={setSheet} board={b} free={free.map((c) => c.number)} disabled={disabled} run={run} pending={pending} services={services} />
      <WalkInSheet visible={sheet?.kind === 'walkIn'} onClose={() => setSheet(null)} run={run} pending={pending} maxName={cfg['queue.walk_in_name_max_chars']} partyMax={cfg['queue.party_size_max']} />
      <BreakSheet visible={sheet?.kind === 'break'} onClose={() => setSheet(null)} run={run} now={now} />
      <ChairsSheet visible={sheet?.kind === 'chairs'} onClose={() => setSheet(null)} run={run} board={b} />
      <CloseSheet visible={sheet?.kind === 'close'} onClose={() => setSheet(null)} run={run} board={b} />
    </View>
  );
}

function HeaderBtn({ icon, label, onPress, disabled }: { icon: string; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
        disabled && { opacity: 0.4 },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Icon name={icon as never} size={18} color={C.white} />
      <T variant="small" bold color={C.white}>
        {label}
      </T>
    </Pressable>
  );
}

function Shell({ boardMode, title, children, banner }: { boardMode: boolean; title?: string; children: React.ReactNode; banner?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ backgroundColor: C.navy950, paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 12 }}>
        <Row>
          <T variant="h2" color={C.white} style={{ flex: 1 }}>
            {title ?? t('tab.ownerQueue')}
          </T>
          {boardMode && <HeaderBtn icon="contract-outline" label={t('console.exitBoard')} onPress={() => router.back()} />}
        </Row>
      </View>
      {banner}
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: TAB_BAR_SPACE + insets.bottom }}>{children}</ScrollView>
    </View>
  );
}

type Run = ReturnType<typeof useCommands>['run'];

/** QUE-01 Open with "chairs working today"; warns when the hours say the salon is closed today. */
function OpenPanel({ salon, disabled, run, pending }: { salon: OwnerSalonView | null; disabled: boolean; run: Run; pending: string | null }) {
  const { t } = useI18n();
  const cfg = useClientConfig(salon?.id);
  const [chairs, setChairs] = useState(salon?.chairsTotal ?? 1);
  useEffect(() => {
    if (salon) setChairs(salon.chairsTotal);
  }, [salon]);
  if (!salon) return <Loading />;
  const bd = businessDateFor(Date.now(), cfg['queue.day_cutover']);
  const closedToday = salon.closedToday || (salon.hours.length > 0 && hoursForBusinessDate(salon.hours as HoursRange[], bd).length === 0);
  return (
    <Card>
      <T variant="h2" style={{ marginBottom: 12 }}>
        {t('console.notOpen')}
      </T>
      <Stepper label={t('console.chairsToday')} value={chairs} min={1} max={salon.chairsTotal} onChange={setChairs} />
      {closedToday && <Banner tone="warn" icon="moon-outline" text={t('console.closedTodayWarn')} />}
      <Button title={t('action.openQueue')} icon="play" big disabled={disabled} loading={pending === 'open'} onPress={() => run('open', '/owner/queue/open', { activeChairs: chairs })} style={{ marginTop: 12 }} />
      {salon.status !== 'VERIFIED' && (
        <T variant="small" style={{ marginTop: 10 }}>
          {t('owner.unlistedNote')}
        </T>
      )}
    </Card>
  );
}

/** QUE-07 day summary and same-business-day Reopen. */
function ClosedPanel({ board, disabled, run, pending }: { board: OwnerBoardView; disabled: boolean; run: Run; pending: string | null }) {
  const { t } = useI18n();
  // GET /owner/queue returns today's CLOSED day with its `summary`; fetch it only if a socket board lacked it.
  const fetched = useApi<DaySummary>(['daySummary', board.businessDate], board.summary ? null : `/owner/queue/summary?date=${board.businessDate}`);
  const sum = { data: board.summary ?? fetched.data };
  return (
    <Card>
      <T variant="h2">{t('console.closedDay')}</T>
      {sum.data && (
        <T style={{ marginTop: 8 }}>
          {t('console.summary', { completed: sum.data.completed, app: sum.data.completedApp, walkIn: sum.data.completedWalkIn, missed: sum.data.missed, removed: sum.data.removed })}
        </T>
      )}
      <T variant="small" style={{ marginTop: 10 }}>
        {t('console.reopenHint')}
      </T>
      <Button title={t('action.reopen')} icon="refresh" big disabled={disabled} loading={pending === 'reopen'} onPress={() => run('reopen', '/owner/queue/reopen', {})} style={{ marginTop: 10 }} />
    </Card>
  );
}

/** One-tap actions for an entry (QUE-03), offered by state; the server decides what's allowed. */
function EntrySheet({
  sheet,
  setSheet,
  board,
  free,
  disabled,
  run,
  pending,
  services,
}: {
  sheet: Sheets;
  setSheet: (s: Sheets) => void;
  board: OwnerBoardView;
  free: number[];
  disabled: boolean;
  run: Run;
  pending: string | null;
  services: Map<string, string>;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<OwnerRemovalReason>('OTHER');
  if (!sheet || (sheet.kind !== 'entry' && sheet.kind !== 'remove' && sheet.kind !== 'start')) return null;
  const r = sheet.row;
  const close = () => setSheet(null);
  const go = async (key: string, path: string, body: Record<string, unknown> = {}) => {
    const res = await run(`${key}:${r.id}`, `/owner/queue/entries/${r.id}/${path}`, { entryVersion: r.version, ...body });
    if (res) close();
  };
  const label = r.label ?? t('queue.walkInLabel', { token: r.token });
  const inLine = r.state === 'WAITING' || r.state === 'NEAR';
  const needsConfirm = r.source === 'APP' && inLine && r.arrival !== 'VERIFIED' && r.arrival !== 'OWNER_CONFIRMED' && (r.badges.imHereUnconfirmed || r.badges.locationNotConfirmed);
  const A = (p: { title: string; icon: string; onPress: () => void; tone?: 'primary' | 'outline' | 'danger'; k: string }) => (
    <Button key={p.k} title={p.title} icon={p.icon as never} big tone={p.tone ?? 'outline'} disabled={disabled} loading={pending === `${p.k}:${r.id}`} onPress={p.onPress} style={{ marginBottom: 10 }} />
  );

  if (sheet.kind === 'remove') {
    return (
      <Sheet visible onClose={close} title={`${t('action.remove')} · #${r.token}`}>
        <T variant="label" style={{ marginBottom: 8 }}>
          {t('console.remove.reason')}
        </T>
        <Row wrap style={{ marginBottom: 14 }}>
          {OWNER_REMOVAL_REASONS.map((x) => (
            <Chip key={x} label={t(`removal.${x}`)} active={reason === x} onPress={() => setReason(x)} />
          ))}
        </Row>
        {A({ k: 'remove', title: t('action.remove'), icon: 'remove-circle-outline', tone: 'danger', onPress: () => go('remove', 'remove', { reason }) })}
      </Sheet>
    );
  }
  if (sheet.kind === 'start') {
    return (
      <Sheet visible onClose={close} title={t('console.startOn')}>
        <Row wrap>
          {free.map((n) => (
            <Button key={n} title={t('chair.label', { chair: n })} icon="play" big onPress={() => go('start', 'start', { chairNo: n })} style={{ flexGrow: 1 }} />
          ))}
        </Row>
      </Sheet>
    );
  }

  const actions: React.ReactNode[] = [];
  if (inLine) {
    actions.push(
      A({
        k: 'start',
        title: free.length ? t('console.startChair', { chair: free[0] }) : t('action.start'),
        icon: 'play',
        tone: 'primary',
        // Default: the lowest-numbered free chair (BR-07); "Other chair" lets the owner pick when several are free.
        onPress: () => go('start', 'start'),
      }),
    );
    if (free.length > 1) actions.push(A({ k: 'startOn', title: t('console.otherChair'), icon: 'grid-outline', onPress: () => setSheet({ kind: 'start', row: r }) }));
    if (r.called) actions.push(A({ k: 'nothere', title: t('action.notHere'), icon: 'close-circle-outline', tone: 'danger', onPress: () => go('nothere', 'not-here') }));
    if (needsConfirm) actions.push(A({ k: 'confirm', title: t('action.confirmArrival'), icon: 'checkmark-circle-outline', onPress: () => go('confirm', 'confirm-arrival') }));
    if (r.source === 'APP' && r.canNudge) actions.push(A({ k: 'nudge', title: t('action.nudge'), icon: 'notifications-outline', onPress: () => go('nudge', 'nudge') }));
    actions.push(A({ k: 'remove', title: t('action.remove'), icon: 'remove-circle-outline', tone: 'danger', onPress: () => setSheet({ kind: 'remove', row: r }) }));
  } else if (r.state === 'SERVING') {
    actions.push(A({ k: 'done', title: t('action.done'), icon: 'checkmark-done', tone: 'primary', onPress: () => go('done', 'done') }));
    actions.push(A({ k: 'return', title: t('action.returnToLine'), icon: 'return-up-back', onPress: () => go('return', 'return-to-line') }));
    actions.push(A({ k: 'walkedout', title: t('action.walkedOut'), icon: 'exit-outline', tone: 'danger', onPress: () => go('walkedout', 'walked-out') }));
  } else if (r.state === 'MISSED') {
    if (!r.rejoinUsed && !r.finalised) actions.push(A({ k: 'back', title: t('action.backInLine'), icon: 'return-down-back', tone: 'primary', onPress: () => go('back', 'back-in-line') }));
    actions.push(A({ k: 'recall', title: t('action.recallNow'), icon: 'megaphone-outline', onPress: () => go('recall', 'recall') }));
    if (!r.finalised) actions.push(A({ k: 'remove', title: t('action.remove'), icon: 'remove-circle-outline', tone: 'danger', onPress: () => setSheet({ kind: 'remove', row: r }) }));
  } else if (r.canRestore) {
    actions.push(A({ k: 'restore', title: t('action.restore'), icon: 'arrow-undo-outline', tone: 'primary', onPress: () => go('restore', 'restore') }));
  }

  return (
    <Sheet visible onClose={close} title={`#${r.token} · ${label}`}>
      {(r.serviceIds.length > 0 || r.note) && (
        <T style={{ marginBottom: 10 }}>{[r.serviceIds.map((id) => services.get(id) ?? '').filter(Boolean).join(', '), r.note].filter(Boolean).join(' · ')}</T>
      )}
      {r.joinedAt > 0 && (
        <T variant="small" style={{ marginBottom: 10 }}>
          {t('console.joined', { time: clock(r.joinedAt) })}
        </T>
      )}
      {actions.length ? actions : <T color={C.mutedText}>{t(`state.${r.state}`)}</T>}
    </Sheet>
  );
}

/** QUE-04 walk-in with an optional first name (≤ 20) and party size; allowed while Open, including on break. */
function WalkInSheet({ visible, onClose, run, pending, maxName, partyMax }: { visible: boolean; onClose: () => void; run: Run; pending: string | null; maxName: number; partyMax: number }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [party, setParty] = useState(1);
  const add = async () => {
    const r = await run('walkInNamed', '/owner/queue/walk-ins', { name: name.trim() || undefined, partySize: party });
    if (r) {
      if (r.created) toast(t('console.walkInAdded', { token: r.created.token }), 'ok', 'person-add');
      setName('');
      setParty(1);
      onClose();
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('console.walkInWithName')}>
      <Input label={t('console.walkInName')} value={name} onChangeText={(v) => setName(v.slice(0, maxName))} maxLength={maxName} autoCapitalize="words" returnKeyType="done" onSubmitEditing={add} />
      {partyMax > 1 && (
        <Row wrap style={{ marginBottom: 14 }}>
          {Array.from({ length: partyMax }, (_, i) => i + 1).map((n) => (
            <Chip key={n} label={t('console.party', { n })} active={party === n} onPress={() => setParty(n)} icon="people-outline" />
          ))}
        </Row>
      )}
      <Button title={t('console.addWalkIn')} icon="person-add" big loading={pending === 'walkInNamed'} onPress={add} />
    </Sheet>
  );
}

/** QUE-06 Break until HH:MM (presets, no typing). */
function BreakSheet({ visible, onClose, run, now }: { visible: boolean; onClose: () => void; run: Run; now: number }) {
  const { t } = useI18n();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('console.breakTitle')}>
      <T variant="small" style={{ marginBottom: 12 }}>
        {t('console.breakHint')}
      </T>
      <Row wrap>
        {[10, 15, 30, 45, 60, 90].map((m) => {
          const until = Math.ceil((now + m * 60_000) / 60_000) * 60_000;
          return <Button key={m} title={t('console.breakUntil', { time: clock(until) })} tone="outline" onPress={async () => (await run('break', '/owner/queue/break', { until })) && onClose()} style={{ flexGrow: 1 }} />;
        })}
      </Row>
    </Sheet>
  );
}

/** BR-04 chairs working now (stable physical numbers; the server refuses fewer than the busy ones). */
function ChairsSheet({ visible, onClose, run, board }: { visible: boolean; onClose: () => void; run: Run; board: OwnerBoardView }) {
  const { t } = useI18n();
  const [n, setN] = useState(board.activeChairs);
  useEffect(() => setN(board.activeChairs), [board.activeChairs, visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('console.setChairs')}>
      <Stepper value={n} min={1} max={board.chairsTotal} onChange={setN} />
      <Button title={t('common.save')} big disabled={n === board.activeChairs} onPress={async () => (await run('chairs', '/owner/queue/chairs', { count: n }, { method: 'PUT' })) && onClose()} />
    </Sheet>
  );
}

/** QUE-07 Close: "Serve remaining, then close" or "Close now" (PIN). The confirmation names app customers on the way (A13). */
function CloseSheet({ visible, onClose, run, board }: { visible: boolean; onClose: () => void; run: Run; board: OwnerBoardView }) {
  const { t } = useI18n();
  const pinToken = usePinToken();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const sum = useApi<DaySummary>(['daySummary', board.businessDate], visible ? `/owner/queue/summary?date=${board.businessDate}` : null);
  const onTheWay = sum.data?.appOnTheWay ?? [];
  const closeNow = async () => {
    setBusy(true);
    try {
      const token = pinToken ?? (pin.length === 4 ? await verifyPin(pin).catch(() => null) : null);
      if (!token) {
        toast(t('error.PIN_INVALID'), 'bad', 'lock-closed');
        return;
      }
      if (await run('closeNow', '/owner/queue/close', { mode: 'NOW', pinToken: token }, { pinToken: token })) onClose();
    } finally {
      setBusy(false);
      setPin('');
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('console.closeTitle')}>
      {onTheWay.length > 0 && <Banner tone="warn" icon="walk-outline" text={t('board.closeConfirm', { tokens: onTheWay.map((x) => `#${x}`).join(', ') })} />}
      {board.status === 'OPEN' && (
        <View style={{ marginVertical: 10 }}>
          <T variant="small" style={{ marginBottom: 6 }}>
            {t('console.serveRemainingHint')}
          </T>
          <Button title={t('action.serveRemaining')} icon="hourglass-outline" big tone="outline" onPress={async () => (await run('serveRemaining', '/owner/queue/close', { mode: 'SERVE_REMAINING' })) && onClose()} />
        </View>
      )}
      <T variant="small" style={{ marginVertical: 6 }}>
        {t('console.closeNowHint')}
      </T>
      {!pinToken && (
        <Input label={t('pin.enter')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" secureTextEntry maxLength={4} />
      )}
      <Button title={t('action.closeNow')} icon="lock-closed" big tone="danger" loading={busy} disabled={!pinToken && pin.length !== 4} onPress={closeNow} />
    </Sheet>
  );
}
