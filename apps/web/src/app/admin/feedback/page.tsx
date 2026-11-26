'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Card, Checkbox, Chip, ConfirmDialog, Empty, Field, Input, PageHeader, Pagination, QueryState, Select, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { dtFull, titleCase } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import type { AdminFeedbackItem, AdminFeedbackList } from '@/lib/types';

/**
 * ADM-06 feedback moderation: filter low or reported ratings, hide a comment (the rating stays), or exclude a
 * rating as fraud with a reason (the average recalculates without it, BR-21).
 */
function FeedbackInner() {
  const sp = useSearchParams();
  const [salonId, setSalonId] = useState(sp.get('salonId') ?? '');
  const [maxRating, setMaxRating] = useState(sp.get('maxRating') ?? '');
  const [reported, setReported] = useState(sp.get('reported') === 'true');
  const [page, setPage] = useState(1);
  const [hide, setHide] = useState<AdminFeedbackItem | null>(null);
  const [exclude, setExclude] = useState<AdminFeedbackItem | null>(null);

  const list = useApi<AdminFeedbackList>(['feedback', 'list'], '/admin/feedback', {
    query: { salonId: salonId.trim() || undefined, maxRating: maxRating || undefined, reported: reported ? 'true' : undefined, page, pageSize: 25 },
  });
  const hideRun = useAction((v: { id: string; note: string }) => api<AdminFeedbackItem>(`/admin/feedback/${v.id}/hide-comment`, { body: { note: v.note } }), {
    invalidate: [['feedback']],
    success: 'Comment hidden. The rating still counts.',
    silentError: true,
  });
  const excludeRun = useAction((v: { id: string; reason: string }) => api<AdminFeedbackItem>(`/admin/feedback/${v.id}/exclude`, { body: { reason: v.reason } }), {
    invalidate: [['feedback'], ['salon']],
    success: 'Rating excluded. The salon average was recalculated.',
    silentError: true,
  });
  const filtered = !!(salonId || maxRating || reported);

  return (
    <>
      <PageHeader eyebrow="ADM-06" title="Feedback moderation" subtitle="Customers' ratings and comments. Owners only ever see a date, never a name." />
      <Card>
        <div className="mb-5 flex flex-wrap items-end gap-4">
          <Field label="Rating at most">
            <Select
              className="w-40"
              value={maxRating}
              onChange={(e) => {
                setMaxRating(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Any rating</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} ★ or lower
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Salon id">
            <Input
              className="w-64 font-mono"
              value={salonId}
              onChange={(e) => {
                setSalonId(e.target.value);
                setPage(1);
              }}
              placeholder="Any salon"
            />
          </Field>
          <div className="pb-2.5">
            <Checkbox
              checked={reported}
              onChange={(v) => {
                setReported(v);
                setPage(1);
              }}
              label="Reported by the owner only"
            />
          </div>
        </div>
        <QueryState q={list}>
          {(d) => (
            <>
              <Table
                rows={d.items}
                rowKey={(r) => r.id}
                empty={<Empty title={filtered ? 'Nothing matches' : 'No feedback yet'} text={filtered ? 'Try clearing the filters.' : 'Ratings appear after completed app visits.'} icon="star" />}
                cols={[
                  { h: 'When', c: (r) => <span className="whitespace-nowrap">{dtFull(r.createdAt)}</span> },
                  {
                    h: 'Salon',
                    c: (r) => (
                      <Link href={`/admin/salons/${r.salonId}`} className="font-semibold text-teal-deep underline underline-offset-2">
                        {r.salonName}
                      </Link>
                    ),
                  },
                  {
                    h: 'Rating',
                    c: (r) => (
                      <span className={r.ratingExcluded ? 'text-muted line-through' : 'font-semibold'} aria-label={`${r.rating} of 5`}>
                        {'★'.repeat(r.rating)}
                        <span className="text-slate-300">{'★'.repeat(5 - r.rating)}</span>
                      </span>
                    ),
                  },
                  { h: 'Tags', c: (r) => <span className="text-xs">{r.tags.length ? r.tags.map(titleCase).join(', ') : '—'}</span> },
                  {
                    h: 'Comment',
                    className: 'max-w-sm',
                    c: (r) =>
                      r.comment === null ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <span className={r.commentHidden ? 'text-muted line-through' : ''}>
                          {r.comment}
                          {r.commentHidden && (
                            <>
                              {' '}
                              <Chip tone="muted">Hidden</Chip>
                            </>
                          )}
                        </span>
                      ),
                  },
                  {
                    h: 'Flags',
                    c: (r) => (
                      <span className="flex flex-wrap gap-1">
                        {r.reported && <Chip tone="warn">Reported</Chip>}
                        {r.ratingExcluded && <Chip tone="bad">Excluded</Chip>}
                      </span>
                    ),
                  },
                  {
                    h: '',
                    c: (r) => (
                      <span className="flex flex-col items-end gap-1.5">
                        {r.comment && !r.commentHidden && (
                          <Button size="sm" tone="outline" onClick={() => setHide(r)}>
                            Hide comment
                          </Button>
                        )}
                        {!r.ratingExcluded && (
                          <Button size="sm" tone="ghost" onClick={() => setExclude(r)}>
                            Exclude rating
                          </Button>
                        )}
                      </span>
                    ),
                  },
                ]}
              />
              <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
      <ConfirmDialog
        open={!!hide}
        onClose={() => setHide(null)}
        title="Hide this comment?"
        description={
          <>
            <span className="block rounded-xl bg-slate-50 p-3 italic text-navy-900">“{hide?.comment}”</span>
            <span className="mt-2 block">The comment is hidden from the owner; the rating still counts (BR-21).</span>
          </>
        }
        confirmLabel="Hide comment"
        onConfirm={(note) => hideRun.mutateAsync({ id: hide!.id, note })}
      />
      <ConfirmDialog
        open={!!exclude}
        onClose={() => setExclude(null)}
        title="Exclude this rating?"
        tone="danger"
        description="For fraud only. The rating is left out of the salon's average and count, which are recalculated."
        noteLabel="Reason (required, audited)"
        confirmLabel="Exclude rating"
        onConfirm={(reason) => excludeRun.mutateAsync({ id: exclude!.id, reason })}
      />
    </>
  );
}

export default function FeedbackPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <FeedbackInner />
    </Suspense>
  );
}
