import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable, mergeMap } from 'rxjs';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { currentCorrelationId } from '../logging/correlation';
import type { RequestWithUser } from '../decorators/current-user';

/**
 * SRS 8.2: an audit entry for every delete.
 *
 * Done once, for every route, instead of by each service remembering to: any `DELETE` that
 * succeeds for a signed-in student is recorded with what kind of thing it was and its id, never
 * its contents. A new delete endpoint is covered the day it exists, which is the point (the same
 * reason every route is protected by default). A service that has already recorded the delete
 * with more detail in the same request is left alone, so nothing is written twice.
 *
 * Writing the record never fails the request, as with every audit write.
 */
@Injectable()
export class AuditDeletesInterceptor implements NestInterceptor {
  constructor(
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithUser & Request>();
    if (request.method !== 'DELETE' || !request.user) return next.handle();
    const userId = request.user.id;

    // Written before the answer goes back, so the record is there by the time anyone looks.
    return next.handle().pipe(
      mergeMap(async (value: unknown) => {
        await this.record(userId, request);
        return value;
      }),
    );
  }

  private async record(userId: string, request: Request): Promise<void> {
    try {
      const correlationId = currentCorrelationId();
      if (correlationId) {
        const already = await this.prisma.auditEvent.findFirst({
          where: { userId, action: 'RESOURCE_DELETED', correlationId },
          select: { id: true },
        });
        if (already) return;
      }
      const kind = kindOf(request.route?.path ?? request.path);
      const ids = Object.values(request.params ?? {}).filter(
        (v): v is string => typeof v === 'string',
      );
      await this.audit.record({
        userId,
        action: 'RESOURCE_DELETED',
        entityType: kind,
        entityId: ids[ids.length - 1],
        // Where it was, not what it was: no names, subjects or bodies (NFR-013).
        metadata: { route: request.route?.path ?? null },
      });
    } catch {
      // As with every audit write.
    }
  }
}

/** "/tasks/:id" becomes "tasks"; "/memory/rounds/:id/weaknesses/:weaknessId" becomes "memory.rounds.weaknesses". */
function kindOf(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part && !part.startsWith(':'))
      .join('.') || 'resource'
  );
}
