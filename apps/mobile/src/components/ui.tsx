import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { AppScrollView } from './AppScrollView';
import { GlobalLoader } from './GlobalLoader';
import { useResponsive } from '../theme/responsive';
import { radii, softShadowStyle, spacing, usePalette } from '../theme/tokens';

const DEFAULT_STACK_EDGES: Edge[] = ['bottom', 'left', 'right'];

export function Screen({
  children,
  scroll = true,
  refreshing = false,
  onRefresh,
  edges = DEFAULT_STACK_EDGES,
  style,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: readonly Edge[];
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const { gutter, contentMaxWidth, isCompact } = useResponsive();
  const insets = useSafeAreaInsets();
  const androidTop = Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 0) : 0;

  const safeStyle: ViewStyle = {
    paddingTop: edges.includes('top') ? Math.max(insets.top, androidTop) : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
    paddingLeft: edges.includes('left') ? insets.left : 0,
    paddingRight: edges.includes('right') ? insets.right : 0,
  };

  const innerBounds: ViewStyle = {
    width: '100%',
    maxWidth: contentMaxWidth,
    alignSelf: 'center',
  };

  return (
    <View style={[styles.safe, safeStyle, { backgroundColor: palette.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <AppScrollView
            contentInsetAdjustmentBehavior="automatic"
            keyboardDismissMode="on-drag"
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingHorizontal: gutter,
                paddingTop: isCompact ? spacing.sm : spacing.md,
              },
              innerBounds,
              style,
            ]}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              onRefresh ? (
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.primary} />
              ) : undefined
            }
          >
            {children}
          </AppScrollView>
        ) : (
          <View style={[styles.flex, innerBounds, style]}>{children}</View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

export function Card({
  children,
  style,
  muted = false,
  tone,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  muted?: boolean;
  tone?: 'default' | 'muted' | 'wash' | 'accent';
}) {
  const palette = usePalette();
  const { isCompact } = useResponsive();
  const resolvedTone = tone ?? (muted ? 'muted' : 'default');
  const bg =
    resolvedTone === 'muted'
      ? palette.muted
      : resolvedTone === 'wash'
        ? palette.softWash
        : resolvedTone === 'accent'
          ? palette.accentLight
          : palette.card;
  return (
    <View
      style={[
        styles.card,
        softShadowStyle(palette, false),
        {
          backgroundColor: bg,
          borderColor: palette.border,
          padding: isCompact ? 13 : spacing.md,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function AppButton({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'plum' | 'outline' | 'destructive' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const { isCompact } = useResponsive();
  const bg =
    variant === 'primary'
      ? palette.primary
      : variant === 'plum'
        ? palette.secondary
        : variant === 'secondary'
          ? palette.primaryLight
          : variant === 'destructive'
            ? palette.destructive
            : 'transparent';
  const fg =
    variant === 'primary'
      ? palette.primaryForeground
      : variant === 'plum'
        ? palette.secondaryForeground
        : variant === 'secondary'
          ? palette.primary
          : variant === 'destructive'
            ? palette.destructiveForeground
            : palette.primary;
  const borderColor = variant === 'outline' ? palette.border : 'transparent';

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        styles.button,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled || loading ? 0.55 : 1,
          paddingVertical: isCompact ? 11 : 13,
          paddingHorizontal: isCompact ? 14 : 18,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon}
          <Text style={[styles.buttonText, { color: fg, fontSize: isCompact ? 14 : 15 }]}>
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function AppInput({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry = false,
  keyboardType = 'default',
  autoCapitalize = 'none',
  multiline = false,
  helper,
  error,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
  helper?: string;
  error?: string | null;
}) {
  const palette = usePalette();
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.label, { color: palette.foreground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.mutedForeground}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        multiline={multiline}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          {
            backgroundColor: palette.card,
            color: palette.foreground,
            borderColor: error ? palette.destructive : palette.border,
          },
        ]}
      />
      {error ? (
        <Text style={[styles.helperText, { color: palette.destructive }]}>{error}</Text>
      ) : helper ? (
        <Text style={[styles.helperText, { color: palette.mutedForeground }]}>{helper}</Text>
      ) : null}
    </View>
  );
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'primary' | 'accent' | 'success' | 'destructive';
}) {
  const palette = usePalette();
  const bg =
    tone === 'primary'
      ? palette.primaryLight
      : tone === 'accent'
        ? palette.accentLight
        : tone === 'success'
          ? (palette.dark ? '#1f3616' : '#e9f6e2')
          : tone === 'destructive'
            ? (palette.dark ? '#3d1c1c' : '#fde8e8')
            : palette.muted;
  const color =
    tone === 'primary'
      ? palette.primary
      : tone === 'accent'
        ? palette.accentDeep
        : tone === 'success'
          ? palette.success
          : tone === 'destructive'
            ? palette.destructive
            : palette.mutedForeground;

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color }]}>
        {label}
      </Text>
    </View>
  );
}

export function ProgressBar({ percent }: { percent: number }) {
  const palette = usePalette();
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <View style={[styles.progressTrack, { backgroundColor: palette.chartTrack }]}>
      <View
        style={[
          styles.progressFill,
          { backgroundColor: palette.primary, width: `${clamped}%` },
        ]}
      />
    </View>
  );
}

export function Banner({
  message,
  tone = 'destructive',
}: {
  message: string;
  tone?: 'destructive' | 'primary' | 'success';
}) {
  const palette = usePalette();
  const bg =
    tone === 'destructive'
      ? (palette.dark ? '#3b1c1d' : '#fdecea')
      : tone === 'success'
        ? (palette.dark ? '#1f3616' : '#e9f6e2')
        : palette.primaryLight;
  const fg =
    tone === 'destructive'
      ? palette.destructive
      : tone === 'success'
        ? palette.success
        : palette.primary;
  return (
    <View style={[styles.banner, { backgroundColor: bg, borderColor: fg }]}>
      <Text style={[styles.bannerText, { color: fg }]}>{message}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  const palette = usePalette();
  return (
    <Card muted style={styles.emptyCard}>
      <Text style={[styles.emptyTitle, { color: palette.foreground }]}>{title}</Text>
      {subtitle ? (
        <Text style={[styles.emptySubtitle, { color: palette.mutedForeground }]}>{subtitle}</Text>
      ) : null}
      {action ? <View style={{ marginTop: 8 }}>{action}</View> : null}
    </Card>
  );
}

export function LoadingView({ label = 'Loading…' }: { label?: string }) {
  return <GlobalLoader label={label} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: { gap: spacing.md, paddingBottom: 32 },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    gap: spacing.sm,
  },
  button: {
    borderRadius: radii.pill,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: { fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  fieldGroup: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  helperText: { fontSize: 12 },
  badge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  progressTrack: {
    height: 8,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  banner: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: 12,
  },
  bannerText: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  emptyCard: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
