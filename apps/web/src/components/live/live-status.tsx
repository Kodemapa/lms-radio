import { type LiveClassStatus } from '@obgyn/types';

const STYLES: Record<LiveClassStatus, string> = {
  SCHEDULED: 'bg-primary-light text-primary',
  LIVE: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  ENDED: 'bg-muted text-muted-foreground',
  CANCELLED: 'bg-muted text-muted-foreground line-through',
};

/** Status pill; LIVE pulses (static when the user prefers reduced motion). */
export function LiveStatusBadge({ status, label }: { status: LiveClassStatus; label: string }) {
  return (
    <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${STYLES[status]}`}>
      {status === 'LIVE' ? <span aria-hidden className="size-2 rounded-full bg-red-600 motion-safe:animate-pulse" /> : null}
      {label}
    </span>
  );
}
