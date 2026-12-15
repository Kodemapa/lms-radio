import { type WatermarkPayload } from '@obgyn/types';
import { ShieldAlert } from 'lucide-react-native';
import React, { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { usePalette } from '../theme/tokens';
import { AppScrollView } from './AppScrollView';
import { useCaptureGuard } from './CaptureShield';
import { WatermarkOverlay } from './WatermarkOverlay';

/**
 * Wraps protected content (video, PDF, live class) with the moving forensic watermark
 * and blanks the surface whenever the app is backgrounded or a capture event fires.
 */
export function ProtectedSurface({
  watermark,
  onShielded,
  style,
  children,
}: {
  watermark?: WatermarkPayload | null;
  onShielded?: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const { shielded, reason, dismissScreenshotShield } = useCaptureGuard();
  const palette = usePalette();

  useEffect(() => {
    if (shielded) onShielded?.();
  }, [onShielded, shielded]);

  return (
    <View style={[styles.container, style]}>
      {children}
      {watermark ? <WatermarkOverlay watermark={watermark} /> : null}
      {shielded ? (
        <View style={[styles.veil, { backgroundColor: '#17121d' }]}>
          <AppScrollView contentContainerStyle={styles.veilScroll} showsVerticalScrollIndicator={false}>
            <ShieldAlert size={32} color={palette.accent} />
            <Text style={styles.veilTitle}>Protected Content Hidden</Text>
            <Text style={styles.veilBody}>
              {reason === 'screenshot'
                ? 'Screenshots and screen recordings are blocked to protect clinical content.'
                : 'Content is hidden while the app is inactive.'}
            </Text>
            {reason === 'screenshot' ? (
              <TouchableOpacity
                onPress={dismissScreenshotShield}
                style={[styles.resumeBtn, { backgroundColor: palette.primary }]}
              >
                <Text style={styles.resumeText}>Resume Viewing</Text>
              </TouchableOpacity>
            ) : null}
          </AppScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  veil: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
  },
  veilScroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 8,
  },
  veilTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  veilBody: {
    color: '#d4cadc',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  resumeBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  resumeText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
});
