'use client';

import { CheckoutOrderSchema, formatRupees } from '@obgyn/types';
import { Button, toast } from '@obgyn/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { bffFetch } from '@/lib/client-fetch';
import { api, ApiClientError } from '@/lib/instructor-api';
import { loadRazorpay } from '@/lib/razorpay';
import { showNavigationLoader } from '@/components/layout/navigation-progress';

type State = 'idle' | 'pending' | 'error' | 'payment' | 'verifying' | 'confirming';

export function EnrollPanel({
  slug,
  isFree,
  signedIn,
  enrolled,
  locale,
  pricePaise = 0,
  paymentsEnabled = false,
  paymentRequired = false,
}: {
  slug: string;
  isFree: boolean;
  signedIn: boolean;
  enrolled: boolean;
  locale: string;
  /** Price the learner pays (discount price if any), for the Buy button. */
  pricePaise?: number;
  /** Paid checkout is switched on (Razorpay keys configured). */
  paymentsEnabled?: boolean;
  /** Joined while the course was free; it is paid now, so they must buy it to continue. */
  paymentRequired?: boolean;
}) {
  const t = useTranslations('CourseDetail');
  const tPay = useTranslations('Payments');
  const tCommon = useTranslations('Common');
  const router = useRouter();
  const [state, setState] = useState<State>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [isEnrolled, setIsEnrolled] = useState(enrolled);
  const full = 'w-full justify-center py-3 text-base';

  const goLearn = () => {
    setIsEnrolled(true);
    showNavigationLoader();
    router.push(`/learn/${slug}`);
  };

  if (!signedIn) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(`/${locale}/courses/${slug}`)}`}
        className={`flex rounded-full bg-primary font-medium text-primary-foreground hover:bg-primary-hover ${full}`}
      >
        {isFree ? t('signInToEnroll') : tPay('signInToBuy')}
      </Link>
    );
  }

  if (isEnrolled) {
    return (
      <div className="flex flex-col gap-2">
        <p role="status" className="text-center font-semibold text-success">
          {t('enrolled')}
        </p>
        <Link
          href={`/learn/${slug}`}
          className={`flex rounded-full bg-primary font-medium text-primary-foreground hover:bg-primary-hover ${full}`}
        >
          {t('startLearning')}
        </Link>
      </div>
    );
  }

  const enrollFree = async () => {
    setState('pending');
    const res = await bffFetch(`/api/proxy/courses/${slug}/enroll`, { method: 'POST' });
    if (res.ok) {
      setState('idle');
      toast.success(tCommon('toast.enrolled'));
      goLearn();
      return;
    }
    setState(res.status === 402 ? 'payment' : 'error');
  };

  /** Paid course: create the order, open Razorpay Checkout, then let the API verify and enrol. */
  const buy = async () => {
    setState('pending');
    setMessage(null);
    try {
      const order = CheckoutOrderSchema.parse(await api('POST', `courses/${slug}/checkout`));
      const Razorpay = await loadRazorpay();
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        order_id: order.orderId,
        name: tCommon('appName'),
        description: order.courseTitle,
        prefill: { name: order.prefill.name, email: order.prefill.email ?? undefined, contact: order.prefill.contact ?? undefined },
        notes: { course: order.courseSlug },
        modal: { ondismiss: () => setState((s) => (s === 'pending' ? 'idle' : s)) },
        handler: (response) => {
          setState('verifying');
          api('POST', 'payments/verify', {
            orderId: response.razorpay_order_id,
            paymentId: response.razorpay_payment_id,
            signature: response.razorpay_signature,
          })
            .then(() => {
              toast.success(tPay('paid'));
              goLearn();
            })
            // Paid, but we couldn't confirm right now: the webhook will finish it.
            .catch(() => setState('confirming'));
        },
      });
      checkout.on('payment.failed', (response) => setMessage(response.error?.description ?? tPay('failed')));
      checkout.open();
    } catch (error) {
      const code = error instanceof ApiClientError ? error.body?.code : undefined;
      if (code === 'ALREADY_ENROLLED') return goLearn();
      setState('error');
      setMessage(code && tPay.has(`errors.${code}`) ? tPay(`errors.${code}`) : error instanceof ApiClientError ? tCommon('genericError') : tPay('errors.LOAD_FAILED'));
    }
  };

  const nowPaidNote = paymentRequired ? (
    <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
      {tPay('nowPaid')}
    </p>
  ) : null;

  if (!isFree && paymentsEnabled) {
    return (
      <div className="flex flex-col gap-2">
        {nowPaidNote}
        <Button size="lg" className={full} disabled={state === 'pending' || state === 'verifying' || state === 'confirming'} onClick={() => void buy()}>
          {state === 'verifying' ? tPay('verifying') : state === 'pending' ? tPay('opening') : tPay('buyNow', { price: formatRupees(pricePaise) })}
        </Button>
        {state === 'confirming' ? (
          <p role="status" className="text-center text-sm">
            {tPay('confirming')}{' '}
            <Link href="/account/payments" className="font-medium text-primary underline">
              {tPay('myPayments')}
            </Link>
          </p>
        ) : message ? (
          <p role="alert" className="text-center text-sm text-destructive">
            {message}
          </p>
        ) : (
          <p className="text-center text-xs text-muted-foreground">{tPay('secureNote')}</p>
        )}
      </div>
    );
  }

  // Paid course but online payment is switched off (no gateway keys): nothing to click.
  if (!isFree) {
    return (
      <div className="flex flex-col gap-2">
        {nowPaidNote}
        <Button size="lg" className={full} disabled aria-describedby="payments-off-note">
          {tPay('buyNow', { price: formatRupees(pricePaise) })}
        </Button>
        <p id="payments-off-note" className="text-center text-xs text-muted-foreground">
          {tPay('unavailable')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {nowPaidNote}
      <Button size="lg" className={full} disabled={state === 'pending' || state === 'payment'} onClick={() => void enrollFree()}>
        {state === 'pending' ? t('enrolling') : isFree ? t('enrollFree') : t('enroll')}
      </Button>
      {state === 'payment' || (!isFree && state === 'idle') ? (
        <p className="text-center text-xs text-muted-foreground">{t('paymentSoon')}</p>
      ) : null}
      {state === 'error' ? (
        <p role="alert" className="text-center text-sm text-destructive">
          {tCommon('genericError')}
        </p>
      ) : null}
    </div>
  );
}
