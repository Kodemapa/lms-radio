import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { PaymentsController } from '../src/payments/payments.controller';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayClient } from '../src/payments/razorpay.client';
import { fakeConfig } from '../src/test-utils';

const user = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: 's1',
  role: 'LEARNER' as const,
};
const WEBHOOK_SECRET = 'whsec_e2e';

describe('Payments API (e2e)', () => {
  let app: INestApplication;
  let signedIn = true;
  const payments = {
    config: jest.fn().mockReturnValue({ enabled: true }),
    checkout: jest.fn().mockResolvedValue({ orderId: 'order_1' }),
    verify: jest
      .fn()
      .mockResolvedValue({ status: 'PAID', courseSlug: 'c', receiptNumber: 'GIFS-1' }),
    myPayments: jest.fn().mockResolvedValue({ items: [] }),
    handleWebhook: jest.fn().mockResolvedValue(undefined),
  };
  const guard: CanActivate = {
    canActivate(context: ExecutionContext) {
      if (!signedIn) return false;
      context.switchToHttp().getRequest().user = user;
      return true;
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        { provide: PaymentsService, useValue: payments },
        {
          provide: RazorpayClient,
          useValue: new RazorpayClient(
            fakeConfig({
              RAZORPAY_KEY_ID: 'rzp_test_x',
              RAZORPAY_KEY_SECRET: 's',
              RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
            }),
          ),
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(guard)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterAll(() => app?.close());
  beforeEach(() => {
    jest.clearAllMocks();
    signedIn = true;
  });

  it('tells anyone whether checkout is on', async () => {
    signedIn = false;
    await request(app.getHttpServer()).get('/payments/config').expect(200, { enabled: true });
  });

  it('needs sign-in to start a checkout or see payments', async () => {
    signedIn = false;
    await request(app.getHttpServer()).post('/courses/fetal-medicine/checkout').expect(403);
    await request(app.getHttpServer()).get('/users/me/payments').expect(403);
    expect(payments.checkout).not.toHaveBeenCalled();
  });

  it('never takes an amount from the browser', async () => {
    await request(app.getHttpServer())
      .post('/courses/fetal-medicine/checkout')
      .send({})
      .expect(200);
    expect(payments.checkout).toHaveBeenCalledWith(user, 'fetal-medicine');
  });

  it('validates the verify body and refuses unknown fields', async () => {
    const server = app.getHttpServer();
    await request(server).post('/payments/verify').send({ orderId: 'order_1' }).expect(400);
    await request(server)
      .post('/payments/verify')
      .send({ orderId: 'order_1', paymentId: 'pay_1', signature: 'sig', amount: 1 })
      .expect(400);
    await request(server)
      .post('/payments/verify')
      .send({ orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' })
      .expect(200);
    expect(payments.verify).toHaveBeenCalledWith(user, {
      orderId: 'order_1',
      paymentId: 'pay_1',
      signature: 'sig',
    });
  });

  describe('webhook', () => {
    const body = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1' } } },
    });
    const sign = (raw: string) => createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');

    it('refuses unsigned or tampered events', async () => {
      const server = app.getHttpServer();
      await request(server)
        .post('/payments/razorpay/webhook')
        .set('content-type', 'application/json')
        .send(body)
        .expect(401);
      await request(server)
        .post('/payments/razorpay/webhook')
        .set('content-type', 'application/json')
        .set('x-razorpay-signature', sign(body))
        .send(body.replace('pay_1', 'pay_2'))
        .expect(401);
      expect(payments.handleWebhook).not.toHaveBeenCalled();
    });

    it('accepts a correctly signed event', async () => {
      await request(app.getHttpServer())
        .post('/payments/razorpay/webhook')
        .set('content-type', 'application/json')
        .set('x-razorpay-signature', sign(body))
        .send(body)
        .expect(200);
      expect(payments.handleWebhook).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'payment.captured' }),
      );
    });
  });
});
