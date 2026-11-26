/**
 * Production-safe first-run setup. Never deletes or overwrites anything; safe to run again.
 *
 *   node dist/cli/bootstrap.js                      (in the API container: docker compose run --rm api node dist/cli/bootstrap.js)
 *
 * 1. Inserts the Kolkata pilot reference data that is missing (city, zones, areas, service templates, feedback tags).
 * 2. If no super-admin exists yet, creates one for BOOTSTRAP_ADMIN_EMAIL (no password yet) and prints a one-time
 *    setup link (valid 72 h). The admin opens it, scans the authenticator QR code and chooses a password.
 *    If that account exists but setup was never finished, a fresh link is printed instead.
 *
 * The dev demo seed (prisma/seed.ts) is a different thing: it WIPES every table. Never run it on a real server.
 */
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { AREAS, KOLKATA, TAGS, TEMPLATES, ZONES } from '../reference-data';

const prisma = new PrismaClient();
const log = (s: string) => console.log(`bootstrap: ${s}`);

async function referenceData() {
  let city = await prisma.city.findFirst({ where: { name: KOLKATA.name } });
  if (!city) {
    city = await prisma.city.create({ data: KOLKATA });
    log('created city Kolkata');
  }
  const zoneIds = new Map<string, string>();
  for (const z of ZONES) {
    const row = (await prisma.zone.findUnique({ where: { code: z.code } })) ?? (await prisma.zone.create({ data: { ...z, cityId: city.id } }));
    zoneIds.set(z.code, row.id);
  }
  let areas = 0;
  for (const a of AREAS) {
    const zoneId = zoneIds.get(a.zone)!;
    if (await prisma.area.findFirst({ where: { zoneId, name: a.name } })) continue;
    await prisma.area.create({ data: { zoneId, name: a.name, nameBn: a.nameBn, pinCode: a.pinCode, centroidLat: a.lat, centroidLng: a.lng } });
    areas++;
  }
  let templates = 0;
  for (const [salonType, list] of Object.entries(TEMPLATES) as [keyof typeof TEMPLATES, (typeof TEMPLATES)['MALE']][]) {
    for (const [i, t] of list.entries()) {
      if (await prisma.serviceTemplate.findUnique({ where: { salonType_code: { salonType, code: t.code } } })) continue;
      await prisma.serviceTemplate.create({ data: { ...t, queueable: t.queueable ?? true, salonType, sortOrder: i } });
      templates++;
    }
  }
  let tags = 0;
  for (const t of TAGS) {
    if (await prisma.feedbackTag.findUnique({ where: { code: t.code } })) continue;
    await prisma.feedbackTag.create({ data: t });
    tags++;
  }
  log(`reference data ok (added ${areas} areas, ${templates} service templates, ${tags} feedback tags)`);
}

function setupLink(adminId: string) {
  const token = jwt.sign({ typ: 'admin-setup', sub: adminId }, config.jwtSignupSecret, { expiresIn: 72 * 3600 });
  const web = (process.env.PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');
  return web ? `${web}/setup#token=${token}` : `(open <website>/setup and paste this token) ${token}`;
}

async function firstAdmin() {
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const supers = await prisma.adminUser.findMany({ where: { role: 'SUPER_ADMIN' } });
  const ready = supers.filter((a) => a.active && a.passwordHash !== '');
  if (!email) {
    if (ready.length) log(`${ready.length} super-admin account(s) already set up`);
    else if (supers.length) log(`super-admin setup not finished for ${supers.map((a) => a.email).join(', ')}: set BOOTSTRAP_ADMIN_EMAIL to that address and run again for a new link`);
    else log('no super-admin yet: set BOOTSTRAP_ADMIN_EMAIL and run again');
    return;
  }
  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing?.passwordHash) {
    log(`${email} is already set up; nothing to do (lost access? another super-admin can reset it in Staff)`);
    return;
  }
  if (!existing && ready.length) {
    log(`super-admins already exist; add ${email} from the admin web (Staff) instead`);
    return;
  }
  const admin =
    existing ??
    (await prisma.adminUser.create({ data: { email, role: 'SUPER_ADMIN', capabilities: ['COMPLIANCE_READER'], passwordHash: '', totpSecretEnc: null } }));
  log(`${existing ? 'setup still pending for' : 'created super-admin'} ${email}`);
  log('one-time setup link (valid 72 hours, keep it private):');
  console.log(`\n  ${setupLink(admin.id)}\n`);
}

(async () => {
  await referenceData();
  await firstAdmin();
})()
  .catch((e) => {
    console.error('bootstrap failed:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
