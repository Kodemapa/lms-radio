import { CheckCircle2, Info, X, XCircle } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, radii, softShadowStyle, spacing, usePalette } from '../theme/tokens';

/**
 * Mobile counterpart of the web/desktop toast in `@obgyn/ui` (packages/ui/src/components/toast.tsx).
 * Same API and timings: call `toast.success('Saved')` from anywhere; `<ToastHost />` in App.tsx shows it.
 */

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

/** How long a toast stays on screen. Errors stay longer so they can be read. */
const DURATION: Record<ToastTone, number> = { success: 3500, info: 4000, error: 6000 };
/** Older toasts are dropped beyond this many. */
const MAX_VISIBLE = 4;

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function show(tone: ToastTone, message: string): number {
  const id = nextId++;
  items = [...items, { id, tone, message }].slice(-MAX_VISIBLE);
  emit();
  // Screen readers hear each toast once, whatever screen is focused.
  AccessibilityInfo.announceForAccessibility(message);
  return id;
}

export function dismissToast(id: number): void {
  items = items.filter((item) => item.id !== id);
  emit();
}

/** Short confirmation after an action ("Course saved", "Lesson deleted"). */
export const toast = Object.assign((message: string) => show('info', message), {
  success: (message: string) => show('success', message),
  error: (message: string) => show('error', message),
  info: (message: string) => show('info', message),
});

/** Test helper: the toasts currently queued. */
export function currentToasts(): readonly ToastItem[] {
  return items;
}

const getItems = () => items;

const ICONS = { success: CheckCircle2, error: XCircle, info: Info } as const;

function ToastView({ item }: { item: ToastItem }) {
  const palette = usePalette();
  const progress = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    Animated.timing(progress, { toValue: 0, duration: 180, useNativeDriver: true }).start(() =>
      dismissToast(item.id),
    );
  }, [item.id, progress]);

  useEffect(() => {
    Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      speed: 18,
      bounciness: 6,
    }).start();
    const timer = setTimeout(leave, DURATION[item.tone]);
    return () => clearTimeout(timer);
  }, [item.tone, leave, progress]);

  const toneColor =
    item.tone === 'success'
      ? palette.success
      : item.tone === 'error'
        ? palette.destructive
        : palette.primary;
  const Icon = ICONS[item.tone];

  return (
    <Animated.View
      accessibilityRole={item.tone === 'error' ? 'alert' : 'text'}
      accessibilityLiveRegion={item.tone === 'error' ? 'assertive' : 'polite'}
      style={[
        styles.toast,
        softShadowStyle(palette, true),
        {
          backgroundColor: palette.card,
          borderColor: toneColor,
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) },
          ],
        },
      ]}
    >
      <Icon size={20} color={toneColor} style={styles.icon} />
      <Text style={[styles.message, { color: palette.cardForeground }]}>{item.message}</Text>
      <Pressable
        onPress={leave}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        hitSlop={10}
        style={({ pressed }) => [styles.close, pressed && { backgroundColor: palette.muted }]}
      >
        <X size={16} color={palette.mutedForeground} />
      </Pressable>
    </Animated.View>
  );
}

/** Renders queued toasts at the top of the screen, below the status bar. Mount once, above the navigator. */
export function ToastHost() {
  const list = useSyncExternalStore(subscribe, getItems, getItems);
  const insets = useSafeAreaInsets();
  if (list.length === 0) return null;
  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + spacing.sm }]}>
      {list.map((item) => (
        <ToastView key={item.id} item={item} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    alignItems: 'center',
    gap: spacing.xs,
    zIndex: 1000,
    elevation: 1000,
  },
  toast: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.xl,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  icon: { marginTop: 1 },
  message: { flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  close: { borderRadius: radii.pill, padding: 3, marginTop: -1, marginRight: -4 },
});
