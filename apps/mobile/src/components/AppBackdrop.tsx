import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { usePalette } from '../theme/tokens';

/**
 * Full-bleed subtle clinical gradient backdrop shared across Screen, Splash,
 * GlobalLoader, and full-screen modals. GPU-static and non-interactive so it
 * adds subtle depth without affecting scroll performance.
 */
export function AppBackdrop() {
  const palette = usePalette();
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradBg = `bg_${baseId}`;
  const gradGlowTop = `top_${baseId}`;
  const gradGlowBottom = `bot_${baseId}`;

  const baseStops = palette.dark
    ? ['#130f18', '#17121e', '#1c1525']
    : ['#f6f2fa', '#fbf7f4', '#f4eff9'];

  const topWashColor = palette.dark ? '#382958' : '#e6dcf7';
  const topWashOpacity = palette.dark ? 0.42 : 0.58;

  const bottomWashColor = palette.dark ? '#2d202b' : '#fae8dc';
  const bottomWashOpacity = palette.dark ? 0.34 : 0.45;

  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFillObject, { backgroundColor: palette.background }]}
    >
      <Svg style={StyleSheet.absoluteFillObject} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradBg} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor={baseStops[0]} />
            <Stop offset="52%" stopColor={baseStops[1]} />
            <Stop offset="100%" stopColor={baseStops[2]} />
          </LinearGradient>
          <RadialGradient id={gradGlowTop} cx="88%" cy="8%" rx="68%" ry="46%">
            <Stop offset="0%" stopColor={topWashColor} stopOpacity={topWashOpacity} />
            <Stop offset="100%" stopColor={topWashColor} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={gradGlowBottom} cx="12%" cy="90%" rx="64%" ry="42%">
            <Stop offset="0%" stopColor={bottomWashColor} stopOpacity={bottomWashOpacity} />
            <Stop offset="100%" stopColor={bottomWashColor} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradBg})`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradGlowTop})`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradGlowBottom})`} />
      </Svg>
    </View>
  );
}
