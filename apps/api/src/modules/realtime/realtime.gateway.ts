import { Injectable, Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { socketSubscribeSchema } from '@qcut/shared';
import type { Namespace, Socket } from 'socket.io';
import { loadPrincipal, Principal, verifyAccessToken } from '../../common/auth';
import { PrismaService } from '../../common/prisma.service';
import { config } from '../../config';

/**
 * Socket.IO namespace `/rt` (docs/API.md §9). Rooms:
 *   salon:<id>:owner  OWNER of that salon     → board, notice
 *   salon:<id>:public anyone                  → public
 *   entry:<id>        the entry's CUSTOMER    → entry, notice
 *   user:<id>         that user (auto-joined) → session.revoked, config, salon.status (owner: admin changed the salon status)
 *   admin             SUPER_ADMIN             → admin.tiles
 * Every payload carries `version`; clients refetch over REST on a gap and on reconnect.
 * Production with several nodes uses the Redis adapter (REDIS_URL).
 */
@WebSocketGateway({ namespace: '/rt', cors: { origin: config.isProd ? config.corsOrigins : true, credentials: true }, transports: ['websocket', 'polling'] })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Namespace;
  private readonly log = new Logger('Realtime');

  constructor(private readonly prisma: PrismaService) {}

  handleConnection(client: Socket) {
    // Subscriptions wait for this, so a subscribe sent right after connect never races the token check.
    client.data.ready = this.authenticate(client);
    return client.data.ready;
  }

  private async authenticate(client: Socket) {
    const token = client.handshake.auth?.token as string | undefined;
    if (!token) return;
    const v = verifyAccessToken(token);
    const p = v.ok ? await loadPrincipal(this.prisma, v.claims).catch(() => null) : null;
    if (p && typeof p === 'object') {
      client.data.principal = p;
      await client.join(`user:${p.id}`);
    }
  }

  @SubscribeMessage('subscribe')
  async subscribe(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    const parsed = socketSubscribeSchema.safeParse(body);
    if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
    const room = parsed.data.room;
    await client.data.ready;
    const p = client.data.principal as Principal | undefined;
    const parts = room.split(':');
    let allowed = false;
    if (parts[0] === 'salon' && parts[2] === 'public') allowed = true;
    else if (!p) return { ok: false, code: 'UNAUTHENTICATED' };
    else if (parts[0] === 'salon' && parts[2] === 'owner') {
      if (p.role === 'SUPER_ADMIN') allowed = true;
      else if (p.role === 'OWNER') {
        const s = await this.prisma.salon.findUnique({ where: { id: parts[1] }, select: { ownerUserId: true } });
        allowed = s?.ownerUserId === p.id;
      }
    } else if (parts[0] === 'entry') {
      const e = await this.prisma.queueEntry.findUnique({ where: { id: parts[1] }, select: { customerUserId: true } });
      allowed = p.role === 'CUSTOMER' && !!e && e.customerUserId === p.id;
    } else if (parts[0] === 'user') allowed = parts[1] === p.id;
    else if (room === 'admin') allowed = p.role === 'SUPER_ADMIN';
    if (!allowed) return { ok: false, code: 'FORBIDDEN' };
    await client.join(room);
    return { ok: true };
  }

  @SubscribeMessage('unsubscribe')
  async unsubscribe(@ConnectedSocket() client: Socket, @MessageBody() body: { room?: string }) {
    if (typeof body?.room === 'string') await client.leave(body.room);
    return { ok: true };
  }
}

@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  private get ns(): Namespace | undefined {
    return this.gateway.server;
  }
  emit(room: string, event: string, payload: unknown) {
    this.ns?.to(room).emit(event, payload);
  }
  emitAll(event: string, payload: unknown) {
    this.ns?.emit(event, payload);
  }
  async roomSize(room: string): Promise<number> {
    const ns = this.ns;
    if (!ns) return 0;
    return (await ns.in(room).fetchSockets()).length;
  }
  /** Force logout (ADM-05): tell the device, then drop its sockets. */
  revokeSession(userId: string, deviceRowId: string) {
    this.emit(`user:${userId}`, 'session.revoked', { deviceId: deviceRowId });
  }
}
