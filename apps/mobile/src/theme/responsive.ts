import { useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isCompact: boolean;
  isTablet: boolean;
  gutter: number;
  contentMaxWidth: number;
  scaleFont: (baseSize: number) => number;
}

/**
 * Provides adaptive layout breakpoints and typography scaling across compact phones
 * (<360dp), standard phones (360-679dp), and tablets/landscape (>=680dp).
 */
export function useResponsive(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  const isCompact = width < 360;
  const isTablet = width >= 680;
  const gutter = isCompact ? 12 : isTablet ? 24 : 16;
  const factor = isCompact ? 0.92 : 1;

  return {
    width,
    height,
    isCompact,
    isTablet,
    gutter,
    contentMaxWidth: 680,
    scaleFont: (baseSize: number) => Math.round(baseSize * factor),
  };
}
