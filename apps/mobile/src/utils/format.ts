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

/**
 * All dates in the app are shown in Indian Standard Time, whatever the phone's own
 * time zone. IST is a fixed UTC+05:30 with no daylight saving, so plain offset
 * arithmetic is exact and doesn't depend on the JS engine's Intl time-zone data.
 */
export const IST_TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The wall-clock fields of `date` in IST (read them with the getUTC* methods). */
function istFields(date: Date): Date {
  return new Date(date.getTime() + IST_OFFSET_MS);
}

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/** "20 Dec 2026" in IST. */
export function formatDateOnly(value: string | Date): string {
  const d = istFields(toDate(value));
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "3:05 pm" in IST. */
export function formatTimeIst(value: string | Date): string {
  const d = istFields(toDate(value));
  if (Number.isNaN(d.getTime())) return '—';
  const h24 = d.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`;
}

/** "20 Dec 2026, 3:05 pm IST". */
export function formatDateTime(value: string | Date): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${formatDateOnly(d)}, ${formatTimeIst(d)} IST`;
}
