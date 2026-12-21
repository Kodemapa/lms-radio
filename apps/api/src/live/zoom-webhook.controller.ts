import { Body, Controller, Headers, HttpCode, Logger, Post, Req, UnauthorizedException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { type Request } from 'express';
import { LiveService } from './live.service';
import { ZoomClient } from './zoom.client';

interface ZoomEvent {
  event?: string;
  payload?: { plainToken?: string; object?: unknown };
}

/**
 * Zoom event subscription endpoint (`<PUBLIC_API_URL>/zoom/webhook`), shared by every Zoom
 * account's app. Every request must carry a valid `x-zm-signature` over the raw body (one of
 * the configured secret tokens, 5-minute replay window); anything else is refused before it
 * is read. Handles meeting.* and webinar.* events.
 */
@ApiExcludeController()
@SkipThrottle()
@Controller('zoom')
export class ZoomWebhookController {
  private readonly logger = new Logger(ZoomWebhookController.name);

  constructor(
    private readonly zoom: ZoomClient,
    private readonly live: LiveService,
  ) {}

  @Post('webhook')
  @HttpCode(200)
  async receive(
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: ZoomEvent,
    @Headers('x-zm-request-timestamp') timestamp?: string,
    @Headers('x-zm-signature') signature?: string,
  ): Promise<unknown> {
    const raw = req.rawBody?.toString('utf8') ?? '';
    // Each Zoom account's app signs with its own secret token: find the one that matches.
    const secret = this.zoom.webhookSecret(raw, timestamp, signature);
    if (!secret) throw new UnauthorizedException();
    if (body.event === 'endpoint.url_validation' && typeof body.payload?.plainToken === 'string') {
      return this.zoom.urlValidation(body.payload.plainToken, secret);
    }
    try {
      await this.live.handleZoomEvent(body.event ?? '', body.payload);
    } catch (error) {
      // Zoom retries failed deliveries; log and acknowledge so one bad event can't loop.
      this.logger.error(`Zoom event ${body.event ?? '?'} failed`, error as Error);
    }
    return { ok: true };
  }
}
