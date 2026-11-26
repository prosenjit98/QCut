'use client';

import Link from 'next/link';
import { ButtonLink, Card, Chip, Empty, ErrorBox, Icon, PageHeader, Spinner, StatusChip } from '@/components/ui';
import { useAgentAreas } from '@/components/agent-areas';
import { dt, salonTypeLabel } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { DraftList } from '@/lib/types';

/** ADM-04: the agent's own draft salons only (GET /agent/drafts). */
export default function AgentDraftsPage() {
  const q = useApi<DraftList>(['agent', 'drafts'], '/agent/drafts');
  const areas = useAgentAreas();
  const areaName = (id: string) => areas.data?.areas.find((a) => a.id === id)?.name ?? '—';

  return (
    <>
      <PageHeader
        eyebrow="Field onboarding"
        title="My drafts"
        subtitle="Draft salons you created. Capture the pin at the shop front and add a shop-front photo; the owner then accepts on their own phone."
        actions={
          <ButtonLink href="/agent/new" tone="primary">
            <Icon name="plus" className="h-4 w-4" /> New draft salon
          </ButtonLink>
        }
      />
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.items.length ? (
        <Empty
          icon="clipboard"
          title="No drafts yet"
          text="Start a draft when you're at a salon that wants to join QCut."
          action={
            <ButtonLink href="/agent/new" tone="primary">
              New draft salon
            </ButtonLink>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[...q.data.items]
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((d) => {
              const pinned = d.lat !== null && d.lng !== null;
              const shopFront = d.photos.some((p) => p.isShopFront);
              return (
                <Link key={d.id} href={`/agent/drafts/${d.id}`} className="block rounded-[20px] focus-visible:outline-none">
                  <Card className="h-full transition hover:border-teal-brand">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-bold text-navy-900">{d.name}</div>
                        <div className="mt-0.5 text-xs text-muted">
                          <span className="font-mono">{d.code}</span> · {salonTypeLabel(d.type)}
                        </div>
                      </div>
                      <StatusChip status={d.status} />
                    </div>
                    <div className="mt-3 text-sm text-navy-900">{areaName(d.areaId)} · {d.pinCode}</div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {pinned ? (
                        <Chip tone="ok" icon="pin">
                          Pin ± {Math.round(d.pinAccuracyM ?? 0)} m
                        </Chip>
                      ) : (
                        <Chip tone="warn" icon="pin">
                          No pin yet
                        </Chip>
                      )}
                      <Chip tone={shopFront ? 'ok' : 'warn'} icon="camera">
                        {d.photos.length} photo{d.photos.length === 1 ? '' : 's'}
                        {shopFront ? '' : ' · no shop front'}
                      </Chip>
                      {d.acceptedAt ? (
                        <Chip tone="ok" icon="check">
                          Accepted {dt(d.acceptedAt)}
                        </Chip>
                      ) : (
                        <Chip tone="info">Waiting for owner</Chip>
                      )}
                    </div>
                    <div className="mt-3 text-xs text-muted">Created {dt(d.createdAt)}</div>
                  </Card>
                </Link>
              );
            })}
        </div>
      )}
    </>
  );
}
