import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type ViewProps,
} from 'react-native';

/**
 * Shared momentum setting. React Native's default lets a short flick coast for
 * several times the finger's travel. The scales differ: Android turns this into
 * friction (1 - rate), iOS uses it as the velocity kept per millisecond.
 * Pass it to any FlatList/SectionList added later so every screen feels the same.
 */
export const SCROLL_DECELERATION_RATE = Platform.select({ ios: 0.994, default: 0.94 });

/** Space kept between the focused field and the keyboard / top edge. */
const GAP_BELOW = 24;
/** Above the input, leave room for its label. */
const GAP_ABOVE = 36;

const ScrollLockContext = createContext<((locked: boolean) => void) | null>(null);

/** Lets AppInput ask the scroll view around it to bring it into view on focus. */
const KeyboardScrollContext = createContext<(() => void) | null>(null);

/** Called by inputs on focus so the field is scrolled clear of the keyboard. */
export function useRevealFocusedInput(): () => void {
  return useContext(KeyboardScrollContext) ?? noop;
}

function noop() {}

type HostInstance = NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>>;

/**
 * Use instead of React Native's ScrollView so momentum is the same on every screen,
 * and so a focused text field is never hidden behind the keyboard.
 *
 * The Android app runs edge-to-edge, so the window no longer shrinks for the keyboard
 * (`adjustResize` has no effect). When the keyboard covers part of this scroll view,
 * a matching spacer is added at the end of the content, and the focused field is scrolled
 * just far enough to sit above the keyboard. Where the view has already been shrunk
 * (iOS KeyboardAvoidingView, or a Modal window that resizes) the overlap is zero and
 * only the scroll happens. Fields outside this scroll view are ignored.
 */
export function AppScrollView({
  scrollEnabled = true,
  children,
  onLayout,
  onScroll,
  scrollEventThrottle,
  ...props
}: ScrollViewProps) {
  const [locked, setLocked] = useState(false);
  const [keyboardSpace, setKeyboardSpace] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const innerRef = useRef<View>(null);
  const offsetY = useRef(0);
  const viewportHeight = useRef(0);
  const keyboardTop = useRef<number | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** How much of this scroll view the keyboard currently covers, in window coordinates. */
  const measureOverlap = useCallback((): Promise<number> => {
    const native = scrollRef.current?.getNativeScrollRef();
    const top = keyboardTop.current;
    if (!native || top == null) return Promise.resolve(0);
    return new Promise((resolve) => {
      // measure()'s page coordinates share the keyboard event's frame. measureInWindow
      // doesn't on edge-to-edge Android (it starts below the status bar).
      native.measure((_x, _y, _w, h, _px, pageY) => resolve(Math.max(0, pageY + h - top)));
    });
  }, []);

  /** Scroll so the focused field (if it is inside this view) sits clear of the keyboard. */
  const reveal = useCallback(async () => {
    const input = TextInput.State.currentlyFocusedInput() as HostInstance | null;
    const inner = innerRef.current;
    if (!input || !inner || keyboardTop.current == null) return;

    const field = await new Promise<{ y: number; h: number } | null>((resolve) => {
      input.measureLayout(
        inner as unknown as HostInstance,
        (_x, y, _w, h) => resolve({ y, h }),
        () => resolve(null), // Not inside this scroll view.
      );
    });
    if (!field) return;

    const overlap = await measureOverlap();
    // Room for the field plus its gap to clear the keyboard, even at the end of the content.
    setKeyboardSpace(overlap > 0 ? overlap + GAP_BELOW : 0);
    const visible = viewportHeight.current - overlap;
    if (visible <= 0) return;

    const current = offsetY.current;
    let next = current;
    if (field.y + field.h + GAP_BELOW > current + visible) {
      next = field.y + field.h + GAP_BELOW - visible;
    }
    if (field.y - GAP_ABOVE < next) {
      // Tall field (multiline) or one above the viewport: show its top and label.
      next = Math.max(0, field.y - GAP_ABOVE);
    }
    if (Math.abs(next - current) > 1) {
      // Let the spacer lay out first so the scroll isn't clamped short.
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: next, animated: true }));
    }
  }, [measureOverlap]);

  const scheduleReveal = useCallback(
    (delay = 60) => {
      if (pending.current) clearTimeout(pending.current);
      pending.current = setTimeout(() => {
        pending.current = null;
        void reveal();
      }, delay);
    },
    [reveal],
  );

  useEffect(() => {
    const onShow = (e: KeyboardEvent) => {
      keyboardTop.current = e.endCoordinates.screenY;
      scheduleReveal(Platform.OS === 'ios' ? 30 : 60);
    };
    const onHide = () => {
      keyboardTop.current = null;
      setKeyboardSpace(0);
    };
    const subs = [
      Keyboard.addListener('keyboardDidShow', onShow),
      Keyboard.addListener('keyboardDidHide', onHide),
    ];
    return () => {
      subs.forEach((s) => s.remove());
      if (pending.current) clearTimeout(pending.current);
    };
  }, [scheduleReveal]);

  /** For focus moving between fields while the keyboard is already open. */
  const revealOnFocus = useCallback(() => {
    if (!Keyboard.isVisible()) return; // keyboardDidShow will handle it.
    const metrics = Keyboard.metrics();
    if (metrics) keyboardTop.current = metrics.screenY;
    scheduleReveal(80);
  }, [scheduleReveal]);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      viewportHeight.current = e.nativeEvent.layout.height;
      onLayout?.(e);
    },
    [onLayout],
  );

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      offsetY.current = e.nativeEvent.contentOffset.y;
      onScroll?.(e);
    },
    [onScroll],
  );

  return (
    <ScrollView
      decelerationRate={SCROLL_DECELERATION_RATE}
      keyboardShouldPersistTaps="handled"
      {...props}
      ref={scrollRef}
      innerViewRef={innerRef as React.RefObject<View>}
      onLayout={handleLayout}
      onScroll={handleScroll}
      scrollEventThrottle={scrollEventThrottle ?? 32}
      scrollEnabled={scrollEnabled && !locked}
    >
      <ScrollLockContext.Provider value={setLocked}>
        <KeyboardScrollContext.Provider value={revealOnFocus}>
          {children}
        </KeyboardScrollContext.Provider>
      </ScrollLockContext.Provider>
      {keyboardSpace > 0 ? <View style={{ height: keyboardSpace }} /> : null}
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
