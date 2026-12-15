import { useThemePreference } from '../context/ThemeContext';

export interface Palette {
  dark: boolean;
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  muted: string;
  mutedForeground: string;
  border: string;
  primary: string;
  primaryHover: string;
  primaryForeground: string;
  primaryLight: string;
  secondary: string;
  secondaryForeground: string;
  accent: string;
  accentDeep: string;
  accentLight: string;
  success: string;
  rating: string;
  destructive: string;
  destructiveForeground: string;
  section: string;
  chartTrack: string;
  softWash: string;
  shadowColor: string;
}

/** Matches apps/web/src/app/globals.css ("soft clinical" design system). */
export const lightPalette: Palette = {
  dark: false,
  background: '#fffaf4',
  foreground: '#2b2036',
  card: '#ffffff',
  cardForeground: '#2b2036',
  muted: '#f4eef7',
  mutedForeground: '#6c6275',
  border: '#ece4ef',
  primary: '#6a52a3',
  primaryHover: '#563f8a',
  primaryForeground: '#ffffff',
  primaryLight: '#efe8fa',
  secondary: '#2f2340',
  secondaryForeground: '#ffffff',
  accent: '#ef8746',
  accentDeep: '#c45f1f',
  accentLight: '#fff1e6',
  success: '#4f8a2b',
  rating: '#db9305',
  destructive: '#c8372d',
  destructiveForeground: '#ffffff',
  section: '#f7f1f4',
  chartTrack: '#ebe4f6',
  softWash: '#f9edf2',
  shadowColor: '#2f2340',
};

export const darkPalette: Palette = {
  dark: true,
  background: '#17121d',
  foreground: '#f3edf7',
  card: '#211a29',
  cardForeground: '#f3edf7',
  muted: '#2a2233',
  mutedForeground: '#b3a8bd',
  border: '#352b40',
  primary: '#b49cf0',
  primaryHover: '#c6b3f5',
  primaryForeground: '#17121d',
  primaryLight: '#2e2545',
  secondary: '#f3edf7',
  secondaryForeground: '#17121d',
  accent: '#f59a5e',
  accentDeep: '#f7ad7b',
  accentLight: '#3a2a22',
  success: '#8fcf62',
  rating: '#eab308',
  destructive: '#f07167',
  destructiveForeground: '#17121d',
  section: '#1c1623',
  chartTrack: '#2e2545',
  softWash: '#241b2c',
  shadowColor: '#000000',
};

/** Course thumbnail fallback gradients matching apps/web/src/components/course/course-thumbnail.tsx. */
export const THUMBNAIL_GRADIENTS: readonly [string, string, string][] = [
  ['#2f2340', '#6a52a3', '#b78bd6'],
  ['#1e293b', '#3b5998', '#60a5fa'],
  ['#233329', '#3b6e52', '#7ac797'],
  ['#3b2314', '#b45309', '#f59e0b'],
  ['#2e1f38', '#7e3b76', '#e07a5f'],
];

export const radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 22,
  xl: 30,
} as const;

export function softShadowStyle(palette: Palette, elevated = false) {
  return {
    shadowColor: palette.shadowColor,
    shadowOffset: { width: 0, height: elevated ? 8 : 4 },
    shadowOpacity: palette.dark ? (elevated ? 0.35 : 0.22) : (elevated ? 0.1 : 0.06),
    shadowRadius: elevated ? 16 : 10,
    elevation: elevated ? 4 : 2,
  };
}

export function usePalette(): Palette {
  const { resolvedScheme } = useThemePreference();
  return resolvedScheme === 'dark' ? darkPalette : lightPalette;
}
