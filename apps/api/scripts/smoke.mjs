#!/usr/bin/env node
/**
 * End-to-end smoke test against a running API (dev mode: OTP_DEV_ECHO=true, console SMS/push).
 *   node apps/api/scripts/smoke.mjs [baseUrl]
 * Needs the seed (`npm run db:seed`: areas, admin accounts). Every run creates fresh owners,
 * customers and salons with random 9xxxxxxxxx numbers, so it can be re-run. It temporarily raises
 * otp.ip_hourly_cap and lowers presence.* for the owner-offline step, and removes those overrides at the end.
 * Takes about 2 minutes (the owner-offline freeze waits ~70 s for the sweeper).
 */
import { randomUUID } from 'node:crypto';

const ORIGIN = (process.argv[2] ?? 'http://localhost:4100').replace(/\/+$/, '');
const BASE = `${ORIGIN}/api/v1`;
let passed = 0;
let failed = 0;
let step = 0;

// ---------------------------------------------------------------- helpers

async function api(method, path, body, token, headers = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(isForm ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}
const idem = () => ({ 'idempotency-key': randomUUID() });
const code = (r) => r.body?.error?.code;

function check(name, cond, detail) {
  step++;
  if (cond) {
    passed++;
    console.log(`  ✓ ${String(step).padStart(3)} ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${String(step).padStart(3)} ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}` : ''}`);
  }
  return cond;
}
function must(r, name) {
  check(name, r.status < 300, r.body);
  if (r.status >= 300) throw new Error(`${name} failed`);
  return r.body;
}
function expectErr(r, status, errCode, name) {
  return check(`${name} → ${status} ${errCode}`, r.status === status && code(r) === errCode, r.body);
}

const phone = () => `9${1 + Math.floor(Math.random() * 8)}${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const device = (p) => ({ deviceId: `smoke-${p}-${randomUUID().slice(0, 8)}`, platform: 'android', name: 'Smoke phone', appVersion: '0.1.0' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const north = (pt, m, east = 0) => ({ lat: pt.lat + m / 111_320, lng: pt.lng + east / (111_320 * Math.cos((pt.lat * Math.PI) / 180)) });
const fix = (pt, accuracyM = 15) => ({ lat: pt.lat, lng: pt.lng, accuracyM, takenAt: Date.now(), mock: false });
// 1×1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** Sign up an app user via OTP (dev echo). */
async function signUp(role, name, ph = phone(), dev = device(ph)) {
  const s = must(await api('POST', '/auth/otp/send', { phone: ph }), `${name}: OTP sent`);
  const v = must(await api('POST', '/auth/otp/verify', { challengeId: s.challengeId, code: s.devOtp, device: dev }), `${name}: OTP verified`);
  if (v.status !== 'NEEDS_SIGNUP') throw new Error(`${name}: expected NEEDS_SIGNUP`);
  const body = { signupToken: v.signupToken, role, language: 'en', consentVersion: '2026-11', ...(role === 'CUSTOMER' ? { displayName: name, ageConfirmed: true, fallbackChannel: 'SMS' } : {}) };
  const r = must(await api('POST', '/auth/signup', body), `${name}: signed up as ${role}`);
  return { phone: ph, device: dev, token: r.tokens.accessToken, refresh: r.tokens.refreshToken, user: r.user };
}

async function adminLogin(email, password) {
  return must(await api('POST', '/admin/auth/login', { email, password }), `admin login ${email}`).tokens.accessToken;
}

// ---------------------------------------------------------------- minimal Socket.IO v4 client over WebSocket

class Sock {
  constructor(token) {
    this.token = token;
    this.events = [];
    this.waiters = [];
    this.acks = new Map();
    this.ackId = 0;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${ORIGIN.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('socket connect timeout')), 5000);
      ws.onerror = (e) => reject(e);
      ws.onmessage = (m) => {
        const d = String(m.data);
        if (d === '2') return ws.send('3');
        if (d.startsWith('0{')) return ws.send(`40/rt,${JSON.stringify(this.token ? { token: this.token } : {})}`);
        if (d.startsWith('40/rt')) {
          clearTimeout(timer);
          return resolve(this);
        }
        if (d.startsWith('44/rt')) return reject(new Error(d));
        if (d.startsWith('43/rt,')) {
          const m2 = /^43\/rt,(\d+)(.*)$/s.exec(d);
          const cb = this.acks.get(Number(m2[1]));
          this.acks.delete(Number(m2[1]));
          return cb?.(JSON.parse(m2[2])[0]);
        }
        if (d.startsWith('42/rt,')) {
          const [event, data] = JSON.parse(d.slice(d.indexOf('[')));
          const ev = { event, data, at: Date.now() };
          this.events.push(ev);
          this.waiters = this.waiters.filter((w) => !(w.event === event && w.pred(data) && (w.resolve(data), true)));
        }
      };
    });
  }
  emit(event, data) {
    const id = ++this.ackId;
    return new Promise((resolve) => {
      this.acks.set(id, resolve);
      this.ws.send(`42/rt,${id}${JSON.stringify([event, data])}`);
    });
  }
  /** Resolve with the first matching event received after `since` (or wait for one). */
  waitFor(event, pred = () => true, timeoutMs = 5000, since = 0) {
    const seen = this.events.find((e) => e.event === event && e.at >= since && pred(e.data));
    if (seen) return Promise.resolve(seen.data);
    return new Promise((resolve) => {
      const w = { event, pred, resolve };
      this.waiters.push(w);
      setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== w);
        resolve(null);
      }, timeoutMs);
    });
  }
  close() {
    this.ws?.close();
  }
}

// ---------------------------------------------------------------- the run

async function main() {
  console.log(`QCut smoke test → ${BASE}\n`);
  const sockets = [];

  console.log('Basics');
  const h = must(await api('GET', '/health'), 'health');
  check('health has serverTime', typeof h.serverTime === 'number');
  expectErr(await api('GET', '/does-not-exist'), 404, 'NOT_FOUND', 'unknown route uses the error envelope');
  expectErr(await api('POST', '/auth/otp/send', { phone: '12345' }), 400, 'INVALID_PHONE', 'bad phone');
  const areas = must(await api('GET', '/areas'), 'areas list');
  const gariahat = areas.areas.find((a) => a.name === 'Gariahat');
  // The 3 seeded pilot zones are live (extra zones an admin added, e.g. for QA, are allowed).
  check('3 pilot zones enabled', ['SOUTH_KOLKATA', 'SALT_LAKE_NEW_TOWN', 'SHYAMBAZAR_HATIBAGAN'].every((c) => areas.zones.some((z) => z.code === c && z.enabled)), areas.zones);
  const cc = must(await api('GET', '/config/client'), 'client config');
  check('client config exposes the join radius and the cutover', cc.values['queue.join_radius_km'] === 6 && cc.values['queue.day_cutover'] === '04:00', cc.values);

  console.log('\nAdmin web auth (ADM-08)');
  const at = must(await api('POST', '/admin/auth/login', { email: 'super@qcut.local', password: 'Admin@1234' }), 'super-admin signs in with email + password');
  check('no second step: tokens come straight back', !!at.tokens?.accessToken && !('challengeToken' in at), Object.keys(at));
  const admin = at.tokens.accessToken;
  check('admin result has role + capability', at.admin.role === 'SUPER_ADMIN' && at.admin.capabilities.includes('COMPLIANCE_READER'), at.admin);
  check('GET /admin/me', must(await api('GET', '/admin/me', undefined, at.tokens.accessToken), 'admin profile').email === 'super@qcut.local');
  expectErr(await api('POST', '/admin/auth/login', { email: 'super@qcut.local', password: 'wrong' }), 401, 'UNAUTHENTICATED', 'wrong admin password');
  const ar = must(await api('POST', '/admin/auth/refresh', { refreshToken: at.tokens.refreshToken, deviceId: `web-${randomUUID()}` }), 'admin refresh rotates');
  expectErr(await api('POST', '/admin/auth/refresh', { refreshToken: at.tokens.refreshToken, deviceId: `web-${randomUUID()}` }), 401, 'UNAUTHENTICATED', 'old admin refresh token');
  check('rotated admin refresh token differs', ar.refreshToken !== at.tokens.refreshToken);
  // Many sign-ups come from one IP: lift the per-IP OTP cap for this run (removed at the end).
  const cities = must(await api('GET', '/admin/cities', undefined, admin), 'cities list');
  const zl = must(await api('GET', '/admin/zones', undefined, admin), 'zones list');
  check('admin lists use { items }', cities.items[0]?.name === 'Kolkata' && zl.items.length >= 4, { cities: cities.items?.length, zones: zl.items?.length });
  const z1 = zl.items.find((z) => z.code === 'HOWRAH');
  must(await api('PATCH', `/admin/zones/${z1.id}`, { name: 'Howrah (coming soon)' }, admin), 'PATCH a zone');
  must(await api('PUT', '/admin/config/global/otp.ip_hourly_cap', { value: 10000, note: 'smoke test run' }, admin), 'admin raises otp.ip_hourly_cap (internal tunable)');

  console.log('\nApp sign-up per role (AUTH-02, AUTH-03)');
  const ownerPhone = phone();
  const s1 = must(await api('POST', '/auth/otp/send', { phone: ownerPhone }), 'owner OTP sent');
  check('dev OTP echoed', /^\d{6}$/.test(s1.devOtp ?? ''), s1);
  check('first channel is WhatsApp', s1.channel === 'WHATSAPP', s1);
  expectErr(await api('POST', '/auth/otp/send', { phone: ownerPhone }), 429, 'OTP_TOO_SOON', 'resend within 30 s');
  expectErr(await api('POST', '/auth/otp/verify', { challengeId: s1.challengeId, code: s1.devOtp === '000000' ? '111111' : '000000', device: device(ownerPhone) }), 400, 'OTP_INVALID', 'wrong OTP');
  const ownerDev = device(ownerPhone);
  const v1 = must(await api('POST', '/auth/otp/verify', { challengeId: s1.challengeId, code: s1.devOtp, device: ownerDev }), 'owner OTP verified');
  check('new number needs sign-up', v1.status === 'NEEDS_SIGNUP' && v1.boundRole === null, v1);
  expectErr(await api('POST', '/auth/signup', { signupToken: v1.signupToken, role: 'CUSTOMER', language: 'en', consentVersion: '2026-11', displayName: 'X' }), 400, 'VALIDATION_FAILED', 'customer sign-up without 18+');
  const os = must(await api('POST', '/auth/signup', { signupToken: v1.signupToken, role: 'OWNER', language: 'en', consentVersion: '2026-11' }), 'owner signed up');
  const owner = { phone: ownerPhone, device: ownerDev, token: os.tokens.accessToken, refresh: os.tokens.refreshToken };
  const meO = must(await api('GET', '/me', undefined, owner.token), 'GET /me');
  check('owner role is permanent in /me, own phone included', meO.role === 'OWNER' && meO.phone === `+91${ownerPhone}`, meO);
  expectErr(await api('POST', '/auth/signup', { signupToken: v1.signupToken, role: 'CUSTOMER', language: 'en', consentVersion: '2026-11', displayName: 'X', ageConfirmed: true }), 409, 'ROLE_ALREADY_SET', 'second sign-up with the same number');
  const rf = must(await api('POST', '/auth/refresh', { refreshToken: owner.refresh, deviceId: owner.device.deviceId }), 'refresh token rotates');
  expectErr(await api('POST', '/auth/refresh', { refreshToken: owner.refresh, deviceId: owner.device.deviceId }), 401, 'UNAUTHENTICATED', 'used refresh token');
  owner.token = rf.accessToken;
  const c1 = await signUp('CUSTOMER', 'Smoke Customer One');
  const c2 = await signUp('CUSTOMER', 'Smoke Customer Two');
  const c3 = await signUp('CUSTOMER', 'Smoke Customer Three');
  const c4 = await signUp('CUSTOMER', 'Smoke Customer Four');
  const c5 = await signUp('CUSTOMER', 'Smoke Customer Five');
  expectErr(await api('GET', '/owner/salon', undefined, c1.token), 403, 'FORBIDDEN', 'customer cannot use owner routes');
  expectErr(await api('GET', '/admin/salons', undefined, c1.token), 403, 'FORBIDDEN', 'customer cannot use admin routes');
  console.log('\nOwner salon setup (SAL-01..05)');
  expectErr(await api('GET', '/owner/salon', undefined, owner.token), 404, 'SALON_NOT_FOUND', 'no salon yet');
  const salonName = `Smoke Cuts ${randomUUID().slice(0, 4)}`;
  let salon = must(
    await api('POST', '/owner/salon', { name: salonName, type: 'MALE', address: '1 Smoke Lane, Gariahat, Kolkata', chairsTotal: 2, ownerPin: '2468' }, owner.token),
    'register salon',
  );
  check('salon code QC-XXXXX, DRAFT, unlisted', /^QC-[A-Z0-9]{5}$/.test(salon.code) && salon.status === 'DRAFT' && !salon.listed, salon);
  expectErr(await api('POST', '/owner/pin/verify', { pin: '1111' }, owner.token), 403, 'PIN_INVALID', 'wrong owner PIN');
  const pin = must(await api('POST', '/owner/pin/verify', { pin: '2468' }, owner.token), 'owner PIN verified').pinToken;
  const pinH = { 'x-owner-pin-token': pin };
  expectErr(await api('PUT', '/owner/salon/hours', { hours: [{ day: 1, open: '09:00', close: '21:00' }] }, owner.token), 403, 'PIN_REQUIRED', 'hours without PIN');
  expectErr(await api('PUT', '/owner/salon/hours', { hours: [{ day: 1, open: '03:00', close: '21:00' }] }, owner.token, pinH), 400, 'HOURS_INVALID', 'hours opening before the cutover');
  const hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '05:00', close: '03:30' }));
  salon = must(await api('PUT', '/owner/salon/hours', { hours }, owner.token, pinH), 'hours crossing midnight (05:00–03:30)');
  check('hours saved', salon.hours.length === 7 && salon.hours[0].close === '03:30');
  salon = must(
    await api('PUT', '/owner/salon/services', { services: [{ name: 'Haircut', durationMin: 20, templateCode: 'haircut' }, { name: 'Shave', durationMin: 15 }, { name: 'Hair colour', durationMin: 45, queueable: false }] }, owner.token, pinH),
    'services',
  );
  const nonQueueable = salon.services.find((s) => !s.queueable);
  const salonPt = north(gariahat.centroid, 700, -300);
  expectErr(await api('POST', '/owner/salon/pin', { fix: fix(salonPt, 120) }, owner.token), 422, 'PIN_FIX_REJECTED', 'pin with a 120 m fix');
  salon = must(await api('POST', '/owner/salon/pin', { fix: fix(salonPt, 12) }, owner.token), 'on-site pin (12 m)');
  expectErr(await api('POST', '/owner/salon/submit', undefined, owner.token), 400, 'VALIDATION_FAILED', 'submit without a shop-front photo');
  const fd = new FormData();
  fd.append('file', new Blob([PNG], { type: 'image/png' }), 'shop-front.png');
  fd.append('isShopFront', 'true');
  salon = must(await api('POST', '/owner/salon/photos', fd, owner.token), 'shop-front photo upload');
  check('photo has a URL', salon.photos[0]?.isShopFront && salon.photos[0].url.includes('/files/public/'), salon.photos);
  check('salon has no area / PIN code (open across India)', salon.areaId === null && salon.pinCode === null, salon);
  const fdR = new FormData();
  fdR.append('file', new Blob([PNG], { type: 'image/png' }), 'shop-front-2.png');
  expectErr(await api('POST', '/owner/salon/photos', fdR, owner.token), 403, 'PIN_REQUIRED', 'replacing the one photo needs the PIN');
  const fdR2 = new FormData();
  fdR2.append('file', new Blob([PNG], { type: 'image/png' }), 'shop-front-2.png');
  const before = salon.photos[0].id;
  salon = must(await api('POST', '/owner/salon/photos', fdR2, owner.token, { 'x-owner-pin-token': pin }), 'replace the shop-front photo');
  check('still exactly one photo, the new shop front', salon.photos.length === 1 && salon.photos[0].isShopFront && salon.photos[0].id !== before, salon.photos);
  salon = must(await api('POST', '/owner/salon/submit', undefined, owner.token), 'submit for verification');
  check('status SUBMITTED', salon.status === 'SUBMITTED');
  let found = must(await api('GET', `/discovery/salons?lat=${salonPt.lat}&lng=${salonPt.lng}&maxKm=3`), 'discovery before verification');
  check('unverified salon is not listed', !found.items.some((x) => x.id === salon.id));

  console.log('\nAdmin verifies the salon (ADM-03, BR-20)');
  const list = must(await api('GET', '/admin/salons?status=SUBMITTED&pageSize=100', undefined, admin), 'verification queue');
  check('salon is in the verification backlog', list.items.some((x) => x.id === salon.id));
  const det = must(await api('GET', `/admin/salons/${salon.id}`, undefined, admin), 'admin salon detail');
  check('owner phone is masked', /^\+91 •••• ••\d{2}$/.test(det.ownerPhoneMasked ?? ''), det.ownerPhoneMasked);
  must(await api('POST', `/admin/salons/${salon.id}/actions`, { action: 'VERIFY', note: 'Shop-front and pin checked' }, admin), 'VERIFY');
  expectErr(await api('POST', `/admin/salons/${salon.id}/actions`, { action: 'VERIFY', note: 'again' }, admin), 409, 'INVALID_TRANSITION', 'verify twice');
  salon = must(await api('GET', '/owner/salon', undefined, owner.token), 'owner sees status');
  check('VERIFIED and listed', salon.status === 'VERIFIED' && salon.listed, salon.status);

  console.log('\nField agent (ADM-04)');
  const agent = await adminLogin('agent@qcut.local', 'Agent@1234');
  expectErr(await api('GET', '/admin/salons', undefined, agent), 403, 'AGENT_SCOPE', 'agent cannot list salons');
  expectErr(await api('GET', '/admin/config/global', undefined, agent), 403, 'AGENT_SCOPE', 'agent cannot see config');
  expectErr(await api('GET', `/admin/customers?phone=${c1.phone}`, undefined, agent), 403, 'AGENT_SCOPE', 'agent cannot search customers');
  expectErr(await api('POST', `/admin/salons/${salon.id}/actions`, { action: 'VERIFY', note: 'try' }, agent), 403, 'AGENT_SCOPE', 'agent cannot verify');
  const owner2Phone = phone();
  const salon2Pt = north(gariahat.centroid, -800, 600);
  let draft = must(
    await api('POST', '/agent/drafts', { ownerPhone: owner2Phone, name: `Smoke Parlour ${randomUUID().slice(0, 4)}`, type: 'UNISEX', address: '9 Draft Road, Gariahat, Kolkata', chairsTotal: 1 }, agent),
    'agent creates a draft for an owner phone',
  );
  check('draft shows a masked owner phone only', draft.ownerPhoneMasked.endsWith(owner2Phone.slice(-2)) && !JSON.stringify(draft).includes(owner2Phone), draft.ownerPhoneMasked);
  draft = must(await api('POST', `/agent/drafts/${draft.id}/pin`, { fix: fix(salon2Pt, 8) }, agent), 'agent captures the on-site pin');
  const fd2 = new FormData();
  fd2.append('file', new Blob([PNG], { type: 'image/png' }), 'front.png');
  fd2.append('isShopFront', 'true');
  must(await api('POST', `/agent/drafts/${draft.id}/photos`, fd2, agent), 'agent uploads the shop-front photo');
  const agents = must(await api('GET', '/agent/drafts', undefined, agent), 'agent lists own drafts');
  check('draft listed for its agent', agents.items.some((d) => d.id === draft.id));
  const created = must(await api('POST', '/admin/admin-users', { email: `agent-${randomUUID().slice(0, 6)}@qcut.local`, role: 'AGENT' }, admin), 'super-admin creates a second agent');
  check('new staff gets a one-time setup token, no password yet', !!created.setupToken && created.setupPending === true && created.active, created);
  expectErr(await api('POST', '/admin/auth/login', { email: created.email, password: 'anything-at-all' }), 401, 'UNAUTHENTICATED', 'login before setup');
  const st = must(await api('POST', '/admin/auth/setup/start', { setupToken: created.setupToken }), 'setup step 1: check the link');
  check('setup link shows whose account it is', st.email === created.email, st);
  expectErr(await api('POST', '/admin/auth/setup', { setupToken: created.setupToken, password: 'short' }), 400, 'VALIDATION_FAILED', 'setup with a too-short password');
  const su2 = must(await api('POST', '/admin/auth/setup', { setupToken: created.setupToken, password: 'Agent2-Secret!' }), 'setup step 2: password → signed in');
  check('signed in as AGENT', su2.admin.role === 'AGENT', su2.admin);
  expectErr(await api('POST', '/admin/auth/setup/start', { setupToken: created.setupToken }), 401, 'UNAUTHENTICATED', 'setup token is single-use');
  expectErr(await api('POST', '/admin/auth/setup', { setupToken: created.setupToken, password: 'Takeover-Secret!' }), 401, 'UNAUTHENTICATED', 'used setup token cannot set a new password');
  const agent2 = must(await api('POST', '/admin/auth/login', { email: created.email, password: 'Agent2-Secret!' }), 'second agent signs in normally').tokens.accessToken;
  const staff = must(await api('GET', '/admin/admin-users', undefined, admin), 'staff list');
  check('staff list has the new agent, set up', staff.items.some((x) => x.id === created.id && !x.setupPending && x.active), staff.items.length);
  expectErr(await api('PATCH', `/agent/drafts/${draft.id}`, { name: 'Hijack' }, agent2), 403, 'AGENT_SCOPE', "another agent's draft");
  check('another agent sees none of these drafts', must(await api('GET', '/agent/drafts', undefined, agent2), 'agent 2 drafts').items.length === 0);
  expectErr(await api('GET', `/agent/drafts/${draft.id}`, undefined, agent2), 403, 'AGENT_SCOPE', "another agent reads the draft");
  const fd3 = new FormData();
  fd3.append('file', new Blob([PNG], { type: 'image/png' }), 'inside.png');
  fd3.append('isShopFront', 'false');
  let dd = must(await api('POST', `/agent/drafts/${draft.id}/photos`, fd3, agent), 'agent adds a second photo');
  const extra = dd.photos.find((p) => !p.isShopFront);
  dd = must(await api('DELETE', `/agent/drafts/${draft.id}/photos/${extra.id}`, undefined, agent), 'agent deletes a draft photo');
  dd = must(await api('GET', `/agent/drafts/${draft.id}`, undefined, agent), 'agent reads the draft');
  check('one shop-front photo left', dd.photos.length === 1 && dd.photos[0].isShopFront, dd.photos);
  must(await api('POST', `/admin/admin-users/${created.id}/deactivate`, { note: 'Contract ended' }, admin), 'deactivate the second agent');
  expectErr(await api('GET', '/agent/drafts', undefined, agent2), 401, 'UNAUTHENTICATED', 'deactivated staff session');
  expectErr(await api('POST', '/admin/auth/login', { email: created.email, password: 'Agent2-Secret!' }), 401, 'UNAUTHENTICATED', 'deactivated staff login');
  const owner2 = await signUp('OWNER', 'Smoke Owner Two', owner2Phone);
  const drafts = must(await api('GET', '/owner/drafts', undefined, owner2.token), 'owner sees drafts for their phone');
  check('the draft is offered to the right owner', drafts.items.some((d) => d.id === draft.id));
  let salon2 = must(await api('POST', `/owner/drafts/${draft.id}/accept`, { ownerPin: '1357' }, owner2.token), 'owner accepts the draft');
  check('accepted salon keeps the agent pin', salon2.pinSource === 'AGENT' && salon2.lat !== null, salon2);
  owner2.token = must(await api('POST', '/auth/refresh', { refreshToken: owner2.refresh, deviceId: owner2.device.deviceId }), 'owner 2 refresh (salon claim)').accessToken;
  salon2 = must(await api('POST', '/owner/salon/submit', undefined, owner2.token), 'owner 2 submits');
  must(await api('POST', `/admin/salons/${salon2.id}/actions`, { action: 'VERIFY', note: 'Agent-verified on site' }, admin), 'admin verifies salon 2');
  // Hours for salon 2 too (otherwise closesAt is unknown — fine, but keep it realistic).
  const pin2 = must(await api('POST', '/owner/pin/verify', { pin: '1357' }, owner2.token), 'owner 2 PIN').pinToken;
  must(await api('PUT', '/owner/salon/hours', { hours }, owner2.token, { 'x-owner-pin-token': pin2 }), 'owner 2 hours');

  console.log('\nOwner opens the queue (QUE-01) + realtime');
  expectErr(await api('GET', '/owner/queue', undefined, owner.token), 404, 'QUEUE_DAY_NOT_FOUND', 'no day yet');
  expectErr(await api('POST', '/owner/queue/open', { activeChairs: 2 }, owner.token), 400, 'VALIDATION_FAILED', 'open without Idempotency-Key');
  const openKey = idem();
  const opened = must(await api('POST', '/owner/queue/open', { activeChairs: 2 }, owner.token, openKey), 'open queue (2 chairs)');
  const replay = must(await api('POST', '/owner/queue/open', { activeChairs: 2 }, owner.token, openKey), 'same Idempotency-Key replays');
  check('replay returns the stored response', replay.board.queueDayId === opened.board.queueDayId && replay.board.version === opened.board.version);
  expectErr(await api('POST', '/owner/queue/open', { activeChairs: 1 }, owner.token, openKey), 409, 'IDEMPOTENCY_CONFLICT', 'same key, different body');
  expectErr(await api('POST', '/owner/queue/open', { activeChairs: 2 }, owner.token, idem()), 409, 'QUEUE_ALREADY_OPEN', 'open twice');
  check('board: OPEN, 2 free chairs', opened.board.status === 'OPEN' && opened.board.chairs.filter((c) => c.state === 'FREE').length === 2, opened.board.chairs);
  must(await api('POST', '/owner/queue/open', { activeChairs: 1 }, owner2.token, idem()), 'salon 2 opens');
  const aq = must(await api('GET', `/admin/salons/${salon.id}/queue`, undefined, admin), 'admin read-only board');
  check('admin board = owner board view', aq.queueDayId === opened.board.queueDayId && Array.isArray(aq.chairs), aq.queueDayId);

  const ownerSock = await new Sock(owner.token).connect();
  const custSock = await new Sock(c1.token).connect();
  const anonSock = await new Sock(null).connect();
  sockets.push(ownerSock, custSock, anonSock);
  check('owner joins salon owner room', (await ownerSock.emit('subscribe', { room: `salon:${salon.id}:owner` })).ok === true);
  check('customer refused the owner room', (await custSock.emit('subscribe', { room: `salon:${salon.id}:owner` })).code === 'FORBIDDEN');
  check('anyone joins the public room', (await anonSock.emit('subscribe', { room: `salon:${salon.id}:public` })).ok === true);
  check('anonymous refused a user room', (await anonSock.emit('subscribe', { room: `user:${c1.user.id}` })).code === 'UNAUTHENTICATED');

  console.log('\nCustomer discovers and joins (DSC-01, CUS-01, BR-17, BR-18)');
  found = must(await api('GET', `/discovery/salons?lat=${north(salonPt, 300).lat}&lng=${salonPt.lng}&maxKm=3&type=MALE`), 'discovery near the salon');
  const card = found.items.find((x) => x.id === salon.id);
  check('salon card: OPEN, distance, 0 in line', card?.status === 'OPEN' && card.distanceM > 200 && card.distanceM < 400 && card.inLine === 0, card);
  check('not out of area', found.outOfArea === false);
  const mw = must(await api('GET', `/discovery/salons?lat=${salonPt.lat}&lng=${salonPt.lng}&maxKm=3&maxWaitMin=0`), 'maxWaitMin=0');
  check('wait filter keeps the empty salon', mw.items.some((x) => x.id === salon.id) && mw.items.every((x) => x.waitLowMin !== null && x.waitLowMin <= 0), mw.items.map((x) => [x.name, x.waitLowMin]));
  const nf = must(await api('GET', `/discovery/salons?lat=${salonPt.lat}&lng=${salonPt.lng}&maxKm=3&openNow=false`), 'openNow=false');
  check('openNow=false does not filter (was coerced to true)', nf.items.length >= found.items.length, [nf.items.length, found.items.length]);
  const far = must(await api('GET', '/discovery/salons?lat=22.5852&lng=88.3274&maxKm=1'), 'discovery in Howrah');
  check('Howrah is not out of area any more (open across India)', far.outOfArea === false, far);
  const nat = must(await api('GET', `/discovery/salons?q=${encodeURIComponent(salonName)}`), 'discovery without location (all India)');
  check('location-off search finds the salon, no distance', nat.items.some((x) => x.id === salon.id && x.distanceM === null), nat.items.map((x) => x.name));
  const ins = must(await api('GET', '/owner/analytics?days=7', undefined, owner.token), 'owner Insights without a PIN token');
  check('insights: 7 daily rows, 24 hours, 7 weekdays', ins.daily.length === 7 && ins.hours.length === 24 && ins.weekdays.length === 7, ins);
  expectErr(await api('GET', '/owner/analytics?days=5', undefined, owner.token), 400, 'VALIDATION_FAILED', 'insights range must be 7/30/90');
  const myStats = must(await api('GET', '/me/stats', undefined, c1.token), 'customer stats');
  check('customer stats shape', typeof myStats.visits === 'number' && typeof myStats.memberSince === 'number', myStats);

  // Reels while you wait: the salon's own links (PIN), QCut picks (admin), customers get salon first then QCut.
  const ytId = randomUUID().replace(/-/g, '').slice(0, 11);
  const qcId = randomUUID().replace(/-/g, '').slice(0, 11);
  expectErr(await api('POST', '/owner/salon/reels', { url: `https://youtube.com/shorts/${ytId}` }, owner.token), 403, 'PIN_REQUIRED', 'adding a reel needs the PIN');
  expectErr(await api('POST', '/owner/salon/reels', { url: 'https://www.instagram.com/classiccuts/' }, owner.token, { 'x-owner-pin-token': pin }), 400, 'VALIDATION_FAILED', 'a profile link is not a reel');
  let ownReels = must(await api('POST', '/owner/salon/reels', { url: `https://youtu.be/${ytId}`, title: 'Fade cut' }, owner.token, { 'x-owner-pin-token': pin }), 'owner adds a YouTube reel');
  check('reel stored canonical, provider YOUTUBE', ownReels.items.length === 1 && ownReels.items[0].provider === 'YOUTUBE' && ownReels.items[0].url === `https://www.youtube.com/shorts/${ytId}` && ownReels.items[0].source === 'SALON', ownReels);
  expectErr(await api('POST', '/owner/salon/reels', { url: `https://www.youtube.com/watch?v=${ytId}` }, owner.token, { 'x-owner-pin-token': pin }), 400, 'VALIDATION_FAILED', 'same video twice');
  ownReels = must(await api('POST', '/owner/salon/reels', { url: 'https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=x' }, owner.token, { 'x-owner-pin-token': pin }), 'owner adds an Instagram reel');
  const qc = must(await api('POST', '/admin/reels', { url: `https://www.youtube.com/shorts/${qcId}`, title: 'Beard care' }, admin), 'admin adds a QCut reel');
  expectErr(await api('POST', '/admin/reels', { url: `https://youtu.be/${qcId}` }, admin), 400, 'VALIDATION_FAILED', 'QCut reel duplicate');
  let reelsPub = must(await api('GET', `/salons/${salon.id}/reels`), 'customer reels for the salon');
  const order = reelsPub.items.map((r) => r.source + ':' + r.videoId);
  check('salon reels first, then QCut picks', order[0] === `SALON:${ytId}` && order[1] === 'SALON:C1a2B3c4D5e' && order.includes(`QCUT:${qcId}`), order);
  must(await api('PATCH', `/admin/reels/${qc.id}`, { active: false }, admin), 'admin hides the QCut reel');
  reelsPub = must(await api('GET', `/salons/${salon.id}/reels`), 'customer reels after hiding');
  check('hidden QCut reel not shown', !reelsPub.items.some((r) => r.videoId === qcId), reelsPub.items.map((r) => r.videoId));
  must(await api('DELETE', `/admin/reels/${qc.id}`, undefined, admin), 'admin removes the QCut reel');
  expectErr(await api('DELETE', `/owner/salon/reels/${ownReels.items[0].id}`, undefined, owner.token), 403, 'PIN_REQUIRED', 'removing a reel needs the PIN');
  ownReels = must(await api('DELETE', `/owner/salon/reels/${ownReels.items[0].id}`, undefined, owner.token, { 'x-owner-pin-token': pin }), 'owner removes a reel');
  check('one reel left', ownReels.items.length === 1 && ownReels.items[0].provider === 'INSTAGRAM', ownReels);

  // Salon response buffer (presence.*): admin-exposed, global or per salon, steps kept in order.
  const cat = must(await api('GET', '/admin/config/catalogue', undefined, admin), 'config catalogue');
  const steps = ['presence.ping_after_min', 'presence.freeze_after_min', 'presence.join_block_after_min'].map((k) => cat.items.find((d) => d.key === k));
  check('response buffer steps are admin-exposed, global + per salon', steps.every((d) => d && d.exposed && d.scopes.includes('GLOBAL') && d.scopes.includes('SALON')), steps);
  const bufNote = { note: 'smoke: salon response buffer' };
  const sp = (k) => `/admin/config/salons/${salon.id}/${k}`;
  must(await api('PUT', sp('presence.freeze_after_min'), { value: 8, ...bufNote }, admin), 'per-salon not-responding after 8 min');
  const eff = must(await api('GET', `/admin/config/salons/${salon.id}`, undefined, admin), 'salon effective config');
  const fz = eff.items.find((i) => i.key === 'presence.freeze_after_min');
  check('salon override in force (8, from the salon)', fz?.value === 8 && fz?.salonAdminValue === 8, fz);
  expectErr(await api('PUT', sp('presence.freeze_after_min'), { value: 15, ...bufNote }, admin), 400, 'CONFIG_ORDER_INVALID', 'not responding after joins blocked is refused');
  must(await api('PUT', sp('presence.join_block_after_min'), { value: 20, ...bufNote }, admin), 'joins blocked after 20 min');
  must(await api('PUT', sp('presence.freeze_after_min'), { value: 15, ...bufNote }, admin), 'then not responding after 15 min');
  expectErr(await api('DELETE', sp('presence.join_block_after_min'), bufNote, admin), 400, 'CONFIG_ORDER_INVALID', 'resetting joins blocked (10) below not responding (15) is refused');
  must(await api('DELETE', sp('presence.freeze_after_min'), bufNote, admin), 'reset salon not responding');
  must(await api('DELETE', sp('presence.join_block_after_min'), bufNote, admin), 'reset salon joins blocked');
  expectErr(await api('PUT', '/admin/config/global/presence.ping_after_min', { value: 6, ...bufNote }, admin), 400, 'CONFIG_ORDER_INVALID', 'global ping after not responding is refused');

  // Info-only salons: listed by an admin or agent for information; customers see them but cannot join.
  const tag = randomUUID().slice(0, 4);
  const infoPt = north(salonPt, 2_000, 1_500);
  const info = must(await api('POST', '/admin/info-salons', { name: `Info Corner ${tag}`, type: 'MALE', address: '7 Info Lane, Kolkata', lat: infoPt.lat, lng: infoPt.lng, phone: '98300 11223' }, admin), 'admin lists an info-only salon');
  check('info-only listing is VERIFIED, pinned, phone normalised', info.status === 'VERIFIED' && info.phone === '+919830011223' && Math.abs(info.lat - infoPt.lat) < 1e-5, info);
  const infoDetail = must(await api('GET', `/salons/${info.id}`, undefined, c1.token), 'customer opens the info-only salon');
  check('salon page: infoOnly, phone shown, join not available (SALON_NOT_ONBOARDED)', infoDetail.infoOnly === true && infoDetail.phone === '+919830011223' && infoDetail.join.available === false && infoDetail.join.reason === 'SALON_NOT_ONBOARDED', infoDetail);
  expectErr(await api('POST', `/salons/${info.id}/queue/join`, { fix: fix(north(infoPt, 100)), notificationsOk: true }, c1.token, idem()), 422, 'SALON_NOT_ONBOARDED', 'joining an info-only salon is refused');
  const infoFound = must(await api('GET', `/discovery/salons?q=${encodeURIComponent(`Info Corner ${tag}`)}`), 'discovery finds the info-only salon');
  check('Explore card is marked infoOnly', infoFound.items.some((x) => x.id === info.id && x.infoOnly === true), infoFound.items);
  // A close match is never blocked (salons can stand side by side): listed, flagged, admin decides.
  const twin = must(await api('POST', '/admin/info-salons', { name: `Info Corner ${tag}`, type: 'MALE', address: '7A Info Lane, Kolkata', lat: infoPt.lat + 0.0002, lng: infoPt.lng }, admin), 'same name ~20 m away is still listed');
  check('…flagged as a possible duplicate of the first', twin.possibleDuplicate?.id === info.id && twin.possibleDuplicate.distanceM < 40, twin);
  const imp = must(
    await api('POST', '/agent/info-salons/import', {
      rows: [
        { name: `Agent Trim ${tag}`, type: 'UNISEX', address: '9 Agent Road, Kolkata', lat: infoPt.lat + 0.01, lng: infoPt.lng },
        { name: `Abroad ${tag}`, type: 'MALE', address: '1 Baker Street, London', lat: 51.52, lng: -0.15 },
        { name: `Info Corner ${tag}`, type: 'MALE', address: '7 Info Lane, Kolkata', lat: infoPt.lat, lng: infoPt.lng },
      ],
    }, agent),
    'agent uploads 3 rows',
  );
  check('import: 2 listed (1 flagged as a possible duplicate), outside-India row skipped', imp.created === 2 && imp.skipped === 1 && imp.flagged === 1 && imp.results[2].ok && imp.results[2].warning?.includes('possible duplicate'), imp);
  const myInfo = must(await api('GET', '/agent/info-salons', undefined, agent), 'agent lists own info-only salons');
  check('agent sees own listing only', myInfo.items.some((x) => x.name === `Agent Trim ${tag}`) && !myInfo.items.some((x) => x.id === info.id), myInfo.items.map((x) => x.name));
  expectErr(await api('DELETE', `/agent/info-salons/${info.id}`, undefined, agent), 404, 'NOT_FOUND', "agent cannot remove an admin's listing");
  const allInfo = must(await api('GET', `/admin/info-salons?q=${tag}`, undefined, admin), 'admin lists all info-only salons');
  check('admin sees all 4 listings, 2 flagged', allInfo.items.length === 4 && allInfo.items.filter((x) => x.possibleDuplicate).length === 2, allInfo.items.map((x) => [x.name, !!x.possibleDuplicate]));
  expectErr(await api('POST', `/agent/info-salons/${twin.id}/keep-both`, {}, agent), 404, 'NOT_FOUND', 'agents cannot decide on duplicates');
  must(await api('POST', `/admin/info-salons/${twin.id}/keep-both`, {}, admin), 'admin keeps both salons');
  const afterKeep = must(await api('GET', `/admin/info-salons?q=${tag}`, undefined, admin), 'admin list after keep both');
  check('kept listing is no longer flagged', afterKeep.items.find((x) => x.id === twin.id)?.possibleDuplicate === null, afterKeep.items.find((x) => x.id === twin.id));
  must(await api('DELETE', `/admin/info-salons/${info.id}`, undefined, admin), 'admin removes the info-only salon');
  const gone = must(await api('GET', `/discovery/salons?q=${encodeURIComponent(`Info Corner ${tag}`)}`), 'discovery after removal');
  check('removed listing is gone from Explore', !gone.items.some((x) => x.id === info.id), gone.items);
  const agentRow = myInfo.items.find((x) => x.name === `Agent Trim ${tag}`);
  must(await api('DELETE', `/agent/info-salons/${agentRow.id}`, undefined, agent), 'agent removes own listing');
  for (const x of afterKeep.items.filter((y) => y.id !== info.id && y.id !== agentRow.id)) must(await api('DELETE', `/admin/info-salons/${x.id}`, undefined, admin), `clean up ${x.name}`);
  const detail = must(await api('GET', `/salons/${salon.id}`, undefined, c1.token), 'salon detail');
  check('detail says Join is available', detail.join.available === true && detail.services.length === 3, detail.join);
  const t0 = Date.now();
  expectErr(await api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 20_000)), notificationsOk: true }, c1.token, idem()), 422, 'OUT_OF_RADIUS', 'join from 20 km');
  expectErr(await api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 300)), notificationsOk: false }, c1.token, idem()), 422, 'NOTIFICATIONS_REQUIRED', 'join with notifications off');
  expectErr(await api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 300)), notificationsOk: true, serviceIds: [nonQueueable.id] }, c1.token, idem()), 422, 'SERVICE_NOT_QUEUEABLE', 'non-queueable service');
  const jk = idem();
  const jb = { fix: fix(north(salonPt, 300)), notificationsOk: true, serviceIds: [salon.services[0].id], note: 'Short please' };
  const j1 = must(await api('POST', `/salons/${salon.id}/queue/join`, jb, c1.token, jk), 'customer 1 joins from 300 m');
  const e1 = j1.entry;
  check('token #1, position 1, VERIFIED, Arrive-by set', e1.token === 1 && e1.position === 1 && e1.trust === 'VERIFIED' && e1.arriveBy !== null, e1);
  const j1r = must(await api('POST', `/salons/${salon.id}/queue/join`, jb, c1.token, jk), 'join replay (same key)');
  check('replay returns the same entry', j1r.entry.entryId === e1.entryId);
  expectErr(await api('POST', `/salons/${salon.id}/queue/join`, jb, c1.token, idem()), 409, 'ALREADY_IN_QUEUE', 'second join');
  check('customer joins own entry room', (await custSock.emit('subscribe', { room: `entry:${e1.entryId}` })).ok === true);
  check('customer 2 refused customer 1 entry room', (await (await new Sock(c2.token).connect()).emit('subscribe', { room: `entry:${e1.entryId}` })).code === 'FORBIDDEN');
  const b1 = await ownerSock.waitFor('board', (d) => d.board.waiting.some((w) => w.id === e1.entryId), 3000, t0);
  check('owner board pushed over the socket with the join', !!b1 && b1.version === b1.board.version, b1 && { v: b1.version });
  const pub = await anonSock.waitFor('public', (d) => d.summary.inLine >= 1, 3000, t0);
  check('public room gets the summary (no names)', !!pub && !JSON.stringify(pub).includes('Smoke Customer'), pub);
  const me1 = must(await api('GET', '/me/entry', undefined, c1.token), 'My queue');
  check('My queue shows the salon', me1.entry.entryId === e1.entryId && me1.salonName === salonName);

  console.log('\nWalk-in, call, start, done with auto-promotion (QUE-03, QUE-04, BR-06)');
  let r = must(await api('POST', '/owner/queue/walk-ins', { name: 'Guest One' }, owner.token, idem()), 'walk-in added');
  let board = r.board;
  const w1Id = r.created?.entryId;
  check('walk-in response returns the created entry id and token', r.created?.token === 2 && r.entryIds.includes(w1Id), { created: r.created, entryIds: r.entryIds });
  check('walk-in #2 is called at once (customer still travelling)', board.called.length === 1 && board.called[0].id === w1Id && board.called[0].token === 2 && board.called[0].graceDeadline > Date.now(), board.called);
  check('no chair is reserved for the called walk-in (chairs FREE / BUSY only)', board.chairs.every((c) => c.state === 'FREE' && c.entryId === null) && board.called[0].chairNo === null && board.openChairs === 1, board.chairs);
  check('travelling customer is not callable yet', board.waiting.find((x) => x.id === e1.entryId).callable === false);
  const t1 = Date.now();
  let iv = must(await api('POST', `/entries/${e1.entryId}/im-here`, { fix: fix(north(salonPt, 20)) }, c1.token), "customer 1: I'm here (20 m)");
  check('arrival VERIFIED → called, with no chair number', iv.arrival === 'VERIFIED' && iv.called && iv.chairNo === null, iv);
  const ce = await custSock.waitFor('entry', (d) => d.entry.called === true, 3000, t1);
  check('customer gets the entry update over the socket', ce?.entry.called === true && ce.entry.chairNo === null, ce);
  const ack = must(await api('POST', `/me/entries/${e1.entryId}/ack-turn`, undefined, c1.token), 'customer acks the turn alert');
  check('the YOUR_TURN push is acknowledged (no paid fallback)', ack.acked >= 1, ack);
  r = must(await api('POST', `/owner/queue/entries/${w1Id}/start`, {}, owner.token, idem()), 'start walk-in');
  check('Start takes the first free chair (chair 1)', r.board.chairs[0].state === 'BUSY' && r.board.chairs[0].entryId === w1Id && r.board.chairs[1].state === 'FREE', r.board.chairs);
  r = must(await api('POST', `/owner/queue/entries/${e1.entryId}/start`, {}, owner.token, idem()), 'start customer 1');
  check('both chairs BUSY, the board shows who is in which chair', r.board.chairs.every((c) => c.state === 'BUSY') && r.board.chairs[1].entryId === e1.entryId && r.board.chairs[1].label === 'Smoke Customer One', r.board.chairs);
  check('board lists serving entries with version and startedAt', r.board.serving.length === 2 && r.board.serving.every((x) => x.startedAt && typeof x.version === 'number') && r.board.serving[1].id === e1.entryId, r.board.serving);
  const j2 = must(await api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 500)), notificationsOk: true }, c2.token, idem()), 'customer 2 joins');
  const e2 = j2.entry;
  must(await api('POST', `/entries/${e2.entryId}/im-here`, { fix: fix(north(salonPt, 10)) }, c2.token), "customer 2: I'm here");
  r = must(await api('POST', '/owner/queue/walk-ins', { name: 'Guest Two' }, owner.token, idem()), 'walk-in #4');
  const w2Id = r.board.waiting.find((x) => x.token === 4).id;
  check('line: #3 then #4, no free chair', r.board.waiting.map((x) => x.token).join(',') === '3,4', r.board.waiting.map((x) => x.token));
  r = must(await api('POST', `/owner/queue/entries/${e1.entryId}/done`, {}, owner.token, idem()), 'Done customer 1');
  check('Done frees chair 2 and auto-calls #3 in one tap (chair stays FREE)', r.board.chairs[1].state === 'FREE' && r.board.called.map((x) => x.token).join() === '3', { chairs: r.board.chairs, called: r.board.called });
  check('Done offers a 10 s undo', !!r.undo?.id && r.undo.expiresAt > Date.now());

  console.log('\nFeedback after COMPLETED only (FBK-01, BR-21)');
  expectErr(await api('POST', `/entries/${e2.entryId}/feedback`, { rating: 5 }, c2.token), 403, 'FEEDBACK_NOT_ALLOWED', 'rating an entry that is not completed');
  expectErr(await api('POST', `/entries/${e1.entryId}/feedback`, { rating: 5 }, c2.token), 403, 'FEEDBACK_NOT_ALLOWED', "rating someone else's visit");
  const fb = must(await api('POST', `/entries/${e1.entryId}/feedback`, { rating: 4, tags: ['on_time', 'not-a-tag'], comment: 'Good cut, call me on 9876543210 or see www.example.com' }, c1.token), 'customer 1 rates the visit');
  check('comment stripped of phone and URL, unknown tag dropped', !/\d{10}|www\./.test(fb.comment) && fb.tags.join() === 'on_time', fb);
  expectErr(await api('POST', `/entries/${e1.entryId}/feedback`, { rating: 5 }, c1.token), 403, 'FEEDBACK_NOT_ALLOWED', 'rating twice');
  const mine = must(await api('GET', `/me/entries/${e1.entryId}/feedback`, undefined, c1.token), 'own feedback for "Change rating"');
  check('own feedback pre-fill', mine.id === fb.id && mine.rating === 4, mine);
  expectErr(await api('GET', `/me/entries/${e1.entryId}/feedback`, undefined, c2.token), 404, 'NOT_FOUND', "someone else's feedback");
  must(await api('PATCH', `/feedback/${fb.id}`, { rating: 5, tags: ['on_time'], comment: 'Good cut' }, c1.token), 'edit within 7 days');
  const hist = must(await api('GET', '/me/history', undefined, c1.token), 'history');
  check('history shows the rated visit', hist.items[0]?.entryId === e1.entryId && hist.items[0].feedbackId === fb.id && hist.items[0].canRate === false, hist.items[0]);
  expectErr(await api('GET', '/owner/feedback', undefined, owner.token), 403, 'PIN_REQUIRED', 'owner feedback without PIN');
  const of = must(await api('GET', '/owner/feedback', undefined, owner.token, pinH), 'owner feedback view');
  check('owner sees the rating, a date and no name', of.count === 1 && of.comments[0]?.date && !JSON.stringify(of).includes('Smoke Customer'), of);

  console.log('\nUndo (QUE-05, T18–T21, D-2)');
  r = must(await api('POST', `/owner/queue/entries/${w1Id}/done`, {}, owner.token, idem()), 'Done walk-in #2');
  check('two free chairs → #3 and #4 both called, no chair reserved', r.board.called.map((x) => x.token).join() === '3,4' && r.board.chairs.every((c) => c.state === 'FREE'), { chairs: r.board.chairs, called: r.board.called });
  const undoId = r.undo.id;
  r = must(await api('POST', '/owner/queue/undo', { undoId }, owner.token, idem()), 'Undo the Done');
  check('#2 back in chair 1, #4 (last called) un-called with a correction, #3 still called', r.board.chairs[0].state === 'BUSY' && r.board.chairs[0].token === 2 && r.board.waiting.find((x) => x.token === 4)?.called === false && r.board.called.map((x) => x.token).join() === '3', { chairs: r.board.chairs, called: r.board.called });
  expectErr(await api('POST', '/owner/queue/undo', { undoId }, owner.token, idem()), 409, 'UNDO_NOT_AVAILABLE', 'undo twice');
  const [d1, d2] = await Promise.all([
    api('POST', `/owner/queue/entries/${w1Id}/done`, {}, owner.token, idem()),
    api('POST', `/owner/queue/entries/${w1Id}/done`, {}, owner.token, idem()),
  ]);
  check('two concurrent Done taps: one wins, the other sees ALREADY_DONE', [d1.status, d2.status].sort().join() === '200,409' && [code(d1), code(d2)].includes('ALREADY_DONE'), [d1.status, d2.status, code(d1), code(d2)]);

  console.log('\nChair rule: no reservations; whichever chair is free takes the next person (PRD v0.5, BR-04, BR-07, BR-12)');
  const owner3 = await signUp('OWNER', 'Smoke Owner Three');
  must(await api('POST', '/owner/salon', { name: `Smoke Chairs ${randomUUID().slice(0, 4)}`, type: 'MALE', address: '3 Chair Lane, Gariahat, Kolkata', chairsTotal: 3, ownerPin: '1357' }, owner3.token), 'owner 3 registers a 3-chair salon');
  const pin3 = must(await api('POST', '/owner/pin/verify', { pin: '1357' }, owner3.token), 'owner 3 PIN').pinToken;
  let q = must(await api('POST', '/owner/queue/open', { activeChairs: 3 }, owner3.token, idem()), 'owner 3 opens 3 chairs').board;
  const add = async (name) => (q = must(await api('POST', '/owner/queue/walk-ins', { name }, owner3.token, idem()), `walk-in ${name}`)).created.entryId;
  const A = await add('Amit');
  const B = await add('Bina');
  const C = await add('Chandan');
  const D = await add('Dipa');
  const E = await add('Esha');
  q = q.board;
  const tok = (id) => q.waiting.concat(q.serving).find((x) => x.id === id)?.token;
  check('3 free chairs → A, B, C called in line order; D, E wait', q.called.map((x) => x.id).join() === [A, B, C].join() && !q.waiting.find((x) => x.id === D).called, q.called.map((x) => x.token));
  check('no chair reservation: all 3 chairs FREE, no entry on any chair, calls have no chair number', q.chairs.every((c) => c.state === 'FREE' && c.entryId === null) && q.called.every((x) => x.chairNo === null) && q.openChairs === 0, q.chairs);
  q = must(await api('POST', `/owner/queue/entries/${C}/start`, {}, owner3.token, idem()), 'Start C (arrived first)').board;
  check('Start takes the first free chair: C sits in chair 1 although A was called first', q.chairs[0].entryId === C && q.chairs[0].state === 'BUSY' && q.chairs[1].state === 'FREE' && q.chairs[2].state === 'FREE', q.chairs);
  q = must(await api('POST', `/owner/queue/entries/${A}/start`, { chairNo: 3 }, owner3.token, idem()), 'Start A on chair 3 (owner picks)').board;
  check('the owner can pick a specific free chair', q.chairs[2].entryId === A && q.chairs[1].state === 'FREE', q.chairs);
  expectErr(await api('POST', `/owner/queue/entries/${B}/start`, { chairNo: 1 }, owner3.token, idem()), 409, 'CHAIR_BUSY', 'Start on a busy chair');
  // Chair 2 is the only free chair and B is called for it. Serve-now E (walked in, waiting):
  q = must(await api('POST', `/owner/queue/entries/${E}/start`, {}, owner3.token, idem()), 'serve-now E while B is called but not here').board;
  const rowB = q.waiting.find((x) => x.id === B);
  check('serve-now: E takes the free chair 2', q.chairs[1].entryId === E, q.chairs);
  check('serve-now un-calls the most recently called (B): no miss, keeps its place at the head', rowB && rowB.called === false && rowB.state === 'NEAR' && rowB.position === 1 && !q.missed.some((x) => x.id === B), rowB);
  const nb = await api('GET', '/owner/queue', undefined, owner3.token);
  check('all chairs BUSY, nobody called', nb.body.chairs.every((c) => c.state === 'BUSY') && nb.body.called.length === 0, nb.body.chairs);
  // Undo is latest-only (BR-12).
  let rr = must(await api('POST', `/owner/queue/entries/${C}/done`, {}, owner3.token, idem()), 'Done C (chair 1 frees → B called)');
  const undoDoneC = rr.undo.id;
  check('B (head of the line) is called again', rr.board.called.map((x) => x.id).join() === B, rr.board.called);
  rr = must(await api('POST', `/owner/queue/entries/${E}/done`, {}, owner3.token, idem()), 'Done E (chair 2 frees → D called)');
  const undoDoneE = rr.undo.id;
  check('the board offers only the latest undo', rr.board.undos.length === 1 && rr.board.undos[0].id === undoDoneE, rr.board.undos);
  const old = await api('POST', '/owner/queue/undo', { undoId: undoDoneC }, owner3.token, idem());
  check('undo latest-only: the older Undo (Done C) is refused → 409 UNDO_NOT_AVAILABLE (NOT_LATEST)', old.status === 409 && code(old) === 'UNDO_NOT_AVAILABLE' && old.body.error?.details?.reason === 'NOT_LATEST', old.body);
  rr = must(await api('POST', '/owner/queue/undo', { undoId: undoDoneE }, owner3.token, idem()), 'the latest Undo (Done E) works');
  check('E back in chair 2; D (auto-called, only called) un-called; B still called', rr.board.chairs[1].entryId === E && rr.board.called.map((x) => x.id).join() === B && rr.board.waiting.find((x) => x.id === D)?.called === false, { chairs: rr.board.chairs, called: rr.board.called });
  expectErr(await api('POST', '/owner/queue/undo', { undoId: undoDoneC }, owner3.token, idem()), 409, 'UNDO_NOT_AVAILABLE', 'nothing older is undoable after an Undo');
  // Reducing chairs: FREE chairs only, highest first, never BUSY; excess calls un-called.
  rr = must(await api('PUT', '/owner/queue/chairs', { count: 2 }, owner3.token, idem()), 'reduce to 2 chairs (chair 1 FREE, 2 and 3 BUSY)');
  check('reducing chairs switches off the FREE chair 1, never a BUSY one; numbers kept', !rr.board.chairs[0].active && rr.board.chairs[1].state === 'BUSY' && rr.board.chairs[1].active && rr.board.chairs[2].state === 'BUSY' && rr.board.chairs[2].active, rr.board.chairs);
  check('the call that no longer fits (B) is withdrawn; B keeps its place', rr.board.called.length === 0 && rr.board.waiting[0]?.id === B, { called: rr.board.called, waiting: rr.board.waiting.map((x) => x.token) });
  expectErr(await api('PUT', '/owner/queue/chairs', { count: 1 }, owner3.token, idem()), 409, 'CHAIRS_IN_USE', 'reduce below the busy chairs');
  rr = must(await api('PUT', '/owner/queue/chairs', { count: 3 }, owner3.token, idem()), 'back to 3 chairs');
  check('chair 1 back on → B called again', rr.board.chairs[0].active && rr.board.called.map((x) => x.id).join() === B, rr.board.called);
  // Chair guard: Undo Done refused once the person it auto-called has Started.
  rr = must(await api('POST', `/owner/queue/entries/${A}/done`, {}, owner3.token, idem()), 'Done A (chair 3 frees → D called)');
  const undoDoneA = rr.undo.id;
  rr = must(await api('POST', `/owner/queue/entries/${D}/start`, {}, owner3.token, idem()), 'D arrives and Starts');
  check('D takes the first free chair (chair 1)', rr.board.chairs[0].entryId === D, rr.board.chairs);
  const guard = await api('POST', '/owner/queue/undo', { undoId: undoDoneA }, owner3.token, idem());
  check(`Undo Done A refused: "Can't undo: #${tok(D)} is in the chair" → 409 UNDO_CHAIR_TAKEN`, guard.status === 409 && code(guard) === 'UNDO_CHAIR_TAKEN' && guard.body.error?.details?.token === tok(D), guard.body);
  must(await api('POST', '/owner/queue/close', { mode: 'NOW', pinToken: pin3 }, owner3.token, idem()), 'owner 3 closes the day');

  console.log('\nNot here → missed → rejoin (T11, T12, BR-10, BR-19)');
  r = must(await api('GET', '/owner/queue', undefined, owner.token), 'board');
  check('#3 still called', r.called.some((x) => x.token === 3), r.called);
  const t2 = Date.now();
  r = must(await api('POST', `/owner/queue/entries/${e2.entryId}/not-here`, {}, owner.token, idem()), 'Not here #3');
  check('#3 MISSED, listed under Missed', r.board.missed.some((x) => x.id === e2.entryId), r.board.missed);
  iv = must(await api('GET', '/me/entry', undefined, c2.token), 'customer 2 My queue').entry;
  check('customer sees MISSED with a rejoin window', iv.state === 'MISSED' && iv.rejoinUntil > Date.now() && iv.canImHere, iv);
  must(await api('POST', `/entries/${e2.entryId}/im-here`, { fix: fix(north(salonPt, 15)) }, c2.token), "customer 2: I'm here after the miss");
  const notice = await ownerSock.waitFor('notice', (d) => d.type === 'OWNER_MISSED_CUSTOMER_BACK', 3000, t2);
  check('owner gets the "missed customer is back" notice', notice?.vars?.token === 3, notice);
  r = must(await api('POST', `/owner/queue/entries/${e2.entryId}/back-in-line`, {}, owner.token, idem()), 'Back in line');
  const row3 = r.board.waiting.find((x) => x.id === e2.entryId);
  check('#3 back in line (Near, owner-confirmed, rejoin used)', row3?.state === 'NEAR' && row3.rejoinUsed && row3.arrival === 'OWNER_CONFIRMED', row3);
  r = must(await api('POST', `/owner/queue/entries/${e2.entryId}/not-here`, {}, owner.token, idem()), 'Not here #3 again');
  expectErr(await api('POST', `/owner/queue/entries/${e2.entryId}/back-in-line`, {}, owner.token, idem()), 409, 'REJOIN_USED', 'second Back in line');
  iv = must(await api('POST', `/entries/${e2.entryId}/give-up`, undefined, c2.token), 'customer 2 gives up');
  check('LEFT and the one-entry lock is released', iv.state === 'LEFT' && iv.leftReason === 'GIVE_UP', iv);

  console.log('\nRemove → restore (T16, T22, QUE-03)');
  r = must(await api('POST', '/owner/queue/walk-ins', { name: 'Guest Three' }, owner.token, idem()), 'walk-in #5');
  const w3 = r.board.waiting.find((x) => x.token === 5);
  r = must(await api('POST', `/owner/queue/entries/${w3.id}/remove`, { reason: 'DUPLICATE' }, owner.token, idem()), 'Remove #5');
  const removed = r.board.doneRemoved.find((x) => x.id === w3.id);
  check('#5 under "Done & removed today", restorable', removed?.state === 'REMOVED' && removed.removalReason === 'DUPLICATE' && removed.canRestore, removed);
  r = must(await api('POST', `/owner/queue/entries/${w3.id}/restore`, {}, owner.token, idem()), 'Restore #5');
  check('#5 back in the line', r.board.waiting.some((x) => x.id === w3.id) && !r.board.doneRemoved.some((x) => x.id === w3.id), r.board.waiting);
  expectErr(await api('POST', `/owner/queue/entries/${w1Id}/remove`, {}, owner.token, idem()), 409, 'INVALID_TRANSITION', 'remove a completed entry');

  console.log('\nOne active entry across salons (BR-11, I5, A25)');
  const j3 = must(await api('POST', `/salons/${salon2.id}/queue/join`, { fix: fix(north(salon2Pt, 400)), notificationsOk: true }, c3.token, idem()), 'customer 3 joins salon 2');
  expectErr(await api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 400)), notificationsOk: true }, c3.token, idem()), 409, 'ALREADY_IN_QUEUE', 'customer 3 joins salon 1 too');
  const [ra, rb] = await Promise.all([
    api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 450)), notificationsOk: true }, c5.token, idem()),
    api('POST', `/salons/${salon2.id}/queue/join`, { fix: fix(north(salon2Pt, 450)), notificationsOk: true }, c5.token, idem()),
  ]);
  check('two simultaneous joins at two salons: exactly one succeeds', [ra.status, rb.status].sort().join() === '200,409' && [code(ra), code(rb)].includes('ALREADY_IN_QUEUE'), [ra.status, rb.status, code(ra), code(rb)]);
  const c2Entry = ra.status === 200 ? ra.body.entry : rb.body.entry;
  must(await api('POST', `/entries/${c2Entry.entryId}/leave`, undefined, c5.token), 'customer 5 leaves');
  iv = must(await api('POST', `/entries/${j3.entry.entryId}/leave`, undefined, c3.token), 'customer 3 leaves salon 2');
  check('LEFT releases the lock', iv.state === 'LEFT');
  const j3b = must(await api('POST', `/salons/${salon.id}/queue/join`, { fix: fix(north(salonPt, 400)), notificationsOk: true }, c3.token, idem()), 'customer 3 now joins salon 1');
  expectErr(await api('POST', `/salons/${salon2.id}/queue/join`, { fix: fix(north(salon2Pt, 400)), notificationsOk: true }, c3.token, idem()), 409, 'ALREADY_IN_QUEUE', 'and cannot rejoin salon 2 meanwhile');

  console.log('\nAdmin config with a lock (ADM-02, BR-24, SAL-05)');
  const t3 = Date.now();
  must(await api('PUT', '/admin/config/global/queue.auto_call', { value: false, locked: true, note: 'Pilot: manual calls' }, admin), 'admin locks auto_call = false (global)');
  let oc = must(await api('GET', '/owner/config', undefined, owner.token), 'owner settings');
  const ac = oc.items.find((x) => x.key === 'queue.auto_call');
  check('owner sees "Set by QCut" (locked, false)', ac.locked && ac.value === false && ac.source === 'GLOBAL_LOCKED', ac);
  expectErr(await api('PUT', '/owner/config/queue.auto_call', { value: true }, owner.token, pinH), 403, 'CONFIG_LOCKED', 'owner overrides a locked key');
  const cfgEv = await ownerSock.waitFor('config', () => true, 3000, t3);
  check('config change pushed live to clients', cfgEv?.values?.['queue.auto_call'] === false, cfgEv);
  r = await api('POST', '/owner/queue/call-next', {}, owner.token, idem());
  check('Call next is allowed once auto-call is off', r.status === 200 || ['NO_CALLABLE_ENTRY', 'NO_FREE_CHAIR'].includes(code(r)), r.body);
  expectErr(await api('PUT', '/owner/config/queue.max_per_chair', { value: 20 }, owner.token, pinH), 400, 'ABOVE_ADMIN_VALUE', 'owner raises a lower-only key');
  expectErr(await api('PUT', '/owner/config/queue.missed_grace_min', { value: 1 }, owner.token, pinH), 400, 'OUT_OF_RANGE', 'owner grace below the minimum');
  expectErr(await api('PUT', '/owner/config/queue.join_radius_km', { value: 3 }, owner.token, pinH), 403, 'NOT_OWNER_EDITABLE', 'owner edits an admin-only key');
  oc = must(await api('PUT', '/owner/config/queue.max_per_chair', { value: 6 }, owner.token, pinH), 'owner lowers the line limit to 6');
  check('owner value in force', oc.items.find((x) => x.key === 'queue.max_per_chair').value === 6);
  const sc = must(await api('GET', `/admin/config/salons/${salon.id}`, undefined, admin), 'admin sees effective config with sources');
  const mpc = sc.items.find((x) => x.key === 'queue.max_per_chair');
  check('effective value 6 from SALON_OWNER', mpc.value === 6 && mpc.source === 'SALON_OWNER' && mpc.ownerValue === 6, mpc);
  expectErr(await api('PUT', '/admin/config/global/queue.missed_grace_min', { value: 99, note: 'bad' }, admin), 400, 'OUT_OF_RANGE', 'admin value out of range');
  must(await api('DELETE', '/admin/config/global/queue.auto_call', { note: 'End of pilot test' }, admin), 'admin removes the lock');
  const hi = must(await api('GET', '/admin/config/history?key=queue.max_per_chair', undefined, admin), 'config history');
  const ownerChange = hi.items.find((x) => x.scopeId === salon.id && x.source === 'OWNER');
  check('history records the owner change', !!ownerChange, hi.items.slice(0, 3));
  const rv = must(await api('POST', `/admin/config/history/${ownerChange.id}/revert`, { note: 'Revert test' }, admin), 'admin reverts the owner change');
  check('reverted to the default', rv.value === 10 && rv.source === 'DEFAULT', rv);

  console.log('\nOwner offline freeze (BR-16, A10) — waits for the sweeper');
  must(await api('PUT', '/admin/config/global/presence.ping_after_min', { value: 1, note: 'smoke: fast presence' }, admin), 'presence ping after 1 min (temporary)');
  must(await api('PUT', '/admin/config/global/presence.freeze_after_min', { value: 1, note: 'smoke: fast presence' }, admin), 'freeze after 1 min (temporary)');
  must(await api('POST', '/owner/presence/heartbeat', { deviceId: owner.device.deviceId, foreground: true }, owner.token), 'last heartbeat before going silent');
  const silentFrom = Date.now();
  process.stdout.write('        owner silent; waiting for the freeze ');
  const tick = setInterval(() => process.stdout.write('.'), 5000);
  const frozen = await ownerSock.waitFor('board', (d) => d.board.frozen === true, 100_000, silentFrom);
  clearInterval(tick);
  console.log(` ${Math.round((Date.now() - silentFrom) / 1000)} s`);
  check('board pushed with frozen = true after 1 min of silence', !!frozen, frozen && { frozen: frozen.board.frozen });
  const pubNow = must(await api('GET', `/salons/${salon.id}`), 'public salon detail while frozen');
  check('salon card says "Salon not responding"', pubNow.today?.status === 'NOT_RESPONDING', pubNow.today);
  const c3v = must(await api('GET', '/me/entry', undefined, c3.token), 'customer view while frozen').entry;
  check('customer banner NOT_RESPONDING', c3v.banners.includes('NOT_RESPONDING'), c3v.banners);
  expectErr(await api('POST', '/owner/presence/ping-ack', { deviceId: owner.device.deviceId, pingId: 'no-such-ping' }, owner.token), 404, 'NOT_FOUND', 'ping-ack with an unknown ping');
  const hb = must(await api('POST', '/owner/presence/heartbeat', { deviceId: owner.device.deviceId, foreground: true, boardMode: true }, owner.token), 'owner comes back (heartbeat)');
  check('heartbeat unfreezes', hb.frozen === false && hb.queueDayId === opened.board.queueDayId, hb);
  // Restore freeze first: ping (1) must never end up after not responding (steps stay in order).
  must(await api('DELETE', '/admin/config/global/presence.freeze_after_min', { note: 'smoke done' }, admin), 'restore presence.freeze_after_min');
  must(await api('DELETE', '/admin/config/global/presence.ping_after_min', { note: 'smoke done' }, admin), 'restore presence.ping_after_min');

  // Device limit runs here: more than 30 s after the sign-up OTP (resend gap).
  // Device limit: a customer has 1 device (AUTH-02).
  {
    const s = must(await api('POST', '/auth/otp/send', { phone: c3.phone }), 'customer OTP on a second phone');
    const d2 = device(c3.phone);
    expectErr(await api('POST', '/auth/otp/verify', { challengeId: s.challengeId, code: s.devOtp, device: d2 }), 409, 'DEVICE_LIMIT', 'second customer device');
    const v = must(await api('POST', '/auth/devices/revoke-others', { challengeId: s.challengeId, code: s.devOtp, device: d2 }), 'POST /auth/devices/revoke-others signs out the other device');
    expectErr(await api('GET', '/me', undefined, c3.token), 401, 'UNAUTHENTICATED', 'old device session revoked');
    c3.token = v.tokens.accessToken;
    c3.device = d2;
  }

  console.log('\nClose, purge and the sealed log (QUE-07, BR-22, ADM-09)');
  const sum = must(await api('GET', '/owner/queue/summary', undefined, owner.token), 'day summary');
  check('summary names app customers on their way (A13)', sum.appOnTheWay.includes(j3b.entry.token) && sum.completed >= 2, sum);
  expectErr(await api('POST', '/owner/queue/close', { mode: 'NOW' }, owner.token, idem()), 403, 'PIN_REQUIRED', 'Close now without PIN');
  expectErr(await api('DELETE', '/me', { confirm: true }, owner.token, pinH), 409, 'DELETE_BLOCKED_QUEUE_OPEN', 'owner deletion while the queue is open');
  r = must(await api('POST', '/owner/queue/close', { mode: 'NOW', pinToken: pin }, owner.token, idem()), 'Close now (with PIN)');
  check('day CLOSED, walk-in names purged from the board', r.board.status === 'CLOSED' && !JSON.stringify(r.board).includes('Guest One'), r.board.status);
  const c3c = must(await api('GET', '/me/entry', undefined, c3.token), 'customer 3 after close').entry;
  check('waiting customer → REMOVED (Day closed)', c3c.state === 'REMOVED' && c3c.removalReason === 'DAY_CLOSED', c3c);
  const closedBoard = must(await api('GET', '/owner/queue', undefined, owner.token), 'GET /owner/queue after close');
  check("today's CLOSED day with its summary (Reopen reachable)", closedBoard.status === 'CLOSED' && closedBoard.summary?.completed >= 2, { status: closedBoard.status, summary: closedBoard.summary });
  r = must(await api('POST', '/owner/queue/reopen', {}, owner.token, idem()), 'same-day Reopen');
  check('reopened, tokens continue', r.board.status === 'OPEN', r.board.status);
  must(await api('POST', '/owner/queue/close', { mode: 'SERVE_REMAINING' }, owner.token, idem()), 'Serve remaining, then close');
  const comp = await adminLogin('compliance@qcut.local', 'Admin@1234');
  const creq = must(await api('POST', '/admin/compliance/requests', { externalRef: `SMOKE-${Date.now()}`, purpose: 'SEVENTH_SCHEDULE_STATE', note: 'Smoke test request' }, admin), 'compliance request');
  expectErr(await api('GET', `/admin/compliance/records?requestId=${creq.id}`, undefined, admin), 403, 'COMPLIANCE_REQUEST_REQUIRED', 'read before approval (refused + alerted)');
  expectErr(await api('POST', `/admin/compliance/requests/${creq.id}/approve`, { note: 'self' }, admin), 403, 'FORBIDDEN', 'requester cannot approve own request');
  const pend = must(await api('GET', '/admin/compliance/requests', undefined, comp), 'approver lists requests');
  check('pending request visible to the other reader', pend.items.some((x) => x.id === creq.id && x.status === 'PENDING'));
  must(await api('POST', `/admin/compliance/requests/${creq.id}/approve`, { note: 'Second reader approves' }, comp), 'the other compliance reader approves');
  const recs = must(await api('GET', `/admin/compliance/records?requestId=${creq.id}&kind=QUEUE_PII`, undefined, admin), 'sealed records read');
  check('purged walk-in name is in the sealed log', recs.items.some((x) => JSON.stringify(x.payload).includes('Guest One') && x.payload.queueDayId === opened.board.queueDayId), recs.items.length);
  const audit = must(await api('GET', `/admin/audit?action=COMPLIANCE_READ&targetId=${creq.id}`, undefined, admin), 'audit log');
  check('every sealed-log read is audited', audit.total >= 1);

  console.log('\nAccounts and support (AUTH-04, L1, L2, ADM-05)');
  const cv = must(await api('GET', `/admin/customers?phone=${c2.phone}`, undefined, admin), 'admin exact-phone search');
  check('customer view has entries, no phone', cv.recentEntries.length >= 1 && !JSON.stringify(cv).includes(c2.phone), cv.recentEntries.length);
  const audit2 = must(await api('GET', `/admin/audit?action=CUSTOMER_SEARCH&targetId=${cv.id}`, undefined, admin), 'search audited');
  check('search audit stores the phone as a hash only', audit2.items[0]?.fieldHashes?.phone?.length === 64 && !JSON.stringify(audit2).includes(c2.phone), audit2.items[0]);
  expectErr(await api('POST', `/admin/users/${c3.user.id}/convert-role`, { toRole: 'OWNER', reason: 'Picked the wrong role', ticket: '' }, admin), 400, 'VALIDATION_FAILED', 'role conversion without a ticket');
  must(await api('POST', `/admin/users/${c2.user.id}/convert-role`, { toRole: 'OWNER', reason: 'Picked the wrong role at sign-up', ticket: 'SUP-101' }, admin), 'audited role conversion (L1)');
  expectErr(await api('GET', '/me', undefined, c2.token), 401, 'UNAUTHENTICATED', 'converted user is signed out');
  must(await api('POST', `/admin/users/${c1.user.id}/force-logout`, { note: 'Lost phone' }, admin), 'force logout');
  expectErr(await api('GET', '/me', undefined, c1.token), 401, 'UNAUTHENTICATED', 'forced-out session');
  must(await api('DELETE', '/me', { confirm: true }, c4.token), 'customer deletes the account');
  const s4 = must(await api('POST', '/auth/otp/send', { phone: c4.phone }), 'same phone, OTP again');
  const v4 = must(await api('POST', '/auth/otp/verify', { challengeId: s4.challengeId, code: s4.devOtp, device: device(c4.phone) }), 'verify after deletion');
  check('phone stays bound to CUSTOMER for 30 days', v4.status === 'NEEDS_SIGNUP' && v4.boundRole === 'CUSTOMER', v4);
  expectErr(await api('POST', '/auth/signup', { signupToken: v4.signupToken, role: 'OWNER', language: 'bn', consentVersion: '2026-11' }), 409, 'ROLE_BOUND', 're-register as OWNER');
  must(await api('POST', '/auth/signup', { signupToken: v4.signupToken, role: 'CUSTOMER', language: 'bn', consentVersion: '2026-11', displayName: 'Back Again', ageConfirmed: true }), 're-register as CUSTOMER');
  const dash = must(await api('GET', '/admin/dashboard', undefined, admin), 'admin dashboard tiles');
  check('dashboard tiles incl. completedToday; rate is a fraction', ['salonsOpen', 'peopleWaiting', 'entriesToday', 'appMissedRate7d', 'verificationBacklog', 'completedToday'].every((k) => k in dash) && dash.appMissedRate7d >= 0 && dash.appMissedRate7d <= 1 && dash.completedToday >= 2, dash);
  const fbF = must(await api('GET', `/admin/feedback?salonId=${salon.id}&reported=false`, undefined, admin), 'feedback filter reported=false');
  check('reported=false returns unreported feedback', fbF.items.length === 1 && fbF.items[0].reported === false, fbF.items);

  must(await api('DELETE', '/admin/config/global/otp.ip_hourly_cap', { note: 'smoke done' }, admin), 'restore otp.ip_hourly_cap');
  for (const s of sockets) s.close();
}

main()
  .catch((e) => {
    failed++;
    console.error(`\n  ✗ aborted: ${e.message}`);
  })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });
