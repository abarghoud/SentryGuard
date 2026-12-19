import { Module } from '@nestjs/common';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule, LoggerErrorInterceptor } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { KafkaService } from './messaging/kafka/kafka.service';
import { TelemetryMessageHandlerService } from './telemetry/handlers/telemetry-message-handler.service';
import { TelemetryValidationService } from './telemetry/services/telemetry-validation.service';
import { SentryAlertHandlerService } from './alerts/sentry/sentry-alert-handler.service';
import { BreakInAlertHandlerService } from './alerts/break-in/break-in-alert-handler.service';
import { BreakInEventTrackerService } from './alerts/break-in/break-in-event-tracker.service';
import { VehicleBreakInDetectionSettingsService } from './alerts/break-in/vehicle-break-in-detection-settings.service';
import { BreakInDetectionGroupResolver } from './alerts/break-in/break-in-detection-group-resolver.service';
import { UserAlertRecorder } from './alerts/common/user-alert-recorder.service';
import { VehicleLocationModule } from './alerts/quiet-locations/vehicle-location.module';
import { VehicleLocationTracker } from './alerts/quiet-locations/vehicle-location-tracker.service';
import { QuietLocationsModule } from './quiet-locations/quiet-locations.module';
import { CounterMeasureNotifierService } from './alerts/break-in/counter-measure-notifier.service';
import { LateSentryBacklog } from './alerts/sentry/late-sentry-backlog.service';
import { LateSentryDetectionRepository } from './alerts/sentry/late-sentry-detection.repository';
import { LateSentrySummaryNotifier } from './alerts/sentry/late-sentry-summary-notifier.service';
import { LateSentrySummaryScheduler } from './alerts/sentry/late-sentry-summary-scheduler.service';
import { SentryAwarePaceTracker } from './alerts/sentry/sentry-aware-pace-tracker.service';
import { lateSentryDetectionRepositoryRequirementsSymbol } from './alerts/interfaces/late-sentry-detection-repository.requirements';
import { VehicleOwnerRepository } from './alerts/common/vehicle-owner.repository';
import { vehicleOwnerRepositoryRequirementsSymbol } from './alerts/interfaces/vehicle-owner-repository.requirements';
import { SentryModeStateTrackerService } from './offensive-response/sentry-mode-state-tracker.service';
import { VehicleAlertNotifierService } from './alerts/common/vehicle-alert-notifier.service';
import { UserAlertNotificationService } from './alerts/common/user-alert-notification.service';
import { AlertChannelDeliveryService } from './alerts/common/alert-channel-delivery.service';
import { VehicleAlertSoundResolverService } from './alerts/common/vehicle-alert-sound-resolver.service';
import { OffensiveResponseModule } from './offensive-response/offensive-response.module';
import { VehicleAlertSoundsModule } from './vehicle-alert-sounds/vehicle-alert-sounds.module';
import { BreakInDetectionModule } from './break-in-detection/break-in-detection.module';
import { AlertsModule } from './alerts/alerts.module';
import { NotificationsModule } from './notifications/notifications.module';
import { TelemetryEventHandlerSymbol } from './telemetry/interfaces/telemetry-event-handler.interface';
import { kafkaMessageHandler } from './messaging/kafka/interfaces/message-handler.interface';
import { AuthModule } from './auth/auth.module';
import { ConsentModule } from './consent/consent.module';
import { TelemetryModule } from './telemetry/telemetry.module';
import { TelegramModule } from './telegram/telegram.module';
import { UserModule } from './user/user.module';
import { RedirectModule } from './redirect/redirect.module';
import { TeslaPublicKeyModule } from './tesla-public-key/tesla-public-key.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { SupportersModule } from './supporters/supporters.module';
import { CloudflareThrottlerGuard } from '../common/guards/cloudflare-throttler.guard';
import { LogContextInterceptor } from '../common/interceptors/log-context.interceptor';
import { TokenRevokedExceptionFilter } from '../common/filters/token-revoked-exception.filter';
import { KafkaLogContextService } from '../common/services/kafka-log-context.service';
import { getDatabaseConfig } from '../config/database.config';
import { getThrottleConfig } from '../config/throttle.config';
import { createOciTransportStream, getPinoConfig } from '../config/pino.config';
import { HealthController } from './health/health.controller';
import { HealthService } from './health/health.service';
import { Vehicle } from '../entities/vehicle.entity';
import { User } from '../entities/user.entity';
import { NotificationPreferences } from '../entities/notification-preferences.entity';
import { PushDeviceToken } from '../entities/push-device-token.entity';
import { AlertEvent } from '../entities/alert-event.entity';
import { LateSentryDetection } from '../entities/late-sentry-detection.entity';
import { RetryManager } from './shared/retry-manager.service';
import { GracefulShutdownService } from './shared/graceful-shutdown.service';
import { NotificationQueueService } from './notifications/notification-queue.service';
import { TokenBucketRateLimiterService } from '../common/services/token-bucket-rate-limiter.service';
import { NotificationSweeperService } from './notifications/notification-sweeper.service';
import { AlertNotifierRegistry } from './alerts/common/alert-notifier.registry';
import { DistributedLockService } from '../common/services/distributed-lock.service';
import { LogFlushService } from '../common/services/log-flush.service';
import {
  NOTIFICATION_QUEUE_SIZE,
  NOTIFICATION_WORKER_COUNT,
  TELEGRAM_NOTIFICATION_RATE_LIMIT_PER_SECOND,
} from '../config/notification-queue.config';

const ociTransportStream = createOciTransportStream();

@Module({
  imports: [
    LoggerModule.forRoot(getPinoConfig(ociTransportStream)),
    TypeOrmModule.forRoot(getDatabaseConfig()),
    TypeOrmModule.forFeature([Vehicle, User, NotificationPreferences, PushDeviceToken, AlertEvent, LateSentryDetection]),
    ScheduleModule.forRoot(),
    AuthModule,
    TelemetryModule,
    ConsentModule,
    TelegramModule,
    UserModule,
    RedirectModule,
    TeslaPublicKeyModule,
    OnboardingModule,
    OffensiveResponseModule,
    VehicleAlertSoundsModule,
    BreakInDetectionModule,
    QuietLocationsModule,
    VehicleLocationModule,
    AlertsModule,
    NotificationsModule,
    SupportersModule,
    ThrottlerModule.forRoot([getThrottleConfig()]),
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    HealthService,
    KafkaService,
    {
      provide: LogFlushService,
      useFactory: () => new LogFlushService(ociTransportStream),
    },
    GracefulShutdownService,
    TelemetryMessageHandlerService,
    {
      provide: RetryManager,
      useFactory: () => new RetryManager(
        parseInt(process.env.KAFKA_MESSAGE_MAX_RETRIES || '3'),
        parseInt(process.env.KAFKA_MESSAGE_RETRY_BASE_DELAY || '1000'),
        parseInt(process.env.KAFKA_MESSAGE_RETRY_MAX_DELAY || '30000')
      ),
    },
    {
      provide: TokenBucketRateLimiterService,
      useFactory: () => new TokenBucketRateLimiterService(TELEGRAM_NOTIFICATION_RATE_LIMIT_PER_SECOND),
    },
    {
      provide: NotificationQueueService,
      useFactory: (rateLimiter: TokenBucketRateLimiterService) =>
        new NotificationQueueService(rateLimiter, NOTIFICATION_QUEUE_SIZE, NOTIFICATION_WORKER_COUNT),
      inject: [TokenBucketRateLimiterService],
    },
    DistributedLockService,
    AlertNotifierRegistry,
    NotificationSweeperService,
    TelemetryValidationService,
    VehicleAlertNotifierService,
    UserAlertRecorder,
    UserAlertNotificationService,
    AlertChannelDeliveryService,
    VehicleAlertSoundResolverService,
    SentryAlertHandlerService,
    BreakInAlertHandlerService,
    BreakInEventTrackerService,
    VehicleBreakInDetectionSettingsService,
    BreakInDetectionGroupResolver,
    CounterMeasureNotifierService,
    LateSentryBacklog,
    LateSentrySummaryNotifier,
    LateSentrySummaryScheduler,
    SentryAwarePaceTracker,
    { provide: lateSentryDetectionRepositoryRequirementsSymbol, useClass: LateSentryDetectionRepository },
    { provide: vehicleOwnerRepositoryRequirementsSymbol, useClass: VehicleOwnerRepository },
    {
      provide: kafkaMessageHandler,
      useClass: TelemetryMessageHandlerService,
    },
    {
      provide: TelemetryEventHandlerSymbol,
      useFactory: (
        sentryHandler: SentryAlertHandlerService,
        breakInHandler: BreakInAlertHandlerService,
        sentryModeStateTracker: SentryModeStateTrackerService,
        vehicleLocationTracker: VehicleLocationTracker,
      ) => [sentryHandler, breakInHandler, sentryModeStateTracker, vehicleLocationTracker],
      inject: [SentryAlertHandlerService, BreakInAlertHandlerService, SentryModeStateTrackerService, VehicleLocationTracker],
    },
    KafkaLogContextService,
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggerErrorInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LogContextInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: CloudflareThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: TokenRevokedExceptionFilter,
    },
  ],
})
export class AppModule { }
