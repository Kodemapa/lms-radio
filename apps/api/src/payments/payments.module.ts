import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CoursesModule } from '../courses/courses.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RazorpayClient } from './razorpay.client';

/** Course payments through Razorpay (LMS-20). Keys: RAZORPAY_* in apps/api/.env. */
@Module({
  imports: [AuthModule, CoursesModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, RazorpayClient],
})
export class PaymentsModule {}
