import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CoursesModule } from '../courses/courses.module';
import { LiveAttendanceService } from './live-attendance.service';
import { LiveBus } from './live-bus';
import { LiveController, PublicLiveController } from './live.controller';
import { LiveService } from './live.service';
import { ZoomWebhookController } from './zoom-webhook.controller';
import { ZoomClient } from './zoom.client';

/**
 * Live classes: Zoom meetings inside the LMS, real-time Q&A, live quizzes, attendance.
 * Setup and Zoom credentials: docs/ZOOM-SETUP.md.
 */
@Module({
  imports: [AuthModule, CoursesModule],
  controllers: [LiveController, PublicLiveController, ZoomWebhookController],
  providers: [LiveService, LiveAttendanceService, LiveBus, ZoomClient],
  exports: [LiveService],
})
export class LiveModule {}
