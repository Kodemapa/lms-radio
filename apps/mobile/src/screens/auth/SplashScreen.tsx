import { ShieldCheck } from 'lucide-react-native';
import React from 'react';
import { Platform, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackdrop } from '../../components/AppBackdrop';
import { CubeLoader } from '../../components/GlobalLoader';
import { useResponsive } from '../../theme/responsive';
import { usePalette } from '../../theme/tokens';

export function SplashScreenView() {
  const palette = usePalette();
  const { scaleFont } = useResponsive();
  const insets = useSafeAreaInsets();
  const androidTop = Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 0) : 0;

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.background,
          paddingTop: Math.max(insets.top, androidTop) + 24,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + 24,
          paddingRight: insets.right + 24,
        },
      ]}
    >
      <AppBackdrop />
      <View style={[styles.emblem, { backgroundColor: palette.primaryLight }]}>
        <ShieldCheck size={44} color={palette.primary} />
      </View>
      <Text style={[styles.title, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(28) }]}>
        GIFS e-LMS
      </Text>
      <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>
        Fetal Medicine & Radiology Learning
      </Text>
      <View style={{ marginTop: 18 }}>
        <CubeLoader size={72} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  emblem: {
    width: 88,
    height: 88,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: { fontFamily: 'Inter_600SemiBold', textAlign: 'center' },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14, textAlign: 'center' },
});
