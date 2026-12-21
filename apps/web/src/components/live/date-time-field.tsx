'use client';

import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select, cn } from '@obgyn/ui';
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

/** A local date-time as `YYYY-MM-DDTHH:mm` (the same format as <input type="datetime-local">). */
type LocalValue = string;

const pad = (n: number) => String(n).padStart(2, '0');
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

export function parse(value: LocalValue): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toValue(d: Date): LocalValue {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Six weeks of days (Sunday first) covering the month of `month`. */
export function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/**
 * Date and time field. The box shows the chosen time in words (it never overflows like the
 * browser's own datetime box); clicking it opens a picker with a month calendar and hour /
 * minute / AM-PM. The choice is applied only with OK. Cancel (or Escape) keeps the old value,
 * and a click outside the picker does not close it.
 *
 * Keyboard: Tab into the calendar, arrow keys move by a day / week, Page Up / Down by a month,
 * Enter or Space picks the day.
 */
export function DateTimeField({
  id,
  value,
  onChange,
  disabled,
  clearable = false,
  disablePast = true,
  placeholder,
  describedBy,
}: {
  id: string;
  value: LocalValue;
  onChange: (value: LocalValue) => void;
  disabled?: boolean;
  /** Offer "Clear" (optional fields: an empty value means "not set"). */
  clearable?: boolean;
  /** Days before today can't be picked. */
  disablePast?: boolean;
  placeholder?: string;
  describedBy?: string;
}) {
  const t = useTranslations('Live.picker');
  const format = useFormatter();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const current = parse(value);

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-describedby={describedBy}
        onClick={() => setOpen(true)}
        className={cn(
          'flex h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-start text-base transition-[border-color,box-shadow]',
          'hover:border-primary/60 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15',
          'disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        <span className={cn('min-w-0 flex-1 truncate', current ? '' : 'text-muted-foreground')}>
          {current ? format.dateTime(current, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : (placeholder ?? t('choose'))}
        </span>
        <CalendarClock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {open ? (
        <PickerDialog
          initial={current}
          locale={locale}
          clearable={clearable}
          disablePast={disablePast}
          onCancel={() => setOpen(false)}
          onClear={() => {
            onChange('');
            setOpen(false);
          }}
          onConfirm={(next) => {
            onChange(toValue(next));
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function PickerDialog({
  initial,
  locale,
  clearable,
  disablePast,
  onCancel,
  onClear,
  onConfirm,
}: {
  initial: Date | null;
  locale: string;
  clearable: boolean;
  disablePast: boolean;
  onCancel: () => void;
  onClear: () => void;
  onConfirm: (value: Date) => void;
}) {
  const t = useTranslations('Live.picker');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const today = startOfDay(new Date());
  const seed = initial ?? (() => {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setMinutes(0, 0, 0);
    return d;
  })();

  const [day, setDay] = useState<Date>(startOfDay(seed));
  const [focusDay, setFocusDay] = useState<Date>(startOfDay(seed));
  const [month, setMonth] = useState<Date>(new Date(seed.getFullYear(), seed.getMonth(), 1));
  const [hour12, setHour12] = useState(seed.getHours() % 12 || 12);
  const [minute, setMinute] = useState(seed.getMinutes());
  const [pm, setPm] = useState(seed.getHours() >= 12);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  const weekdays = useMemo(() => {
    const names = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const narrow = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
    // 2026-11-01 is a Sunday.
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(2026, 10, 1 + i);
      return { short: narrow.format(d), long: names.format(d) };
    });
  }, [locale]);

  // Arrow keys move focus to the new day (only after the user started moving).
  useEffect(() => {
    if (!moved.current) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${dayKey(focusDay)}"]`)?.focus();
  }, [focusDay]);

  const isPast = (d: Date) => disablePast && d < today;
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort((a, b) => a - b);

  const moveFocus = (next: Date) => {
    moved.current = true;
    setFocusDay(next);
    if (next.getMonth() !== month.getMonth() || next.getFullYear() !== month.getFullYear()) {
      setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    }
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in step) {
      event.preventDefault();
      moveFocus(new Date(focusDay.getFullYear(), focusDay.getMonth(), focusDay.getDate() + step[event.key]!));
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      moveFocus(new Date(focusDay.getFullYear(), focusDay.getMonth() + (event.key === 'PageUp' ? -1 : 1), focusDay.getDate()));
    }
  };

  const shiftMonth = (by: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + by, 1);
    setMonth(next);
    setFocusDay(next);
  };

  const chosen = new Date(day.getFullYear(), day.getMonth(), day.getDate(), (hour12 % 12) + (pm ? 12 : 0), minute);

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onCancel())}>
      <DialogContent
        closeLabel={tCommon('close')}
        keepOpenOnOutsideClick
        className="max-w-sm gap-3 p-5 sm:p-6"
        onEscapeKeyDown={() => onCancel()}
      >
        <DialogHeader>
          <DialogTitle className="text-lg">{t('title')}</DialogTitle>
          <DialogDescription>{format.dateTime(chosen, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="sm" aria-label={t('previousMonth')} onClick={() => shiftMonth(-1)}>
            <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
          </Button>
          <p className="text-sm font-semibold" aria-live="polite">
            {format.dateTime(month, { month: 'long', year: 'numeric' })}
          </p>
          <Button type="button" variant="ghost" size="sm" aria-label={t('nextMonth')} onClick={() => shiftMonth(1)}>
            <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
          </Button>
        </div>

        <div role="grid" aria-label={format.dateTime(month, { month: 'long', year: 'numeric' })} ref={grid} onKeyDown={onGridKey}>
          <div role="row" className="grid grid-cols-7 text-center text-xs text-muted-foreground">
            {weekdays.map((w) => (
              <span key={w.long} role="columnheader" aria-label={w.long} className="py-1">
                {w.short}
              </span>
            ))}
          </div>
          {Array.from({ length: 6 }, (_, week) => (
            <div role="row" key={week} className="grid grid-cols-7 gap-0.5">
              {monthGrid(month)
                .slice(week * 7, week * 7 + 7)
                .map((d) => {
                  const selected = dayKey(d) === dayKey(day);
                  const outside = d.getMonth() !== month.getMonth();
                  const isToday = dayKey(d) === dayKey(today);
                  return (
                    <span role="gridcell" key={dayKey(d)} aria-selected={selected}>
                      <button
                        type="button"
                        data-day={dayKey(d)}
                        tabIndex={dayKey(d) === dayKey(focusDay) ? 0 : -1}
                        disabled={isPast(d)}
                        aria-label={format.dateTime(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                        aria-pressed={selected}
                        onClick={() => {
                          setDay(d);
                          setFocusDay(d);
                          if (outside) setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                        }}
                        className={cn(
                          'flex h-9 w-full items-center justify-center rounded-lg text-sm tabular-nums transition-colors',
                          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                          'disabled:cursor-not-allowed disabled:opacity-35',
                          selected ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-muted',
                          !selected && outside ? 'text-muted-foreground/70' : '',
                          !selected && isToday ? 'ring-1 ring-primary/60' : '',
                        )}
                      >
                        {d.getDate()}
                      </button>
                    </span>
                  );
                })}
            </div>
          ))}
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">{t('time')}</legend>
          <div className="grid grid-cols-3 gap-2">
            <Select aria-label={t('hour')} value={hour12} onChange={(e) => setHour12(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>{h}</option>
              ))}
            </Select>
            <Select aria-label={t('minute')} value={minute} onChange={(e) => setMinute(Number(e.target.value))}>
              {minutes.map((m) => (
                <option key={m} value={m}>{pad(m)}</option>
              ))}
            </Select>
            <Select aria-label={t('period')} value={pm ? 'pm' : 'am'} onChange={(e) => setPm(e.target.value === 'pm')}>
              <option value="am">{t('am')}</option>
              <option value="pm">{t('pm')}</option>
            </Select>
          </div>
        </fieldset>

        <DialogFooter className="mt-1 sm:items-center">
          {clearable ? (
            <Button type="button" variant="ghost" className="sm:me-auto" onClick={onClear}>
              {t('clear')}
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onCancel}>
            {tCommon('cancel')}
          </Button>
          <Button type="button" onClick={() => onConfirm(chosen)}>
            {t('ok')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
