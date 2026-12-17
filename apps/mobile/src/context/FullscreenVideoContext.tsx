import { StatusBar } from 'expo-status-bar';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

interface FullscreenState {
  id: string;
  node: React.ReactNode;
  onExit?: () => void;
}

interface FullscreenVideoContextValue {
  activeId: string | null;
  enterFullscreen: (id: string, node: React.ReactNode, onExit?: () => void) => void;
  updateFullscreen: (id: string, node: React.ReactNode) => void;
  exitFullscreen: (id?: string) => void;
}

const FullscreenVideoContext = createContext<FullscreenVideoContextValue>({
  activeId: null,
  enterFullscreen: () => undefined,
  updateFullscreen: () => undefined,
  exitFullscreen: () => undefined,
});

/**
 * Renders fullscreen video inside MainActivity's FLAG_SECURE window (above
 * NavigationContainer) so screenshots/recordings stay blocked, watermarks remain
 * visible, Android Back exits fullscreen cleanly, and landscape/portrait resize smoothly.
 */
export function FullscreenVideoProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<FullscreenState | null>(null);

  const exitFullscreen = useCallback((id?: string) => {
    setActive((prev) => {
      if (!prev) return null;
      if (id && prev.id !== id) return prev;
      if (prev.onExit) {
        queueMicrotask(prev.onExit);
      }
      return null;
    });
  }, []);

  const enterFullscreen = useCallback(
    (id: string, node: React.ReactNode, onExit?: () => void) => {
      setActive({ id, node, onExit });
    },
    [],
  );

  const updateFullscreen = useCallback((id: string, node: React.ReactNode) => {
    setActive((prev) => (prev && prev.id === id ? { ...prev, node } : prev));
  }, []);

  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exitFullscreen();
      return true;
    });
    return () => sub.remove();
  }, [active, exitFullscreen]);

  return (
    <FullscreenVideoContext.Provider
      value={{
        activeId: active?.id ?? null,
        enterFullscreen,
        updateFullscreen,
        exitFullscreen,
      }}
    >
      {children}
      {active ? (
        <View style={styles.overlay} pointerEvents="box-none">
          <StatusBar hidden animated />
          {active.node}
        </View>
      ) : null}
    </FullscreenVideoContext.Provider>
  );
}

export function useFullscreenVideo(): FullscreenVideoContextValue {
  return useContext(FullscreenVideoContext);
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 99,
    backgroundColor: '#000000',
  },
});
