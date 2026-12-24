import { type WatermarkPayload } from '@obgyn/types';
import { VideoView, type SurfaceType, type VideoPlayer } from 'expo-video';
import { Maximize2, Minimize2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFullscreenVideo } from '../context/FullscreenVideoContext';
import { holdLandscape } from '../utils/videoOrientation';
import { ProtectedSurface } from './ProtectedSurface';

const DOUBLE_TAP_MS = 320;
const MAX_TAP_DRIFT_PX = 24;
const MAX_DOUBLE_TAP_DIST_PX = 56;
const BOTTOM_CONTROLS_GUARD_PX = 68;
/** Centres our 40px button on Media3's own 48dp full-screen button. */
const BTN_RIGHT_PX = 6;
const BTN_BOTTOM_PX = 8;

interface Props {
  player: VideoPlayer;
  watermark?: WatermarkPayload | null;
  onShielded?: () => void;
  requiresLinearPlayback?: boolean;
  surfaceType?: SurfaceType;
  style?: StyleProp<ViewStyle>;
  /**
   * For players already inside a top-level React Native <Modal> (like course previews),
   * toggles fullscreen locally instead of mounting under MainActivity behind the Modal.
   */
  localFullscreenMode?: boolean;
  isFullscreen?: boolean;
  onFullscreenChange?: (fullscreen: boolean) => void;
}

/**
 * Reusable protected video player stage with:
 * - Double-tap anywhere on the video area to toggle full-screen
 * - One full-screen button, bottom right, where the native player puts its own. It covers the
 *   native button, which opens an un-watermarked Activity and is disabled here
 * - Full screen turns to landscape for landscape videos, so the video fills the screen
 * - Forensic watermark & CaptureShield active in both inline and full-screen modes
 * - Preserved playback position and play/pause state across transitions
 * - `contentFit="contain"` aspect-ratio preservation in portrait and landscape
 */
export function ProtectedVideoStage({
  player,
  watermark,
  onShielded,
  requiresLinearPlayback = false,
  surfaceType = 'textureView',
  style,
  localFullscreenMode = false,
  isFullscreen: controlledFullscreen,
  onFullscreenChange,
}: Props) {
  const stageId = useId();
  const insets = useSafeAreaInsets();
  const { activeId, enterFullscreen, updateFullscreen, exitFullscreen } = useFullscreenVideo();
  const [localFs, setLocalFs] = useState(false);

  const isFullscreen = localFullscreenMode
    ? (controlledFullscreen ?? localFs)
    : activeId === stageId;

  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTapRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const layoutSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const pendingStateRef = useRef<{ sec: number; playing: boolean } | null>(null);

  const restoreTransitionState = useCallback(() => {
    const saved = pendingStateRef.current;
    if (!saved) return;
    pendingStateRef.current = null;
    try {
      if (Number.isFinite(saved.sec) && Math.abs(player.currentTime - saved.sec) > 0.8) {
        player.currentTime = saved.sec;
      }
      if (saved.playing && !player.playing) {
        player.play();
      } else if (!saved.playing && player.playing) {
        player.pause();
      }
    } catch {
      // Ignore if player already released
    }
  }, [player]);

  const captureTransitionState = useCallback(() => {
    try {
      pendingStateRef.current = {
        sec: player.currentTime,
        playing: player.playing,
      };
    } catch {
      pendingStateRef.current = null;
    }
  }, [player]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    layoutSizeRef.current = { width, height };
  }, []);

  const renderVideoLayer = useCallback(
    (fullscreen: boolean, onToggle: () => void) => (
      <View
        onLayout={handleLayout}
        onTouchStart={(e: GestureResponderEvent) => {
          touchStartRef.current = {
            x: e.nativeEvent.pageX,
            y: e.nativeEvent.pageY,
            time: Date.now(),
          };
        }}
        onTouchEnd={(e: GestureResponderEvent) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          if (!start) return;

          const now = Date.now();
          const { pageX, pageY, locationY } = e.nativeEvent;
          const dx = Math.abs(pageX - start.x);
          const dy = Math.abs(pageY - start.y);
          if (dx > MAX_TAP_DRIFT_PX || dy > MAX_TAP_DRIFT_PX || now - start.time > 350) {
            return;
          }

          const { height } = layoutSizeRef.current;
          // Ignore taps on ExoPlayer's bottom scrubber/controls
          if (height > 0 && locationY > height - BOTTOM_CONTROLS_GUARD_PX) {
            lastTapRef.current = null;
            return;
          }

          const prev = lastTapRef.current;
          if (
            prev &&
            now - prev.time <= DOUBLE_TAP_MS &&
            Math.hypot(pageX - prev.x, pageY - prev.y) <= MAX_DOUBLE_TAP_DIST_PX
          ) {
            lastTapRef.current = null;
            onToggle();
          } else {
            lastTapRef.current = { x: pageX, y: pageY, time: now };
          }
        }}
        style={fullscreen ? styles.fullscreenContainer : styles.inlineContainer}
      >
        <ProtectedSurface
          watermark={watermark}
          onShielded={onShielded}
          style={fullscreen ? styles.fullscreenSurface : [styles.inlineSurface, style]}
        >
          <VideoView
            player={player}
            style={
              fullscreen
                ? [
                    styles.fullscreenVideo,
                    { left: insets.left, right: insets.right, bottom: insets.bottom },
                  ]
                : styles.video
            }
            contentFit="contain"
            nativeControls
            fullscreenOptions={{ enable: false }}
            requiresLinearPlayback={requiresLinearPlayback}
            surfaceType={surfaceType}
            onFirstFrameRender={restoreTransitionState}
          />
          <View
            // Taps on the button must not count towards the video's double tap.
            onTouchStart={(e) => e.stopPropagation()}
            style={[
              styles.fullscreenBtnSlot,
              fullscreen
                ? { bottom: insets.bottom + BTN_BOTTOM_PX, right: insets.right + BTN_RIGHT_PX }
                : { bottom: BTN_BOTTOM_PX, right: BTN_RIGHT_PX },
            ]}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={fullscreen ? 'Exit full screen' : 'Enter full screen'}
              hitSlop={6}
              onPress={onToggle}
              style={styles.fullscreenBtn}
            >
              {fullscreen ? (
                <Minimize2 size={20} color="#ffffff" />
              ) : (
                <Maximize2 size={20} color="#ffffff" />
              )}
            </TouchableOpacity>
          </View>
        </ProtectedSurface>
      </View>
    ),
    [
      handleLayout,
      insets.bottom,
      insets.left,
      insets.right,
      onShielded,
      player,
      requiresLinearPlayback,
      restoreTransitionState,
      style,
      surfaceType,
      watermark,
    ],
  );

  const toggleFullscreen = useCallback(() => {
    captureTransitionState();
    lastTapRef.current = null;
    if (localFullscreenMode) {
      const next = !isFullscreen;
      setLocalFs(next);
      onFullscreenChange?.(next);
      return;
    }
    if (isFullscreen) {
      exitFullscreen(stageId);
      onFullscreenChange?.(false);
    } else {
      enterFullscreen(
        stageId,
        renderVideoLayer(true, () => {
          captureTransitionState();
          exitFullscreen(stageId);
          onFullscreenChange?.(false);
        }),
        () => {
          captureTransitionState();
          onFullscreenChange?.(false);
        },
      );
      onFullscreenChange?.(true);
    }
  }, [
    captureTransitionState,
    enterFullscreen,
    exitFullscreen,
    isFullscreen,
    localFullscreenMode,
    onFullscreenChange,
    renderVideoLayer,
    stageId,
  ]);

  const fullscreenNode = useMemo(
    () =>
      !localFullscreenMode && isFullscreen
        ? renderVideoLayer(true, toggleFullscreen)
        : null,
    [isFullscreen, localFullscreenMode, renderVideoLayer, toggleFullscreen],
  );

  useEffect(() => {
    if (fullscreenNode) {
      updateFullscreen(stageId, fullscreenNode);
    }
  }, [fullscreenNode, stageId, updateFullscreen]);

  // Fill the screen: landscape videos turn it sideways; portrait ones already fit upright.
  useEffect(() => {
    if (!isFullscreen) return;
    let portraitVideo = false;
    try {
      const size = player.videoTrack?.size;
      portraitVideo = !!size && size.height > size.width;
    } catch {
      // Player already released
    }
    return portraitVideo ? undefined : holdLandscape();
  }, [isFullscreen, player]);

  // Restore position/play state reliably after inline <-> fullscreen mount switch
  useEffect(() => {
    if (!pendingStateRef.current) return;
    const t = setTimeout(restoreTransitionState, 90);
    return () => clearTimeout(t);
  }, [isFullscreen, restoreTransitionState]);

  useEffect(() => {
    return () => {
      if (!localFullscreenMode) {
        exitFullscreen(stageId);
      }
    };
  }, [exitFullscreen, localFullscreenMode, stageId]);

  if (localFullscreenMode) {
    return renderVideoLayer(isFullscreen, toggleFullscreen);
  }

  // Keep layout placeholder while host renders full-screen VideoView so scroll doesn't jump
  if (isFullscreen) {
    return <View style={[styles.inlinePlaceholder, style]} />;
  }

  return renderVideoLayer(false, toggleFullscreen);
}

const styles = StyleSheet.create({
  inlineContainer: { width: '100%' },
  inlineSurface: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    backgroundColor: '#0f0b13',
  },
  inlinePlaceholder: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    backgroundColor: '#0f0b13',
  },
  fullscreenContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  fullscreenSurface: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  video: {
    width: '100%',
    height: '100%',
  },
  fullscreenVideo: { position: 'absolute', top: 0 },
  fullscreenBtnSlot: { position: 'absolute', zIndex: 30 },
  // Opaque: older builds still draw the native button underneath.
  fullscreenBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#0f0b13',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
