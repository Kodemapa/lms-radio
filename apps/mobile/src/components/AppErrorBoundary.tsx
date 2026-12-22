import { AlertTriangle, RefreshCw } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fonts, spacing, usePalette } from '../theme/tokens';
import { AppButton } from './ui';

/**
 * Last line of defence for rendering errors: instead of the app closing (release) or a red box
 * (debug), the learner sees a short message and can try again. Screens keep their own error
 * handling; Zoom has its own boundary (ZoomMeetingStage). Native Java crashes can't be caught here.
 */
export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    // Message only: component stacks can carry user data from props.
    console.warn('[AppErrorBoundary]', error?.message);
  }

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.container, { backgroundColor: palette.background }]} accessibilityRole="alert">
      <AlertTriangle size={36} color={palette.destructive} />
      <Text style={[styles.title, { color: palette.foreground }]}>Something went wrong</Text>
      <Text style={[styles.body, { color: palette.mutedForeground }]}>
        This screen hit an unexpected problem. Your progress is saved. Please try again.
      </Text>
      <AppButton title="Try again" icon={<RefreshCw size={15} color={palette.primaryForeground} />} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  title: { fontFamily: fonts.semibold, fontSize: 18, textAlign: 'center' },
  body: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 340 },
});
