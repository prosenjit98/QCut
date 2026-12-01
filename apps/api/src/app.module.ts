import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditService, SealedService } from './common/audit.service';
import { AuthGuard } from './common/auth';
import { AppConfigService } from './common/config.service';
import { AllExceptionsFilter } from './common/http';
import { PrismaService } from './common/prisma.service';
import { AdminRefController } from './modules/admin/admin-ref.controller';
import { AdminStatsService } from './modules/admin/admin-stats.service';
import { AdminController } from './modules/admin/admin.controller';
import { AgentController } from './modules/agent/agent.controller';
import { AdminAuthController, AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { ConfigWriteService } from './modules/config/config-write.service';
import { DiscoveryController } from './modules/discovery/discovery.controller';
import { FeedbackController } from './modules/feedback/feedback.controller';
import { JobsService } from './modules/jobs/jobs.service';
import { AccountService } from './modules/me/account.service';
import { MeController } from './modules/me/me.controller';
import { PushService, SmsService, WhatsAppService } from './modules/notifications/adapters';
import { NotificationsService } from './modules/notifications/notifications.service';
import { OwnerController } from './modules/owner/owner.controller';
import { AnalyticsController } from './modules/analytics/analytics.controller';
import { AdminReelsController, OwnerReelsController, ReelsController } from './modules/reels/reels.controller';
import { AdminInfoSalonsController, AgentInfoSalonsController, InfoSalonsService } from './modules/info-salons/info-salons.controller';
import { ConsoleController } from './modules/queue/console.controller';
import { CustomerQueueController } from './modules/queue/customer.controller';
import { OwnerPresenceInterceptor } from './modules/queue/presence.interceptor';
import { QueueService } from './modules/queue/queue.service';
import { ViewsService } from './modules/queue/views.service';
import { RealtimeGateway, RealtimeService } from './modules/realtime/realtime.gateway';
import { StorageService } from './modules/storage/storage.service';

/**
 * QCut API. Modules live in src/modules/* (auth, me, discovery, queue console + customer queue +
 * presence, owner salon, feedback, admin, agent, config, notifications, realtime, jobs); shared
 * infrastructure in src/common. Business rules come from @qcut/shared; never re-implement them here.
 */
@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [
    AuthController,
    AdminAuthController,
    MeController,
    DiscoveryController,
    CustomerQueueController,
    ConsoleController,
    OwnerController,
    AnalyticsController,
    ReelsController,
    OwnerReelsController,
    AdminReelsController,
    AdminInfoSalonsController,
    AgentInfoSalonsController,
    FeedbackController,
    AdminController,
    AdminRefController,
    AgentController,
  ],
  providers: [
    PrismaService,
    AppConfigService,
    AuditService,
    InfoSalonsService,
    SealedService,
    StorageService,
    SmsService,
    WhatsAppService,
    PushService,
    NotificationsService,
    RealtimeGateway,
    RealtimeService,
    ViewsService,
    QueueService,
    ConfigWriteService,
    AuthService,
    AccountService,
    AdminStatsService,
    JobsService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: OwnerPresenceInterceptor },
  ],
})
export class AppModule {}
