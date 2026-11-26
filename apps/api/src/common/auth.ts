import { CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AdminCapability, Role } from '@qcut/shared';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { fail } from './http';
import { PrismaService } from './prisma.service';

/** The authenticated caller. App users (CUSTOMER/OWNER) carry a device row; admins an AdminSession. */
export interface Principal {
  kind: 'USER' | 'ADMIN';
  id: string;
  role: Role;
  /** Device row id (app users) or AdminSession id (admins). */
  sid: string;
  /** Client-generated device id (app users). */
  deviceId: string | null;
  /** Owner's salon (read fresh from the DB on every request). */
  salonId: string | null;
  caps: AdminCapability[];
  language: string;
}

export interface AccessClaims {
  sub: string;
  role: Role;
  sid: string;
  salonId?: string;
  caps?: AdminCapability[];
  typ: 'access';
}

export const IS_PUBLIC = 'qcut:isPublic';
/** No login needed (an Authorization header is still parsed when present). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const ROLES_KEY = 'qcut:roles';
/** Restrict to JWT roles (CUSTOMER, OWNER, SUPER_ADMIN, AGENT). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal => ctx.switchToHttp().getRequest().user);
export const OptionalUser = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal | null => ctx.switchToHttp().getRequest().user ?? null);

export function signAccessToken(c: Omit<AccessClaims, 'typ'>): string {
  return jwt.sign({ ...c, typ: 'access' }, config.jwtAccessSecret, { expiresIn: config.accessTtlSeconds });
}

export type VerifyResult = { ok: true; claims: AccessClaims } | { ok: false; code: 'TOKEN_EXPIRED' | 'UNAUTHENTICATED' };

export function verifyAccessToken(token: string): VerifyResult {
  try {
    const c = jwt.verify(token, config.jwtAccessSecret) as AccessClaims;
    return c.typ === 'access' ? { ok: true, claims: c } : { ok: false, code: 'UNAUTHENTICATED' };
  } catch (e) {
    return { ok: false, code: e instanceof jwt.TokenExpiredError ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED' };
  }
}

const lastTouch = new Map<string, number>();
function shouldTouch(key: string, everyMs: number): boolean {
  const now = Date.now();
  if ((lastTouch.get(key) ?? 0) + everyMs > now) return false;
  lastTouch.set(key, now);
  return true;
}

/**
 * Load the principal behind a token. Role, status, device and salon are read fresh so revocations,
 * blocks and role conversions apply immediately (NFR-09).
 */
export async function loadPrincipal(prisma: PrismaService, claims: AccessClaims): Promise<Principal | 'BLOCKED' | 'EXPIRED' | null> {
  if (claims.role === 'SUPER_ADMIN' || claims.role === 'AGENT') {
    const s = await prisma.adminSession.findUnique({ where: { id: claims.sid }, include: { admin: true } });
    if (!s || s.revokedAt || !s.admin.active || s.adminId !== claims.sub) return null;
    const idleMs = config.adminIdleMinutes * 60_000;
    if (Date.now() - s.lastSeenAt.getTime() > idleMs) return 'EXPIRED';
    if (shouldTouch(`admin:${s.id}`, 15_000)) {
      await prisma.adminSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + idleMs) } });
    }
    return { kind: 'ADMIN', id: s.adminId, role: s.admin.role, sid: s.id, deviceId: null, salonId: null, caps: s.admin.capabilities, language: 'en' };
  }
  const d = await prisma.device.findUnique({ where: { id: claims.sid }, include: { user: { include: { salon: { select: { id: true } } } } } });
  if (!d || d.revokedAt || d.userId !== claims.sub) return null;
  const u = d.user;
  if (u.status === 'DELETED') return null;
  if (u.status === 'BLOCKED') return 'BLOCKED';
  if (shouldTouch(`dev:${d.id}`, 60_000)) await prisma.device.update({ where: { id: d.id }, data: { lastSeenAt: new Date() } });
  return { kind: 'USER', id: u.id, role: u.role, sid: d.id, deviceId: d.deviceId, salonId: u.salon?.id ?? null, caps: [], language: u.language };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const header: string | undefined = req.headers['authorization'];
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    if (token) {
      const v = verifyAccessToken(token);
      if (v.ok) {
        const p = await loadPrincipal(this.prisma, v.claims);
        if (p === 'BLOCKED') {
          if (!isPublic) throw fail('ACCOUNT_BLOCKED');
        } else if (p === 'EXPIRED') {
          if (!isPublic) throw fail('TOKEN_EXPIRED');
        } else if (p) req.user = p;
        else if (!isPublic) throw fail('UNAUTHENTICATED');
      } else if (!isPublic) throw fail(v.code);
    }
    if (isPublic) return true;
    if (!req.user) throw fail('UNAUTHENTICATED');
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    const p = req.user as Principal;
    if (roles?.length && !roles.includes(p.role)) {
      // ADM-04: a field agent hitting a SUPER_ADMIN route gets AGENT_SCOPE.
      throw fail(p.role === 'AGENT' && roles.includes('SUPER_ADMIN') ? 'AGENT_SCOPE' : 'FORBIDDEN');
    }
    return true;
  }
}

/** The client IP (helmet + trust proxy). */
export function clientIp(req: { ip?: string; socket?: { remoteAddress?: string } }): string {
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}
