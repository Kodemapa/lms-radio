'use client';

import { THEME_COOKIE } from '@obgyn/types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@obgyn/ui';
import { Check, Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

const ICONS = { light: Sun, dark: Moon } as const;
const ONE_YEAR = 60 * 60 * 24 * 365;
type Theme = 'light' | 'dark';

/** The theme the page shows now (set before first paint by ThemeScript). */
function current(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

/**
 * Header button to pick Light or Dark; remembered in a cookie on this browser. Until a
 * visitor picks one, the admin's default theme applies (Site settings), which may follow
 * the device.
 */
export function ThemeToggle() {
  const t = useTranslations('Common');
  const [theme, setTheme] = useState<Theme>('light');

  // The real theme is only known in the browser.
  useEffect(() => {
    setTheme(current());
    // No choice saved yet and the default follows the device: keep the icon in step with it.
    if (document.documentElement.getAttribute('data-theme-pref') !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (document.documentElement.getAttribute('data-theme-pref') !== 'system') return;
      const next: Theme = media.matches ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      setTheme(next);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const choose = (next: Theme) => {
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
    const root = document.documentElement;
    root.setAttribute('data-theme', next);
    root.setAttribute('data-theme-pref', next);
    setTheme(next);
  };

  const label = (value: Theme) => (value === 'light' ? t('themeLight') : t('themeDark'));
  const Icon = ICONS[theme];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary-light hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={t('themeButton', { theme: label(theme) })}
        title={t('themeButton', { theme: label(theme) })}
      >
        <Icon aria-hidden className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(['light', 'dark'] as const).map((value) => {
          const ItemIcon = ICONS[value];
          return (
            <DropdownMenuItem
              key={value}
              role="menuitemradio"
              aria-checked={theme === value}
              onSelect={() => choose(value)}
            >
              <ItemIcon aria-hidden className="size-4" />
              <span className="flex-1">{label(value)}</span>
              {theme === value ? <Check aria-hidden className="size-4 text-primary" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
