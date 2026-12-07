'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { FilterField } from './course-filter-bar';

/**
 * One filter as a pill-shaped native <select> (keyboard/screen-reader friendly).
 *
 * The pill never shows the filter's name: with nothing chosen it shows the first option
 * (e.g. "Beginner", "Free") as its text, but the value stays "" so results are not
 * narrowed until the learner picks something. The name is kept as the accessible label,
 * and the list still offers the "any" choice to reset the filter.
 */
export function FilterPill({ field, anyLabel }: { field: FilterField; anyLabel: string }) {
  const [value, setValue] = useState(field.value);
  const active = value !== '';
  const shown =
    field.options.find((option) => option.value === value)?.label ??
    field.options[0]?.label ??
    anyLabel;

  return (
    <span className="relative shrink-0">
      <select
        name={field.name}
        value={value}
        aria-label={field.label}
        onChange={(event) => setValue(event.target.value)}
        className={`h-10 cursor-pointer appearance-none rounded-full border py-0 pe-9 ps-4 text-sm font-semibold text-transparent transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 [&_option]:bg-card [&_option]:text-foreground ${
          active
            ? 'border-transparent bg-secondary'
            : 'border-border bg-card hover:border-primary/40 hover:bg-primary-light'
        }`}
      >
        <option value="">{anyLabel}</option>
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {/* What the closed pill reads (the select's own text is transparent). */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-y-0 start-0 end-9 flex items-center truncate ps-4 text-sm font-semibold ${
          active ? 'text-secondary-foreground' : 'text-foreground'
        }`}
      >
        {shown}
      </span>
      <ChevronDown
        aria-hidden
        className={`pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 ${
          active ? 'text-secondary-foreground/80' : 'text-muted-foreground'
        }`}
      />
    </span>
  );
}
