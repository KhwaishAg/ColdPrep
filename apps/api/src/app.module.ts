import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';

import { AppConfigModule } from './config/config.module';
import { LoggingModule } from './common/logging/logging.module';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { JobsModule } from './jobs/jobs.module';
import { HealthModule } from './health/health.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AuthenticatedGuard } from './common/decorators/current-user';
import { OriginGuardMiddleware } from './common/origin.middleware';
import { AuditDeletesInterceptor } from './common/interceptors/audit-deletes.interceptor';

// One module per domain (SRS 3.4). They are empty until the step that builds
// them, but they are wired now so a step adds a service rather than restructures
// the application.
import { IdentityModule } from './identity/identity.module';
import { ProfileModule } from './profile/profile.module';
import { OpportunityModule } from './opportunity/opportunity.module';
import { ApplicationModule } from './application/application.module';
import { CampusModule } from './campus/campus.module';
import { OutreachModule } from './outreach/outreach.module';
import { PreparationModule } from './preparation/preparation.module';
import { TasksModule } from './tasks/tasks.module';
import { CalendarModule } from './calendar/calendar.module';
import { IntelligenceModule } from './intelligence/intelligence.module';
import { MemoryModule } from './memory/memory.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { SearchModule } from './search/search.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { InboxModule } from './inbox/inbox.module';
import { FollowUpsModule } from './follow-ups/follow-ups.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrivacyModule } from './privacy/privacy.module';
import { ObservabilityModule } from './observability/observability.module';

@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    PrismaModule,
    CommonModule,
    JobsModule,
    ScheduleModule.forRoot(),

    // SRS 8.2: a baseline rate limit on everything. Authentication and the
    // expensive AI endpoints get tighter limits of their own in 1.1 and 6.1.
    ThrottlerModule.forRoot({
      // Only ever skippable under NODE_ENV=test, for specs that build a lot of data in a burst.
      skipIf: () => process.env.NODE_ENV === 'test' && process.env.DISABLE_RATE_LIMIT === 'true',
      throttlers: [
        { name: 'short', ttl: 1_000, limit: 20 },
        { name: 'long', ttl: 60_000, limit: 300 },
      ],
    }),

    HealthModule,
    ObservabilityModule,

    IdentityModule,
    ProfileModule,
    OpportunityModule,
    ApplicationModule,
    CampusModule,
    OutreachModule,
    PreparationModule,
    TasksModule,
    CalendarModule,
    IntelligenceModule,
    MemoryModule,
    AnalyticsModule,
    SearchModule,
    IntegrationsModule,
    InboxModule,
    FollowUpsModule,
    NotificationsModule,
    PrivacyModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    /*
     * NFR-007: every route requires a session unless it says otherwise with
     * `@Public()`. Protected by default, so a new endpoint is covered the
     * moment it exists rather than when someone remembers to guard it.
     *
     * Ordering matters: the throttler runs first, so an unauthenticated flood
     * is rate-limited before it reaches session resolution.
     */
    { provide: APP_GUARD, useClass: AuthenticatedGuard },
    // SRS 8.2: every delete is audited, whichever service does it.
    { provide: APP_INTERCEPTOR, useClass: AuditDeletesInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginGuardMiddleware).forRoutes('*splat');
  }
}
