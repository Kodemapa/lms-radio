import { formatRupees, MyPaymentListSchema } from '@obgyn/types';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { apiGet } from '@/lib/server-api';

export const metadata = { title: 'Payments' };

/** Account → Payments (LMS-20): my course payments with receipt numbers. */
export default async function PaymentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, format, { items }] = await Promise.all([
    getTranslations('Payments'),
    getFormatter(),
    apiGet('/users/me/payments', MyPaymentListSchema, { auth: true }),
  ]);
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>
      {items.length === 0 ? (
        <p className="surface p-6 text-center text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((p) => (
            <li
              key={p.id}
              className="surface flex flex-col gap-2 p-5 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <Link
                  href={`/courses/${p.courseSlug}`}
                  className="font-semibold hover:text-primary hover:underline"
                >
                  {p.courseTitle}
                </Link>
                <p className="text-sm text-muted-foreground">{when(p.paidAt ?? p.createdAt)}</p>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  <dt>{t('receipt')}</dt>
                  <dd className="font-mono">{p.receiptNumber}</dd>
                  {p.providerPaymentId ? (
                    <>
                      <dt>{t('gatewayId')}</dt>
                      <dd className="break-all font-mono">{p.providerPaymentId}</dd>
                    </>
                  ) : null}
                </dl>
              </div>
              <div className="flex shrink-0 flex-row items-center gap-3 sm:flex-col sm:items-end">
                <span className="text-lg font-semibold">{formatRupees(p.amountPaise)}</span>
                {p.status === 'PAID' ? (
                  <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-medium text-success">
                    {t('status.PAID')}
                  </span>
                ) : (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    {t('status.CREATED')}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">{t('help')}</p>
    </div>
  );
}
