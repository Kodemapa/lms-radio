import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Logger,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  type CheckoutOrder,
  type MyPayment,
  type PaymentConfig,
  type PaymentResult,
} from '@obgyn/types';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { type Request } from 'express';
import { type AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PaymentsService, type RazorpayEvent } from './payments.service';
import { RazorpayClient } from './razorpay.client';

export class VerifyPaymentDto {
  @IsString() @MinLength(1) @MaxLength(100) orderId: string;
  @IsString() @MinLength(1) @MaxLength(100) paymentId: string;
  @IsString() @MinLength(1) @MaxLength(200) signature: string;
}

/** Course payments (LMS-20): checkout, verification, my payments and the Razorpay webhook. */
@ApiTags('payments')
@Controller()
export class PaymentsController {
  private readonly logger = new Logger(PaymentsController.name);

  constructor(
    private readonly payments: PaymentsService,
    private readonly razorpay: RazorpayClient,
  ) {}

  @Get('payments/config')
  @ApiOperation({ summary: 'Whether paid checkout is switched on' })
  config(): PaymentConfig {
    return this.payments.config();
  }

  @Post('courses/:slug/checkout')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({ summary: 'Start paying for a course: creates (or reuses) the gateway order' })
  checkout(@CurrentUser() user: AuthUser, @Param('slug') slug: string): Promise<CheckoutOrder> {
    return this.payments.checkout(user, slug.slice(0, 200));
  }

  @Post('payments/verify')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Verify a completed checkout and enrol (idempotent)' })
  verify(@CurrentUser() user: AuthUser, @Body() dto: VerifyPaymentDto): Promise<PaymentResult> {
    return this.payments.verify(user, dto);
  }

  @Get('users/me/payments')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My course payments, newest first' })
  mine(@CurrentUser() user: AuthUser): Promise<{ items: MyPayment[] }> {
    return this.payments.myPayments(user);
  }

  /** Razorpay → us. Signed over the exact bytes received (main.ts keeps rawBody). */
  @Post('payments/razorpay/webhook')
  @HttpCode(200)
  @SkipThrottle()
  @ApiExcludeEndpoint()
  async webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: RazorpayEvent,
    @Headers('x-razorpay-signature') signature?: string,
  ): Promise<{ ok: true }> {
    if (!req.rawBody || !this.razorpay.webhookSignatureValid(req.rawBody, signature))
      throw new UnauthorizedException();
    try {
      await this.payments.handleWebhook(body);
    } catch (error) {
      // Razorpay retries failed deliveries; the page's verify call also fulfils, so log and acknowledge.
      this.logger.error(`Razorpay event ${body.event ?? '?'} failed`, error as Error);
    }
    return { ok: true };
  }
}
