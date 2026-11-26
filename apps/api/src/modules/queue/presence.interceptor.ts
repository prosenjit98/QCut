import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import type { Principal } from '../../common/auth';
import { QueueService } from './queue.service';

/**
 * BR-16: presence is recorded on every authenticated owner request. Successful queue writes already
 * mark presence inside the engine; everything else (reads, settings, and FAILED commands, D-26)
 * applies `OWNER_PRESENCE` here, throttled to once per 30 s per salon. Never delays the response.
 */
@Injectable()
export class OwnerPresenceInterceptor implements NestInterceptor {
  private readonly log = new Logger('Presence');
  constructor(private readonly queue: QueueService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { user?: Principal }>();
    const touch = () => {
      const u = req.user;
      if (!u || u.role !== 'OWNER' || !u.salonId) return;
      void this.queue.touchPresence(u.salonId, u.id, u.deviceId, 'REQUEST').catch((e) => this.log.debug(String(e)));
    };
    const isQueueWrite = req.method !== 'GET' && (req.path.includes('/owner/queue') || req.path.includes('/owner/presence'));
    return next.handle().pipe(
      tap({
        next: () => {
          if (!isQueueWrite) touch();
        },
        error: () => {
          if (!req.path.includes('/owner/presence')) touch();
        },
      }),
    );
  }
}
