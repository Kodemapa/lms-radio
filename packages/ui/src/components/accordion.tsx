'use client';

import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { ChevronDown } from 'lucide-react';
import { type ComponentProps } from 'react';
import { cn } from '../lib/cn';

export const Accordion = AccordionPrimitive.Root;

export function AccordionItem({ className, ...props }: ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item
      className={cn('overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm', className)}
      {...props}
    />
  );
}

export function AccordionTrigger({
  className,
  headerClassName,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Trigger> & {
  /** Classes for the heading that wraps the trigger, e.g. `flex-1` when buttons sit beside it. */
  headerClassName?: string;
}) {
  return (
    <AccordionPrimitive.Header className={cn('flex', headerClassName)}>
      <AccordionPrimitive.Trigger
        className={cn(
          'flex flex-1 items-center justify-between gap-3 px-5 py-4 text-left font-semibold transition-colors hover:bg-primary-light/60 focus-visible:outline-2 focus-visible:outline-ring [&[data-state=open]>svg]:rotate-180',
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform duration-200" />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

export function AccordionContent({ className, children, ...props }: ComponentProps<typeof AccordionPrimitive.Content>) {
  return (
    <AccordionPrimitive.Content className="border-t border-border" {...props}>
      <div className={cn('px-5 py-4', className)}>{children}</div>
    </AccordionPrimitive.Content>
  );
}
