import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import { CaptureShieldProvider } from './src/components/CaptureShield';
import { ToastHost } from './src/components/Toast';
import { AuthProvider } from './src/context/AuthContext';
import { FullscreenVideoProvider } from './src/context/FullscreenVideoContext';
import { ThemeProvider } from './src/context/ThemeContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { usePalette } from './src/theme/tokens';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function AppInner() {
  const palette = usePalette();
  return (
    <>
      <StatusBar style={palette.dark ? 'light' : 'dark'} />
      <RootNavigator />
      <ToastHost />
    </>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
        <CaptureShieldProvider>
          <AppErrorBoundary>
            <AuthProvider>
              <FullscreenVideoProvider>
                <AppInner />
              </FullscreenVideoProvider>
            </AuthProvider>
          </AppErrorBoundary>
        </CaptureShieldProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
