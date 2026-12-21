import { Logger, Module, type OnApplicationShutdown, Inject } from '@nestjs/common';
import Redis from 'ioredis';
import { AuthModule } from '../auth/auth.module';
import { AppConfigService } from '../config/app-config.service';
import { CoursesModule } from '../courses/courses.module';
import { LiveAttendanceService } from './live-attendance.service';
import { LiveBus } from './live-bus';
import { LiveController, PublicLiveController } from './live.controller';
import { LiveService } from './live.service';
import { ZoomBookingService } from './zoom-booking.service';
import { MemoryZoomCoordination, RedisZoomCoordination, ZOOM_COORDINATION, type ZoomCoordination } from './zoom-coordination';
import { ZoomHostsController } from './zoom-hosts.controller';
import { ZoomWebhookController } from './zoom-webhook.controller';
import { ZoomClient } from './zoom.client';

/** Redis (REDIS_URL) for Zoom tokens and booking locks shared by every API process; memory otherwise. */
function createCoordination(config: AppConfigService): ZoomCoordination {
  const url = config.get('REDIS_URL');
  if (!url) return new MemoryZoomCoordination();
  const redis = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2000,
    keyPrefix: config.get('CACHE_KEY_PREFIX'),
  });
  redis.on('error', (error: Error) => new Logger('ZoomCoordination').debug(`Redis: ${error.message}`));
  return new RedisZoomCoordination(redis);
}

/**
 * Live classes: Zoom meetings and webinars inside the LMS, real-time Q&A, live quizzes,
 * attendance; several Zoom hosts/accounts with automatic host booking.
 * Setup and Zoom credentials: docs/ZOOM-SETUP.md.
 */
@Module({
  imports: [AuthModule, CoursesModule],
  controllers: [LiveController, PublicLiveController, ZoomWebhookController, ZoomHostsController],
  providers: [
    LiveService,
    LiveAttendanceService,
    LiveBus,
    ZoomClient,
    ZoomBookingService,
    { provide: ZOOM_COORDINATION, inject: [AppConfigService], useFactory: createCoordination },
  ],
  exports: [LiveService],
})
export class LiveModule implements OnApplicationShutdown {
  constructor(@Inject(ZOOM_COORDINATION) private readonly coordination: ZoomCoordination) {}

  async onApplicationShutdown(): Promise<void> {
    await this.coordination.close();
  }
}
