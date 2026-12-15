import { formatInr, type Price } from '@obgyn/types';

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const mm = String(mins).padStart(hrs > 0 ? 2 : 1, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatDurationShort(totalSeconds: number): string {
  if (totalSeconds <= 0) return 'Self-paced';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.round((totalSeconds % 3600) / 60);
  if (hrs === 0) return `${Math.max(1, mins)}m`;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function formatPriceLabel(price: Price): string {
  if (price.isFree) return 'Free';
  const effective = price.discountPricePaise ?? price.pricePaise;
  return formatInr(effective);
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateOnly(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
