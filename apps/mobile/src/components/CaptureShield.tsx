import * as ScreenCapture from 'expo-screen-capture';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

interface CaptureShieldState {
  /** True when the app is inactive/backgrounded or capture was recently detected. */
  shielded: boolean;
  reason: 'background' | 'screenshot' | null;
  dismissScreenshotShield: () => void;
}

const CaptureContext = createContext<CaptureShieldState>({
  shielded: false,
  reason: null,
  dismissScreenshotShield: () => undefined,
});

/**
 * CLAUDE.md rule 4: capture blocking is on app-wide, always.
 * - Android: FLAG_SECURE prevents screenshots, recordings, and task-switcher previews.
 * - iOS: hides content during recordings/mirroring and blurs protected views when inactive.
 */
export function CaptureShieldProvider({ children }: { children: React.ReactNode }) {
  ScreenCapture.usePreventScreenCapture();

  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const [screenshotDetected, setScreenshotDetected] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setAppState(next);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let sub: ScreenCapture.Subscription | null = null;
    void ScreenCapture.isAvailableAsync().then((ok) => {
      if (ok) {
        sub = ScreenCapture.addScreenshotListener(() => {
          setScreenshotDetected(true);
        });
      }
    });
    return () => {
      sub?.remove();
    };
  }, []);

  const backgrounded = appState !== 'active';
  const shielded = backgrounded || screenshotDetected;
  const reason: CaptureShieldState['reason'] = backgrounded
    ? 'background'
    : screenshotDetected
      ? 'screenshot'
      : null;

  return (
    <CaptureContext.Provider
      value={{
        shielded,
        reason,
        dismissScreenshotShield: () => setScreenshotDetected(false),
      }}
    >
      {children}
    </CaptureContext.Provider>
  );
}

export function useCaptureGuard(): CaptureShieldState {
  return useContext(CaptureContext);
}
