'use client';

import { draftSalonCreateRequestSchema, normalizeIndianPhone, type SalonType } from '@qcut/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AreaSelect, SalonTypeSelect, issuesByField, useAgentAreas } from '@/components/agent-areas';
import { Button, Card, ErrorBox, Field, Input, Notice, PageHeader, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { DraftSalonView } from '@/lib/types';

/** ADM-04: create a draft salon for an owner's phone (POST /agent/drafts). */
export default function NewDraftPage() {
  const router = useRouter();
  const areas = useAgentAreas();
  const [f, setF] = useState({ ownerPhone: '', name: '', type: 'MALE' as SalonType, address: '', areaId: '', pinCode: '', chairsTotal: '2' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const phoneNorm = f.ownerPhone ? normalizeIndianPhone(f.ownerPhone) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const body = { ...f, chairsTotal: Number(f.chairsTotal) };
    const parsed = draftSalonCreateRequestSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(issuesByField(parsed.error.issues));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const d = await api<DraftSalonView>('/agent/drafts', { body: parsed.data });
      router.replace(`/agent/drafts/${d.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Field onboarding" title="New draft salon" subtitle="Fill in what the owner tells you. You'll capture the on-site pin and photos on the next screen." />
      <form onSubmit={submit} noValidate className="max-w-2xl space-y-5">
        <Card title="Owner" icon="phone">
          <Field label="Owner's mobile number" required error={errors.ownerPhone} hint={phoneNorm ? `Will be saved as ${phoneNorm}. The owner accepts the draft with an OTP on this phone.` : '10-digit Indian mobile number.'}>
            <Input type="tel" inputMode="tel" autoComplete="off" value={f.ownerPhone} onChange={(e) => set('ownerPhone', e.target.value)} placeholder="98300 12345" />
          </Field>
        </Card>
        <Card title="Salon" icon="store">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Salon name (as on the shop front)" required error={errors.name}>
                <Input value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
              </Field>
            </div>
            <Field label="Type" required error={errors.type}>
              <SalonTypeSelect value={f.type} onChange={(t) => set('type', t)} />
            </Field>
            <Field label="Chairs" required error={errors.chairsTotal} hint="1 to 20">
              <Input type="number" inputMode="numeric" min={1} max={20} value={f.chairsTotal} onChange={(e) => set('chairsTotal', e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Address" required error={errors.address} hint="Typed by hand; the on-site pin is what customers navigate to.">
                <Textarea rows={3} maxLength={300} value={f.address} onChange={(e) => set('address', e.target.value)} />
              </Field>
            </div>
            <Field label="Area" required error={errors.areaId}>
              <AreaSelect
                data={areas.data}
                value={f.areaId}
                onChange={(id) => {
                  const a = areas.data?.areas.find((x) => x.id === id);
                  setF((x) => ({ ...x, areaId: id, pinCode: a ? a.pinCode : x.pinCode }));
                }}
              />
            </Field>
            <Field label="PIN code" required error={errors.pinCode} hint="Filled from the area; change it if the shop's PIN differs.">
              <Input inputMode="numeric" maxLength={6} value={f.pinCode} onChange={(e) => set('pinCode', e.target.value.replace(/\D/g, ''))} />
            </Field>
          </div>
          {areas.error ? (
            <div className="mt-4">
              <ErrorBox error={areas.error} onRetry={() => areas.refetch()} />
            </div>
          ) : null}
        </Card>
        {error ? (
          error instanceof ApiError && error.code === 'SALON_TYPE_DISABLED' ? (
            <Notice tone="warn">QCut isn&apos;t taking this salon type right now. Check with operations before creating the draft.</Notice>
          ) : (
            <ErrorBox error={error} />
          )
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>
            Create draft
          </Button>
          <Button tone="ghost" onClick={() => router.push('/agent')} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    </>
  );
}
