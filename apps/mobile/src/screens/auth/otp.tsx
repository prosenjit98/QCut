import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { Wordmark } from '@/components/Brand';
import { Button, Card, Icon, IconBubble, Row, Screen, T } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { IS_DEV } from '@/lib/config';
import { useErrorText, useNow } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { C, R, S } from '@/lib/theme';

/** AUTH-02: 6-digit code, resend after 30 s, at most 4 sends per 15 min (server-enforced). */
export default function Otp() {
  const { t } = useI18n();
  const { flow, verifyOtp, sendOtp } = useAuth();
  const errText = useErrorText();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // DEVICE_LIMIT keeps the challenge alive: offer "sign out other phone" with the same code (AUTH-02).
  const [limitCode, setLimitCode] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(Date.now());
  const [focused, setFocused] = useState(true);
  const inputRef = useRef<TextInputInstance>(null);
  const now = useNow(1000);
  const c = flow.challenge;
  const wait = c ? Math.max(0, Math.ceil((sentAt + c.resendAfterSec * 1000 - now) / 1000)) : 0;

  useEffect(() => {
    if (!c) router.replace('/phone');
  }, [c]);

  const submit = async (v = code, revokeOthers = false) => {
    if (v.length !== 6) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await verifyOtp(v, revokeOthers);
      setLimitCode(null);
      if (r === 'NEEDS_SIGNUP') router.replace('/role');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DEVICE_LIMIT') {
        setLimitCode(v);
        setErr(`${errText(e)} ${t('auth.deviceLimit')}`);
      } else {
        setLimitCode(null);
        setErr(errText(e));
        setCode('');
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!flow.phone) return;
    setErr(null);
    try {
      await sendOtp(flow.phone);
      setSentAt(Date.now());
    } catch (e) {
      setErr(errText(e));
    }
  };

  if (!c) return null;
  const masked = `+91 ••••• ${flow.phone?.slice(-5) ?? ''}`;
  return (
    <Screen title={t('auth.otpTitle')} back>
      <View style={{ alignItems: 'center', marginTop: S.sm, marginBottom: S.xl }}>
        <Wordmark width={128} />
      </View>
      <Card style={{ padding: S.xl }}>
        <Row gap={12} style={{ marginBottom: S.lg }}>
          <IconBubble name={c.channel === 'WHATSAPP' ? 'logo-whatsapp' : 'chatbubble-ellipses-outline'} size={40} />
          <T style={{ flex: 1 }}>{c.channel === 'WHATSAPP' ? t('auth.otpSentWhatsApp', { phone: masked }) : t('auth.otpSentSms', { phone: masked })}</T>
        </Row>
        {IS_DEV && !!c.devOtp && (
          <View style={st.dev}>
            <Icon name="code-slash-outline" size={14} color={C.infoText} />
            <T variant="small" color={C.infoText}>
              {t('auth.devOtp', { code: c.devOtp })}
            </T>
          </View>
        )}
        {/* Six boxes over one hidden field: autofill (sms-otp / oneTimeCode) and paste still work. */}
        <Pressable onPress={() => inputRef.current?.focus()} accessible={false} style={{ marginBottom: err ? 6 : S.lg }}>
          <View style={st.boxes}>
            {Array.from({ length: 6 }, (_, i) => {
              const active = focused && (i === code.length || (i === 5 && code.length === 6));
              return (
                <View key={i} style={[st.box, !!code[i] && st.boxFilled, active && st.boxActive, !!err && st.boxError]}>
                  <T variant="h2" tabular style={{ fontSize: 24, lineHeight: 30 }}>
                    {code[i] ?? ''}
                  </T>
                </View>
              );
            })}
          </View>
          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={(v) => {
              const d = v.replace(/\D/g, '').slice(0, 6);
              setCode(d);
              if (d.length === 6) submit(d);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            keyboardType="number-pad"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            maxLength={6}
            autoFocus
            caretHidden
            accessibilityLabel={t('auth.otpTitle')}
            style={st.hidden}
          />
        </Pressable>
        {!!err && (
          <Row gap={6} style={{ marginBottom: S.lg, alignItems: 'flex-start' }}>
            <Icon name="alert-circle" size={15} color={C.bad} style={{ marginTop: 1 }} />
            <T variant="small" color={C.badText} style={{ flex: 1 }}>
              {err}
            </T>
          </Row>
        )}
        {limitCode ? (
          <Button title={t('auth.signOutOthers')} icon="phone-portrait-outline" onPress={() => submit(limitCode, true)} loading={busy} big />
        ) : (
          <Button title={t('auth.verify')} onPress={() => submit()} loading={busy} disabled={code.length !== 6} big />
        )}
        <Button
          title={wait > 0 ? t('auth.otpResendIn', { s: wait }) : t('auth.otpResend')}
          tone="ghost"
          disabled={wait > 0 || c.sendsLeft <= 0}
          onPress={resend}
          style={{ marginTop: 8 }}
        />
        {c.sendsLeft > 0 && (
          <T variant="small" center>
            {t('auth.otpSendsLeft', { n: c.sendsLeft })}
          </T>
        )}
        <Button title={t('auth.changeNumber')} tone="ghost" small onPress={() => router.replace('/phone')} style={{ marginTop: 8 }} />
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  dev: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: R.pill, backgroundColor: C.infoSoft, marginBottom: S.md },
  boxes: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  box: { flex: 1, maxWidth: 52, height: 58, borderRadius: R.sm, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  boxFilled: { borderColor: '#B7D9D4', backgroundColor: C.mint },
  boxActive: { borderColor: C.teal, boxShadow: '0px 0px 0px 3px rgba(20,184,166,0.16)' },
  boxError: { borderColor: C.bad },
  hidden: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0.011, color: 'transparent', fontSize: 1 },
});
