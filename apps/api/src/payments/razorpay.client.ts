import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { safeEqual } from '../common/crypto';
import { AppConfigService } from '../config/app-config.service';

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

export interface RazorpayPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  /** created | authorized | captured | refunded | failed */
  status: string;
  error_description?: string | null;
}

/**
 * Razorpay REST API (orders and payments) and its two signatures. No SDK: the four calls
 * we need are plain HTTPS with basic auth, and the secret never leaves this class.
 */
@Injectable()
export class RazorpayClient {
  constructor(private readonly config: AppConfigService) {}

  get enabled(): boolean {
    return !!this.config.get('RAZORPAY_KEY_ID') && !!this.config.get('RAZORPAY_KEY_SECRET');
  }

  get keyId(): string {
    return this.config.get('RAZORPAY_KEY_ID') ?? '';
  }

  createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<RazorpayOrder> {
    return this.call<RazorpayOrder>('POST', '/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      notes: input.notes,
    });
  }

  fetchPayment(paymentId: string): Promise<RazorpayPayment> {
    return this.call<RazorpayPayment>('GET', `/payments/${encodeURIComponent(paymentId)}`);
  }

  /** Accounts without auto-capture leave payments "authorized" until captured here. */
  capture(paymentId: string, amountPaise: number): Promise<RazorpayPayment> {
    return this.call<RazorpayPayment>(
      'POST',
      `/payments/${encodeURIComponent(paymentId)}/capture`,
      { amount: amountPaise, currency: 'INR' },
    );
  }

  /** Checkout's handler signature: HMAC-SHA256("order_id|payment_id", key secret). */
  checkoutSignatureValid(orderId: string, paymentId: string, signature: string): boolean {
    const secret = this.config.get('RAZORPAY_KEY_SECRET');
    if (!secret) return false;
    const expected = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    return safeEqual(expected, signature);
  }

  /** Webhook signature: HMAC-SHA256(raw body, webhook secret), header X-Razorpay-Signature. */
  webhookSignatureValid(rawBody: Buffer, signature: string | undefined): boolean {
    const secret = this.config.get('RAZORPAY_WEBHOOK_SECRET');
    if (!secret || !signature) return false;
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    return safeEqual(expected, signature);
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!this.enabled) throw new ServiceUnavailableException({ code: 'PAYMENTS_OFF' });
    const auth = Buffer.from(
      `${this.config.get('RAZORPAY_KEY_ID')}:${this.config.get('RAZORPAY_KEY_SECRET')}`,
    ).toString('base64');
    let res: Response;
    try {
      res = await fetch(`${this.config.get('RAZORPAY_API_BASE')}${path}`, {
        method,
        headers: {
          authorization: `Basic ${auth}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ServiceUnavailableException({ code: 'GATEWAY_UNAVAILABLE' });
    }
    const data = (await res.json().catch(() => null)) as
      (T & { error?: { description?: string } }) | null;
    if (!res.ok || !data) {
      // The gateway's message helps the admin; it never contains our secret.
      throw new ServiceUnavailableException({
        code: 'GATEWAY_ERROR',
        message: data?.error?.description ?? `Razorpay ${res.status}`,
      });
    }
    return data;
  }
}
