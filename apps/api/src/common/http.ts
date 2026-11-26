import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger, PipeTransform } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERROR_HTTP_STATUS, ErrorCode, errorText } from '@qcut/shared';
import type { Response } from 'express';
import { ZodError, ZodTypeAny, z } from 'zod';

export type ErrorDetails = Record<string, string | number | boolean | null>;

/**
 * Every non-2xx response is `{ error: { code, message, details? } }` (docs/API.md). The HTTP status
 * comes from ERROR_HTTP_STATUS[code]; `message` is English and clients localise by code.
 */
export class ApiError extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    public readonly details?: ErrorDetails,
    message?: string,
  ) {
    super(
      { error: { code, message: message ?? errorText('en', code, details as Record<string, string | number | null>), ...(details ? { details } : {}) } },
      ERROR_HTTP_STATUS[code] ?? 500,
    );
  }
}

export const fail = (code: ErrorCode, details?: ErrorDetails, message?: string) => new ApiError(code, details, message);

export function must<T>(v: T | null | undefined, code: ErrorCode = 'NOT_FOUND'): T {
  if (v === null || v === undefined) throw fail(code);
  return v;
}

/** Codes a zod refinement may raise directly (shared schemas use them as messages). */
const ZOD_CODES = new Set<string>(['INVALID_PHONE', 'PIN_REQUIRED']);

export function zodToApiError(e: ZodError): ApiError {
  const coded = e.issues.find((i) => ZOD_CODES.has(i.message));
  if (coded) return fail(coded.message as ErrorCode, { path: coded.path.join('.') || null });
  const first = e.issues[0];
  return fail('VALIDATION_FAILED', {
    path: first ? first.path.join('.') || 'input' : 'input',
    issue: first?.message ?? 'Invalid input',
    issues: e.issues.length,
  });
}

/** Validate a body/query with a shared zod schema: `@Body(new ZodPipe(schema)) dto`. */
export class ZodPipe<T extends ZodTypeAny> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value ?? {});
    if (!r.success) throw zodToApiError(r.error);
    return r.data;
  }
}

export function parse<T extends ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  return new ZodPipe(schema).transform(value);
}

export function isUniqueViolation(e: unknown, index?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') {
    // Raw-SQL unique violations surface as a generic error carrying the SQLSTATE.
    const msg = e instanceof Error ? e.message : String(e);
    return /23505|unique constraint/i.test(msg) && (!index || msg.includes(index));
  }
  if (!index) return true;
  const target = (e.meta as { target?: unknown } | undefined)?.target;
  return String(target ?? e.message).includes(index) || e.message.includes(index);
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') return;
    const res = host.switchToHttp().getResponse<Response>();
    const send = (e: ApiError) => res.status(e.getStatus()).json(e.getResponse());
    if (exception instanceof ApiError) return send(exception);
    if (exception instanceof ZodError) return send(zodToApiError(exception));
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        if (isUniqueViolation(exception, 'one_active_per_customer')) return send(fail('ALREADY_IN_QUEUE'));
        return send(fail('VALIDATION_FAILED', { reason: 'DUPLICATE' }));
      }
      if (exception.code === 'P2025') return send(fail('NOT_FOUND'));
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 404) return send(fail('NOT_FOUND'));
      if (status === 401) return send(fail('UNAUTHENTICATED'));
      if (status === 403) return send(fail('FORBIDDEN'));
      if (status === 429) return send(fail('RATE_LIMITED'));
      if (status >= 400 && status < 500) return send(fail('VALIDATION_FAILED', { reason: exception.message }));
    }
    this.log.error(exception instanceof Error ? exception.stack : String(exception));
    return send(fail('INTERNAL'));
  }
}
