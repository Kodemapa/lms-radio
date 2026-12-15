import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { CaptureShieldProvider } from './src/components/CaptureShield';
import { AuthProvider } from './src/context/AuthContext';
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
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
        <CaptureShieldProvider>
          <AuthProvider>
            <AppInner />
          </AuthProvider>
        </CaptureShieldProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
