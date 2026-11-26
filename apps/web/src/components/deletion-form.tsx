'use client';

import { normalizeIndianPhone } from '@qcut/shared';
import { useState } from 'react';
import { AuthAlert, AuthButton, AuthField, OtpField, TextLink } from './auth';
import { LEGAL_UI, type LegalLang } from '@/content/legal';
import { api, ApiError, describeError } from '@/lib/api';
import type { OtpSendResponse } from '@/lib/types';
import { Field, Textarea } from './ui';

/**
 * Google Play web account-deletion form (AUTH-04): phone → OTP (purpose DELETION_REQUEST) → request.
 * Public: no session is used. Errors are localised from the API error code (errorText via describeError).
 * An unknown number gets the same `{ ok: true }` as a deleted account, so the success copy is the same either way;
 * a blocked deletion is 409 DELETE_BLOCKED_SERVING / DELETE_BLOCKED_QUEUE_OPEN.
 */
export function DeletionForm({ lang }: { lang: LegalLang }) {
  const t = LEGAL_UI[lang].form;
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<OtpSendResponse | null>(null);
  const [normalized, setNormalized] = useState('');
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const errMsg = (e: unknown) => (e instanceof ApiError && e.code === 'NETWORK' ? t.networkError : describeError(e, lang));

  const sendCode = async () => {
    setError(null);
    const n = normalizeIndianPhone(phone);
    if (!n) {
      setError(t.phoneInvalid);
      return;
    }
    setBusy(true);
    try {
      const r = await api<OtpSendResponse>('/auth/otp/send', { body: { phone: n, purpose: 'DELETION_REQUEST' }, anonymous: true, headers: { 'accept-language': lang } });
      setNormalized(n);
      setChallenge(r);
      setCode('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return void sendCode();
    setError(null);
    setBusy(true);
    try {
      await api('/public/deletion-requests', {
        body: { challengeId: challenge.challengeId, code, ...(reason.trim() ? { reason: reason.trim().slice(0, 300) } : {}) },
        anonymous: true,
        headers: { 'accept-language': lang },
      });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'DELETE_BLOCKED_SERVING' || err.code === 'DELETE_BLOCKED_QUEUE_OPEN')) {
        // 409: only the verified holder of the number sees this. Start again with a new code later.
        setError(`${describeError(err, lang)} ${t.blockedRetry}`);
        setChallenge(null);
        setCode('');
      } else setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-10 rounded-[20px] border border-teal-100 bg-mint p-6 sm:p-7" aria-labelledby="del-form-h">
      <h2 id="del-form-h" className="!mt-0">
        {t.heading}
      </h2>
      {done ? (
        <div className="mt-4">
          <AuthAlert tone="success">
            <b>{t.doneTitle}</b>
            <div className="mt-1">{t.doneBody}</div>
          </AuthAlert>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="mt-3 max-w-md space-y-5">
          <p className="!mt-0">{t.intro}</p>
          {!challenge ? (
            <AuthField label={t.phoneLabel} hint={t.phoneHint} type="tel" inputMode="tel" icon="phone" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98300 12345" />
          ) : (
            <>
              <p className="!mt-0 text-sm">{t.codeSentTo.replace('{phone}', normalized)}</p>
              <OtpField value={code} onChange={setCode} label={t.codeLabel} />
              {challenge.devOtp && (
                <div className="flex items-center justify-between rounded-2xl border border-dashed border-amber-300 bg-chip-warn-bg px-4 py-2.5 text-xs text-chip-warn-fg">
                  <span>
                    {t.devCode}: {challenge.devOtp}
                  </span>
                  <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">dev only</span>
                </div>
              )}
              <Field label={t.reasonLabel} hint={t.reasonHint}>
                <Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            </>
          )}
          {error && <AuthAlert>{error}</AuthAlert>}
          <AuthButton type="submit" loading={busy} disabled={!!challenge && code.length !== 6}>
            {challenge ? t.submit : t.sendCode}
          </AuthButton>
          {challenge && (
            <div className="flex flex-wrap justify-between gap-3">
              <TextLink
                onClick={() => {
                  setChallenge(null);
                  setCode('');
                  setError(null);
                }}
              >
                {t.changeNumber}
              </TextLink>
              <TextLink onClick={() => void sendCode()} disabled={busy}>
                {t.resend}
              </TextLink>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
