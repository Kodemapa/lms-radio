import { z } from 'zod';

/**
 * Course payments (LMS-20) through Razorpay. The browser never sends an amount: the API
 * prices the course, creates the gateway order, and verifies the payment before enrolling.
 */

export const PAYMENT_STATUSES = ['CREATED', 'PAID'] as const;
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

/** Public: whether paid checkout is switched on (gateway keys configured). */
export const PaymentConfigSchema = z.object({ enabled: z.boolean() });
export type PaymentConfig = z.infer<typeof PaymentConfigSchema>;

/** Everything Razorpay Checkout needs to open for one course purchase. */
export const CheckoutOrderSchema = z.object({
  paymentId: z.string().uuid(),
  provider: z.literal('RAZORPAY'),
  /** Public key id (rzp_test_… / rzp_live_…); the secret never leaves the API. */
  keyId: z.string(),
  orderId: z.string(),
  amountPaise: z.number().int().positive(),
  currency: z.literal('INR'),
  courseTitle: z.string(),
  courseSlug: z.string(),
  prefill: z.object({
    name: z.string(),
    email: z.string().nullable(),
    contact: z.string().nullable(),
  }),
});
export type CheckoutOrder = z.infer<typeof CheckoutOrderSchema>;

/** What Razorpay Checkout hands the page after a successful payment. */
export const PaymentVerifyInputSchema = z.object({
  orderId: z.string().min(1).max(100),
  paymentId: z.string().min(1).max(100),
  signature: z.string().min(1).max(200),
});
export type PaymentVerifyInput = z.infer<typeof PaymentVerifyInputSchema>;

export const PaymentResultSchema = z.object({
  status: PaymentStatusSchema,
  courseSlug: z.string(),
  receiptNumber: z.string(),
});
export type PaymentResult = z.infer<typeof PaymentResultSchema>;

/** Learner: My payments. */
export const MyPaymentSchema = z.object({
  id: z.string().uuid(),
  receiptNumber: z.string(),
  courseTitle: z.string(),
  courseSlug: z.string(),
  amountPaise: z.number().int(),
  currency: z.string(),
  status: PaymentStatusSchema,
  providerPaymentId: z.string().nullable(),
  createdAt: z.string().datetime(),
  paidAt: z.string().datetime().nullable(),
});
export const MyPaymentListSchema = z.object({ items: z.array(MyPaymentSchema) });
export type MyPayment = z.infer<typeof MyPaymentSchema>;

/** A receipt number people can read out on the phone: GIFS-20261202-3F9A1C2B. */
export function receiptNumberFor(paymentId: string, at: Date): string {
  const day = at.toISOString().slice(0, 10).replace(/-/g, '');
  return `GIFS-${day}-${paymentId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/** ₹1,234.50 style amount for receipts and emails (the browser uses Intl itself). */
export function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
