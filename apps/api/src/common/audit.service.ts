import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RETENTION_DAYS } from '@qcut/shared';
import { config } from '../config';
import { aesDecrypt, aesEncrypt, piiHash } from './crypto';
import { Db, PrismaService } from './prisma.service';

type ActorType = 'CUSTOMER' | 'OWNER' | 'ADMIN' | 'SYSTEM';

/**
 * Audit log (ADM-08): every admin write. Personal-data fields are stored as { field: HMAC-SHA256 }
 * only (BR-22); `meta` holds IDs and non-personal values.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(
    db: Db | null,
    a: { actorType: ActorType; actorId: string | null; action: string; targetType: string; targetId?: string | null; pii?: Record<string, string | null | undefined>; meta?: Record<string, unknown> },
  ) {
    const fieldHashes: Record<string, string> = {};
    for (const [k, v] of Object.entries(a.pii ?? {})) if (v) fieldHashes[k] = piiHash(v);
    await (db ?? this.prisma).auditLog.create({
      data: {
        actorType: a.actorType,
        actorId: a.actorId,
        action: a.action,
        targetType: a.targetType,
        targetId: a.targetId ?? null,
        fieldHashes,
        meta: (a.meta ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}

/**
 * Sealed compliance log (ADM-09, DPDP Rule 8(3)): AES-256-GCM, append-only (DB triggers), erased
 * one year after processing by the purge job.
 */
@Injectable()
export class SealedService {
  private readonly log = new Logger('Sealed');
  constructor(private readonly prisma: PrismaService) {}

  async write(db: Db | null, kind: string, subject: string | null, payload: unknown, processedAt = new Date()) {
    await (db ?? this.prisma).sealedRecord.create({
      data: {
        kind,
        subjectHash: subject ? piiHash(subject) : null,
        payloadEnc: new Uint8Array(aesEncrypt(JSON.stringify(payload), 'sealed')),
        keyId: config.sealedLogKeyId,
        processedAt,
        eraseAt: new Date(processedAt.getTime() + RETENTION_DAYS.sealedLog * 86_400_000),
      },
    });
  }

  decrypt(blob: Uint8Array): unknown {
    try {
      return JSON.parse(aesDecrypt(blob, 'sealed').toString('utf8'));
    } catch (e) {
      this.log.error(`Sealed record could not be decrypted: ${String(e)}`);
      return null;
    }
  }
}
