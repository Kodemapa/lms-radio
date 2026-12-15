import React, { createContext, useContext, useMemo, useState } from 'react';
import { Platform, ScrollView, View, type ScrollViewProps, type ViewProps } from 'react-native';

/**
 * Shared momentum setting. React Native's default lets a short flick coast for
 * several times the finger's travel. The scales differ: Android turns this into
 * friction (1 - rate), iOS uses it as the velocity kept per millisecond.
 * Pass it to any FlatList/SectionList added later so every screen feels the same.
 */
export const SCROLL_DECELERATION_RATE = Platform.select({ ios: 0.994, default: 0.94 });

const ScrollLockContext = createContext<((locked: boolean) => void) | null>(null);

/** Use instead of React Native's ScrollView so momentum is the same on every screen. */
export function AppScrollView({ scrollEnabled = true, children, ...props }: ScrollViewProps) {
  const [locked, setLocked] = useState(false);
  return (
    <ScrollView
      decelerationRate={SCROLL_DECELERATION_RATE}
      {...props}
      scrollEnabled={scrollEnabled && !locked}
    >
      <ScrollLockContext.Provider value={setLocked}>{children}</ScrollLockContext.Provider>
    </ScrollView>
  );
}

/**
 * Wraps a native view that scrolls itself (the PDF viewer). On Android the page
 * would otherwise take over vertical drags that start inside it, so the page is
 * held still while a finger is down here. iOS resolves nested scrolling natively.
 */
export function NestedScrollArea(props: ViewProps) {
  const setLocked = useContext(ScrollLockContext);
  const handlers = useMemo<ViewProps>(() => {
    if (Platform.OS !== 'android' || !setLocked) return {};
    const unlock = () => setLocked(false);
    return {
      onTouchStart: () => setLocked(true),
      onTouchEnd: (e) => {
        if (e.nativeEvent.touches.length === 0) unlock();
      },
      onTouchCancel: unlock,
    };
  }, [setLocked]);

  // Never leave the page locked if this unmounts mid-gesture.
  React.useEffect(() => () => setLocked?.(false), [setLocked]);

  return <View {...props} {...handlers} />;
}
