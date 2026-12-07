/**
 * Round icon-only action button used in admin lists (Users, Categories, FAQs, form fields),
 * so every screen's actions look and line up the same.
 */
export const iconButton =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary-light hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';

/** The delete variant: turns red on hover. */
export const dangerIconButton = `${iconButton} hover:bg-destructive/10 hover:text-destructive`;
