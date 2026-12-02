import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  formatRupees,
  receiptNumberFor,
  type CheckoutOrder,
  type MyPayment,
  type PaymentConfig,
  type PaymentResult,
  type PaymentVerifyInput,
} from '@obgyn/types';
import { type Payment } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { AccessService } from '../courses/access.service';
import { MailService } from '../mail/mail.service';
import { paymentReceiptEmail } from '../mail/templates';
import { PrismaService } from '../prisma/prisma.service';
import { RazorpayClient, type RazorpayPayment } from './razorpay.client';

/** A learner who closes the payment window and comes back reuses their open order for this long. */
const REUSE_ORDER_MS = 24 * 60 * 60 * 1000;

type PaymentWithCourse = Payment & { course: { slug: string; title: string } };

export interface RazorpayEvent {
  event?: string;
  payload?: { payment?: { entity?: Partial<RazorpayPayment> } };
}

/**
 * Paid course checkout (LMS-20). The API prices the course, creates the Razorpay order,
 * and enrols only after the payment is verified with Razorpay itself (signature, then the
 * payment's order, amount and currency, captured). Fulfilment runs once: the browser's
 * verify call and the webhook may both arrive, and only the first marks the payment PAID.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayClient,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  config(): PaymentConfig {
    return { enabled: this.razorpay.enabled };
  }

  async checkout(user: AuthUser, slug: string): Promise<CheckoutOrder> {
    if (!this.razorpay.enabled) throw new ServiceUnavailableException({ code: 'PAYMENTS_OFF' });
    const course = await this.prisma.course.findFirst({
      where: { slug, status: 'PUBLISHED' },
      select: {
        id: true,
        slug: true,
        title: true,
        isFree: true,
        pricePaise: true,
        discountPricePaise: true,
        entranceTestEnabled: true,
      },
    });
    if (!course) throw new NotFoundException();
    if (course.isFree) throw new ConflictException({ code: 'COURSE_IS_FREE' });
    if (await this.access.isEnrolled(user.userId, course.id))
      throw new ConflictException({ code: 'ALREADY_ENROLLED' });
    if (
      course.entranceTestEnabled &&
      user.role === 'LEARNER' &&
      !(await this.access.passedEntrance(user.userId, course.id))
    ) {
      throw new ForbiddenException({ code: 'ENTRANCE_REQUIRED' });
    }
    const amountPaise = course.discountPricePaise ?? course.pricePaise;
    if (amountPaise < 100) throw new ConflictException({ code: 'PRICE_INVALID' });
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
      select: { displayName: true, email: true, phone: true },
    });

    const build = (payment: Payment): CheckoutOrder => ({
      paymentId: payment.id,
      provider: 'RAZORPAY',
      keyId: this.razorpay.keyId,
      orderId: payment.providerOrderId,
      amountPaise: payment.amountPaise,
      currency: 'INR',
      courseTitle: course.title,
      courseSlug: course.slug,
      prefill: { name: me.displayName, email: me.email, contact: me.phone },
    });

    // Same learner, same course, same price, still unpaid: reuse the order instead of making another.
    const open = await this.prisma.payment.findFirst({
      where: {
        userId: user.userId,
        courseId: course.id,
        status: 'CREATED',
        amountPaise,
        createdAt: { gte: new Date(Date.now() - REUSE_ORDER_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (open) return build(open);

    const id = randomUUID();
    const receiptNumber = receiptNumberFor(id, new Date());
    const order = await this.razorpay.createOrder({
      amountPaise,
      receipt: receiptNumber,
      notes: { paymentId: id, courseId: course.id, userId: user.userId },
    });
    const payment = await this.prisma.payment.create({
      data: {
        id,
        userId: user.userId,
        courseId: course.id,
        amountPaise,
        providerOrderId: order.id,
        receiptNumber,
      },
    });
    await this.audit.log({
      actorId: user.userId,
      action: 'payment.order_created',
      resource: 'payment',
      resourceId: id,
      metadata: { courseId: course.id, amountPaise },
    });
    return build(payment);
  }

  /** Called by the page with what Razorpay Checkout returned. */
  async verify(user: AuthUser, input: PaymentVerifyInput): Promise<PaymentResult> {
    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId: input.orderId },
      include: { course: { select: { slug: true, title: true } } },
    });
    if (!payment || payment.userId !== user.userId) throw new NotFoundException();
    if (!this.razorpay.checkoutSignatureValid(input.orderId, input.paymentId, input.signature)) {
      await this.audit.log({
        actorId: user.userId,
        action: 'payment.signature_invalid',
        resource: 'payment',
        resourceId: payment.id,
      });
      throw new BadRequestException({ code: 'SIGNATURE_INVALID' });
    }
    return this.fulfil(payment, input.paymentId, 'checkout');
  }

  /** Razorpay webhook (signature checked by the controller). Never throws for unknown events. */
  async handleWebhook(body: RazorpayEvent): Promise<void> {
    const entity = body.payload?.payment?.entity;
    if (!entity?.order_id || !entity.id) return;
    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId: entity.order_id },
      include: { course: { select: { slug: true, title: true } } },
    });
    if (!payment) return; // an order made outside this LMS
    if (
      body.event === 'payment.captured' ||
      body.event === 'order.paid' ||
      body.event === 'payment.authorized'
    ) {
      await this.fulfil(payment, entity.id, 'webhook');
    } else if (body.event === 'payment.failed') {
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: 'CREATED' },
        data: { failureReason: (entity.error_description ?? 'Payment failed').slice(0, 300) },
      });
    }
  }

  async myPayments(user: AuthUser): Promise<{ items: MyPayment[] }> {
    const rows = await this.prisma.payment.findMany({
      where: { userId: user.userId },
      include: { course: { select: { slug: true, title: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return {
      items: rows.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        courseTitle: p.course.title,
        courseSlug: p.course.slug,
        amountPaise: p.amountPaise,
        currency: p.currency,
        status: p.status,
        providerPaymentId: p.providerPaymentId,
        createdAt: p.createdAt.toISOString(),
        paidAt: p.paidAt?.toISOString() ?? null,
      })),
    };
  }

  /**
   * Confirm the payment with Razorpay, capture it if the account doesn't auto-capture, then
   * mark it PAID and enrol, exactly once.
   */
  private async fulfil(
    payment: PaymentWithCourse,
    providerPaymentId: string,
    via: 'checkout' | 'webhook',
  ): Promise<PaymentResult> {
    const result = (status: 'PAID' | 'CREATED'): PaymentResult => ({
      status,
      courseSlug: payment.course.slug,
      receiptNumber: payment.receiptNumber,
    });
    if (payment.status === 'PAID') return result('PAID');

    let remote = await this.razorpay.fetchPayment(providerPaymentId);
    if (
      remote.order_id !== payment.providerOrderId ||
      remote.amount !== payment.amountPaise ||
      remote.currency !== payment.currency
    ) {
      this.logger.warn(
        `Payment ${providerPaymentId} does not match order ${payment.providerOrderId}`,
      );
      await this.audit.log({
        actorId: payment.userId,
        action: 'payment.mismatch',
        resource: 'payment',
        resourceId: payment.id,
        metadata: { via },
      });
      throw new BadRequestException({ code: 'PAYMENT_MISMATCH' });
    }
    if (remote.status === 'authorized') {
      // The webhook and the page can race here; whoever loses sees it already captured.
      remote = await this.razorpay
        .capture(providerPaymentId, payment.amountPaise)
        .catch(() => this.razorpay.fetchPayment(providerPaymentId));
    }
    if (remote.status !== 'captured')
      throw new ConflictException({ code: 'PAYMENT_NOT_CAPTURED', status: remote.status });

    const paidAt = new Date();
    const firstTime = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, status: 'CREATED' },
        data: { status: 'PAID', providerPaymentId, paidAt, failureReason: null },
      });
      if (count === 1) {
        await tx.enrollment.upsert({
          where: { userId_courseId: { userId: payment.userId, courseId: payment.courseId } },
          create: { userId: payment.userId, courseId: payment.courseId, source: 'PAID' },
          // A learner who joined while the course was free regains access by paying.
          update: { source: 'PAID' },
        });
      }
      return count === 1;
    });
    if (firstTime) {
      await this.audit.log({
        actorId: payment.userId,
        action: 'payment.paid',
        resource: 'payment',
        resourceId: payment.id,
        metadata: { via, amountPaise: payment.amountPaise, providerPaymentId },
      });
      await this.sendReceipt(payment, providerPaymentId, paidAt);
    }
    return result('PAID');
  }

  private async sendReceipt(
    payment: PaymentWithCourse,
    providerPaymentId: string,
    paidAt: Date,
  ): Promise<void> {
    if (!this.mail.enabled) return;
    const user = await this.prisma.user.findUnique({
      where: { id: payment.userId },
      select: { email: true, displayName: true },
    });
    if (!user?.email) return;
    this.mail.sendInBackground([
      paymentReceiptEmail(user.email, user.displayName, {
        courseTitle: payment.course.title,
        amount: formatRupees(payment.amountPaise),
        receiptNumber: payment.receiptNumber,
        providerPaymentId,
        paidAt: `${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(paidAt)} IST`,
        learnHref: `/en/learn/${payment.course.slug}`,
      }),
    ]);
  }
}
