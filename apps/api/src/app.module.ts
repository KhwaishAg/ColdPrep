import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';

import { AppConfigModule } from './config/config.module';
import { LoggingModule } from './common/logging/logging.module';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaService } from './prisma/prisma.service';
import { CommonModule } from './common/common.module';
import { JobsModule } from './jobs/jobs.module';
import { HealthModule } from './health/health.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createDevAuthMiddleware } from './common/dev-auth.middleware';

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
      throttlers: [
        { name: 'short', ttl: 1_000, limit: 20 },
        { name: 'long', ttl: 60_000, limit: 300 },
      ],
    }),

    HealthModule,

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
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  constructor(private readonly prisma: PrismaService) {}

  configure(consumer: MiddlewareConsumer): void {
    // Development-only stand-in until step 1.1. It checks NODE_ENV and an
    // explicit opt-in flag itself, and does nothing without both.
    consumer.apply(createDevAuthMiddleware(this.prisma)).forRoutes('*');
  }
}
