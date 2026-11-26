/**
 * Delivery adapters (§8). Dev defaults are safe: SMS and WhatsApp log to the console, and push is
 * logged only until FCM is configured (PUSH_PROVIDER=fcm + FCM_SERVICE_ACCOUNT_JSON).
 */
import { Injectable, Logger } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'node:fs';
import { config } from '../../config';

export interface SendResult {
  delivered: boolean;
  providerRef?: string;
  costPaise?: number;
  error?: string;
}

const mask = (phone: string) => `${phone.slice(0, 3)}•••••${phone.slice(-2)}`;

// ---------------------------------------------------------------- SMS (DLT, English only)

@Injectable()
export class SmsService {
  private readonly log = new Logger('SMS');

  async send(phone: string, text: string, dltTemplateId?: string): Promise<SendResult> {
    if (config.smsProvider !== 'msg91') {
      this.log.log(`→ ${mask(phone)}: ${text}`);
      return { delivered: true, providerRef: 'console' };
    }
    try {
      const res = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { authkey: process.env.MSG91_AUTH_KEY ?? '', 'content-type': 'application/json' },
        body: JSON.stringify({
          template_id: dltTemplateId ?? process.env.MSG91_DLT_TEMPLATE_OTP,
          sender: process.env.MSG91_SENDER_ID ?? 'QCUTIN',
          short_url: '0',
          recipients: [{ mobiles: phone.replace(/^\+/, ''), message: text }],
        }),
      });
      if (!res.ok) return { delivered: false, error: `MSG91 ${res.status}` };
      return { delivered: true, providerRef: 'msg91', costPaise: 20 };
    } catch (e) {
      return { delivered: false, error: String(e) };
    }
  }
}

// ---------------------------------------------------------------- WhatsApp (authentication + utility templates)

/**
 * Meta's authentication templates (our `otp`) always carry a "Copy code" (or one-tap) button, and the send must fill
 * that button's parameter with the code as well as the body's {{1}}. Without it Meta rejects the message (131008).
 */
const AUTH_TEMPLATES = new Set(['otp']);

@Injectable()
export class WhatsAppService {
  private readonly log = new Logger('WhatsApp');

  async send(phone: string, template: string, language: string, params: string[], previewText: string): Promise<SendResult> {
    if (config.whatsappProvider !== 'cloud') {
      this.log.log(`→ ${mask(phone)} [${template}/${language}]: ${previewText}`);
      return { delivered: true, providerRef: 'console' };
    }
    try {
      const components: Record<string, unknown>[] = [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }];
      if (AUTH_TEMPLATES.has(template)) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: params[0] }] });
      const version = process.env.WHATSAPP_API_VERSION || 'v21.0';
      const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN ?? ''}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: phone.replace(/^\+/, ''),
          type: 'template',
          template: { name: template, language: { code: language }, components },
        }),
      });
      if (!res.ok) {
        const err = ((await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null)?.error;
        this.log.warn(`send failed [${template}/${language}] ${res.status}${err ? ` (${err.code}) ${err.message}` : ''}`);
        return { delivered: false, error: `WhatsApp ${res.status}${err?.code ? ` ${err.code}` : ''}` };
      }
      return { delivered: true, providerRef: 'whatsapp-cloud', costPaise: 14 };
    } catch (e) {
      return { delivered: false, error: String(e) };
    }
  }
}

// ---------------------------------------------------------------- Push (FCM HTTP v1)

export interface PushMessage {
  title?: string;
  body?: string;
  data: Record<string, string | number | boolean | null | undefined>;
  priority: 'HIGH' | 'NORMAL' | 'SILENT';
  collapseKey?: string | null;
  /** Android notification channel: `qcut_turn` (high importance) or `qcut_default`. */
  channelId?: string;
}

@Injectable()
export class PushService {
  private readonly log = new Logger('Push');
  private oauth: { value: string; exp: number } | null = null;
  private account: { project_id: string; client_email: string; private_key: string } | null | undefined;

  private serviceAccount() {
    if (this.account !== undefined) return this.account;
    const raw = config.fcmServiceAccountJson;
    try {
      const text = !raw ? '' : raw.trim().startsWith('{') ? raw : readFileSync(raw, 'utf8');
      const j = text ? JSON.parse(text) : null;
      this.account = j?.project_id && j?.client_email && j?.private_key ? j : null;
    } catch (e) {
      this.log.warn(`FCM_SERVICE_ACCOUNT_JSON could not be read: ${String(e)}`);
      this.account = null;
    }
    return this.account;
  }

  private async accessToken(sa: { client_email: string; private_key: string }) {
    if (this.oauth && this.oauth.exp > Date.now() + 60_000) return this.oauth.value;
    const now = Math.floor(Date.now() / 1000);
    const assertion = jwt.sign(
      { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
      sa.private_key,
      { algorithm: 'RS256' },
    );
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    const json = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
    if (!res.ok || !json.access_token) throw new Error(`FCM auth failed: ${json.error ?? res.status}`);
    this.oauth = { value: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 };
    return json.access_token;
  }

  /** Send to device tokens. SILENT = data-only high-priority message (presence ping, BR-16). */
  async send(tokens: string[], m: PushMessage): Promise<SendResult> {
    if (!tokens.length) return { delivered: false, error: 'NO_PUSH_TOKEN' };
    const sa = config.pushProvider === 'fcm' ? this.serviceAccount() : null;
    if (!sa) {
      this.log.log(`push x${tokens.length} [${m.priority}] ${m.title ?? String(m.data.type ?? '')}${m.body ? `: ${m.body}` : ''}`);
      return { delivered: true, providerRef: 'console' };
    }
    try {
      const bearer = await this.accessToken(sa);
      const data = Object.fromEntries(Object.entries(m.data).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]));
      let ok = 0;
      await Promise.all(
        tokens.map(async (token) => {
          const silent = m.priority === 'SILENT';
          const message = {
            token,
            data,
            ...(silent ? {} : { notification: { title: m.title, body: m.body } }),
            android: { priority: m.priority === 'NORMAL' ? 'NORMAL' : 'HIGH', ...(m.collapseKey ? { collapse_key: m.collapseKey } : {}), ...(silent ? {} : { notification: { sound: 'default', channel_id: m.channelId ?? 'qcut_default' } }) },
            apns: silent
              ? { headers: { 'apns-push-type': 'background', 'apns-priority': '5' }, payload: { aps: { 'content-available': 1 } } }
              : { payload: { aps: { sound: 'default' } } },
          };
          const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
            method: 'POST',
            headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
            body: JSON.stringify({ message }),
          });
          if (res.ok) ok++;
          else this.log.warn(`FCM send failed (${res.status}) for token …${token.slice(-6)}`);
        }),
      );
      return ok > 0 ? { delivered: true, providerRef: 'fcm' } : { delivered: false, error: 'FCM_FAILED' };
    } catch (e) {
      return { delivered: false, error: String(e) };
    }
  }
}
