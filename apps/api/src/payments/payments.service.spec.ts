import { createHmac } from 'node:crypto';
import { type AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { type AccessService } from '../courses/access.service';
import { type MailService } from '../mail/mail.service';
import { type PrismaService } from '../prisma/prisma.service';
import { fakeConfig } from '../test-utils';
import { PaymentsService } from './payments.service';
import { RazorpayClient } from './razorpay.client';

const learner: AuthUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: 's1',
  role: 'LEARNER',
};
const other: AuthUser = {
  userId: '22222222-2222-4222-8222-222222222222',
  sessionId: 's2',
  role: 'LEARNER',
};
const SECRET = 'test_key_secret';
const WEBHOOK_SECRET = 'whsec_test';
const sign = (orderId: string, paymentId: string) =>
  createHmac('sha256', SECRET).update(`${orderId}|${paymentId}`).digest('hex');

/** A tiny stand-in for Razorpay's REST API. */
function fakeGateway() {
  const payments = new Map<
    string,
    { id: string; order_id: string; amount: number; currency: string; status: string }
  >();
  let orders = 0;
  const fetchMock = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const json = (status: number, body: unknown) =>
      ({ ok: status < 400, status, json: async () => body }) as Response;
    if (init?.method === 'POST' && path === '/orders') {
      const body = JSON.parse(init.body!) as { amount: number };
      return json(200, {
        id: `order_${++orders}`,
        amount: body.amount,
        currency: 'INR',
        status: 'created',
      });
    }
    const capture = path.match(/^\/payments\/(.+)\/capture$/);
    if (capture) {
      const p = payments.get(capture[1]!)!;
      if (p.status !== 'authorized')
        return json(400, { error: { description: 'already captured' } });
      p.status = 'captured';
      return json(200, p);
    }
    const one = path.match(/^\/payments\/(.+)$/);
    if (one)
      return payments.has(one[1]!)
        ? json(200, payments.get(one[1]!))
        : json(404, { error: { description: 'not found' } });
    return json(404, {});
  });
  return { fetchMock, payments };
}

function setup({ enabled = true, enrolled = false, course = {} as Record<string, unknown> } = {}) {
  const rows: Record<string, unknown>[] = [];
  const enrollments: { userId: string; courseId: string }[] = [];
  const courseRow = {
    id: 'course-1',
    slug: 'fetal-medicine',
    title: 'Fetal Medicine',
    isFree: false,
    pricePaise: 5_000_000,
    discountPricePaise: 4_000_000,
    entranceTestEnabled: false,
    ...course,
  };
  const withCourse = (row: Record<string, unknown> | undefined) =>
    row ? { ...row, course: { slug: courseRow.slug, title: courseRow.title } } : null;
  const prisma = {
    course: { findFirst: jest.fn(async () => courseRow) },
    user: {
      findUniqueOrThrow: jest.fn(async () => ({
        displayName: 'Asha',
        email: 'asha@example.in',
        phone: '+919999999999',
      })),
      findUnique: jest.fn(async () => ({ displayName: 'Asha', email: 'asha@example.in' })),
    },
    payment: {
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: { userId: string; courseId: string; status: string; amountPaise: number };
        }) =>
          rows.find(
            (r) =>
              r.userId === where.userId &&
              r.courseId === where.courseId &&
              r.status === where.status &&
              r.amountPaise === where.amountPaise,
          ) ?? null,
      ),
      findUnique: jest.fn(async ({ where }: { where: { providerOrderId: string } }) =>
        withCourse(rows.find((r) => r.providerOrderId === where.providerOrderId)),
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          status: 'CREATED',
          currency: 'INR',
          providerPaymentId: null,
          paidAt: null,
          createdAt: new Date(),
          ...data,
        };
        rows.push(row);
        return row;
      }),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; status: string };
          data: Record<string, unknown>;
        }) => {
          const row = rows.find((r) => r.id === where.id && r.status === where.status);
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
      ),
      findMany: jest.fn(async () => rows.map(withCourse)),
    },
    enrollment: {
      upsert: jest.fn(async ({ create }: { create: { userId: string; courseId: string } }) =>
        enrollments.push(create),
      ),
    },
  };
  Object.assign(prisma, {
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  });
  const access = {
    isEnrolled: jest.fn(async () => enrolled),
    passedEntrance: jest.fn(async () => false),
  } as unknown as AccessService;
  const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const mail = { enabled: true, sendInBackground: jest.fn() } as unknown as MailService;
  const config = fakeConfig(
    enabled
      ? {
          RAZORPAY_KEY_ID: 'rzp_test_abc',
          RAZORPAY_KEY_SECRET: SECRET,
          RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
          RAZORPAY_API_BASE: 'https://api.razorpay.test/v1',
        }
      : {},
  );
  const razorpay = new RazorpayClient(config);
  const service = new PaymentsService(
    prisma as unknown as PrismaService,
    razorpay,
    access,
    audit,
    mail,
  );
  const gateway = fakeGateway();
  jest.spyOn(global, 'fetch').mockImplementation(gateway.fetchMock as unknown as typeof fetch);
  return { service, razorpay, rows, enrollments, gateway, mail, audit };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'OK';
  } catch (error) {
    return (error as { response?: { code?: string } }).response?.code ?? String(error);
  }
};

afterEach(() => jest.restoreAllMocks());

describe('PaymentsService: checkout', () => {
  it('is off without gateway keys', async () => {
    const { service } = setup({ enabled: false });
    expect(service.config()).toEqual({ enabled: false });
    expect(await code(service.checkout(learner, 'fetal-medicine'))).toBe('PAYMENTS_OFF');
  });

  it('refuses free courses and learners already enrolled', async () => {
    expect(await code(setup({ course: { isFree: true } }).service.checkout(learner, 'x'))).toBe(
      'COURSE_IS_FREE',
    );
    expect(await code(setup({ enrolled: true }).service.checkout(learner, 'x'))).toBe(
      'ALREADY_ENROLLED',
    );
  });

  it('needs a passed entrance test when the course has one', async () => {
    expect(
      await code(setup({ course: { entranceTestEnabled: true } }).service.checkout(learner, 'x')),
    ).toBe('ENTRANCE_REQUIRED');
  });

  it('charges the discount price, set by the server, and reuses the open order', async () => {
    const { service, gateway } = setup();
    const first = await service.checkout(learner, 'fetal-medicine');
    expect(first).toMatchObject({
      amountPaise: 4_000_000,
      currency: 'INR',
      keyId: 'rzp_test_abc',
      orderId: 'order_1',
      prefill: { name: 'Asha' },
    });
    const again = await service.checkout(learner, 'fetal-medicine');
    expect(again.orderId).toBe('order_1');
    expect(gateway.fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('PaymentsService: verify and fulfil', () => {
  async function paidOrder(status = 'captured', amount = 4_000_000) {
    const ctx = setup();
    const order = await ctx.service.checkout(learner, 'fetal-medicine');
    ctx.gateway.payments.set('pay_1', {
      id: 'pay_1',
      order_id: order.orderId,
      amount,
      currency: 'INR',
      status,
    });
    return { ...ctx, order };
  }

  it('enrols once after a valid, captured payment, and sends one receipt', async () => {
    const { service, order, rows, enrollments, mail } = await paidOrder();
    const input = {
      orderId: order.orderId,
      paymentId: 'pay_1',
      signature: sign(order.orderId, 'pay_1'),
    };
    expect(await service.verify(learner, input)).toMatchObject({
      status: 'PAID',
      courseSlug: 'fetal-medicine',
    });
    expect(await service.verify(learner, input)).toMatchObject({ status: 'PAID' }); // retry / double click
    expect(rows[0]).toMatchObject({ status: 'PAID', providerPaymentId: 'pay_1' });
    expect(enrollments).toEqual([{ userId: learner.userId, courseId: 'course-1', source: 'PAID' }]);
    expect(mail.sendInBackground).toHaveBeenCalledTimes(1);
  });

  it('rejects a forged signature without enrolling', async () => {
    const { service, order, enrollments } = await paidOrder();
    expect(
      await code(
        service.verify(learner, {
          orderId: order.orderId,
          paymentId: 'pay_1',
          signature: 'f'.repeat(64),
        }),
      ),
    ).toBe('SIGNATURE_INVALID');
    expect(enrollments).toHaveLength(0);
  });

  it('rejects a payment whose amount does not match the order', async () => {
    const { service, order, enrollments } = await paidOrder('captured', 100);
    expect(
      await code(
        service.verify(learner, {
          orderId: order.orderId,
          paymentId: 'pay_1',
          signature: sign(order.orderId, 'pay_1'),
        }),
      ),
    ).toBe('PAYMENT_MISMATCH');
    expect(enrollments).toHaveLength(0);
  });

  it("can't be used to confirm someone else's order", async () => {
    const { service, order } = await paidOrder();
    expect(
      await code(
        service.verify(other, {
          orderId: order.orderId,
          paymentId: 'pay_1',
          signature: sign(order.orderId, 'pay_1'),
        }),
      ),
    ).toMatch(/NotFound/);
  });

  it('captures an authorized payment before enrolling', async () => {
    const { service, order, gateway, enrollments } = await paidOrder('authorized');
    await service.verify(learner, {
      orderId: order.orderId,
      paymentId: 'pay_1',
      signature: sign(order.orderId, 'pay_1'),
    });
    expect(gateway.payments.get('pay_1')!.status).toBe('captured');
    expect(enrollments).toHaveLength(1);
  });

  it('does not enrol while the payment is not captured', async () => {
    const { service, order, enrollments } = await paidOrder('failed');
    expect(
      await code(
        service.verify(learner, {
          orderId: order.orderId,
          paymentId: 'pay_1',
          signature: sign(order.orderId, 'pay_1'),
        }),
      ),
    ).toBe('PAYMENT_NOT_CAPTURED');
    expect(enrollments).toHaveLength(0);
  });

  it('the webhook fulfils when the learner closed the tab, and the later verify is a no-op', async () => {
    const { service, order, enrollments, mail } = await paidOrder();
    await service.handleWebhook({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_1', order_id: order.orderId } } },
    });
    expect(enrollments).toHaveLength(1);
    await service.verify(learner, {
      orderId: order.orderId,
      paymentId: 'pay_1',
      signature: sign(order.orderId, 'pay_1'),
    });
    expect(enrollments).toHaveLength(1);
    expect(mail.sendInBackground).toHaveBeenCalledTimes(1);
  });

  it('records why an attempt failed, leaving the order open for a retry', async () => {
    const { service, order, rows } = await paidOrder('failed');
    await service.handleWebhook({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: { id: 'pay_1', order_id: order.orderId, error_description: 'Card declined' },
        },
      },
    });
    expect(rows[0]).toMatchObject({ status: 'CREATED', failureReason: 'Card declined' });
  });
});

describe('RazorpayClient signatures', () => {
  it('checks webhook signatures over the raw body', () => {
    const { razorpay } = setup();
    const raw = Buffer.from('{"event":"payment.captured"}');
    const good = createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
    expect(razorpay.webhookSignatureValid(raw, good)).toBe(true);
    expect(razorpay.webhookSignatureValid(Buffer.from('{"event":"payment.captured" }'), good)).toBe(
      false,
    );
    expect(razorpay.webhookSignatureValid(raw, undefined)).toBe(false);
  });
});
