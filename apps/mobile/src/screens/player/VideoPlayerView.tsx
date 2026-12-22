import {
  type CheckpointResult,
  type Playback,
  type VideoCheckpoint,
  unlockedUntilSec,
} from '@obgyn/types';
import {
  useVideoPlayer,
  type ContentType,
  type DRMOptions,
  type VideoSource,
} from 'expo-video';
import { CheckCircle2, Lock, RefreshCw, ShieldCheck } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { learningApi, mediaApi } from '../../api/endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import { ProtectedVideoStage } from '../../components/ProtectedVideoStage';
import { AppButton, Badge, Banner, Card, LoadingView } from '../../components/ui';
import { spacing, usePalette } from '../../theme/tokens';
import { formatClock } from '../../utils/format';

interface Props {
  lessonId: string;
  assetId: string;
  title: string;
  initialPositionSec: number;
  initialCompleted: boolean;
  enrolled: boolean;
  checkpoints: VideoCheckpoint[];
  onCheckpointsChange: (next: VideoCheckpoint[]) => void;
  onCompletedChange: (completed: boolean) => void;
}

function buildSource(playback: Playback): { source: VideoSource; drmWarning: string | null } {
  if (playback.kind === 'progressive') {
    return {
      source: { uri: playback.url, useCaching: false },
      drmWarning: null,
    };
  }

  const headers = playback.licenseHeaders ?? {};
  if (Platform.OS === 'ios') {
    const fairplayUrl = playback.licenseServers['com.apple.fps'];
    const drm: DRMOptions | undefined = fairplayUrl
      ? {
          type: 'fairplay',
          licenseServer: fairplayUrl,
          headers,
          ...(playback.fairPlayCertificateUrl
            ? { certificateUrl: playback.fairPlayCertificateUrl }
            : {}),
        }
      : undefined;
    return {
      source: {
        uri: playback.hlsUrl,
        contentType: 'hls' as ContentType,
        useCaching: false,
        ...(drm ? { drm } : {}),
      },
      drmWarning: drm ? null : 'FairPlay license server not configured for this stream.',
    };
  }

  const widevineUrl = playback.licenseServers['com.widevine.alpha'];
  const playreadyUrl = playback.licenseServers['com.microsoft.playready'];
  const clearkeyUrl = playback.licenseServers['org.w3.clearkey'];
  let drm: DRMOptions | undefined;
  if (widevineUrl) {
    drm = { type: 'widevine', licenseServer: widevineUrl, headers };
  } else if (playreadyUrl) {
    drm = { type: 'playready', licenseServer: playreadyUrl, headers };
  } else if (clearkeyUrl) {
    drm = { type: 'clearkey', licenseServer: clearkeyUrl, headers };
  }

  return {
    source: {
      uri: playback.dashUrl,
      contentType: 'dash' as ContentType,
      useCaching: false,
      ...(drm ? { drm } : {}),
    },
    drmWarning: drm ? null : 'DRM license server not configured for Android playback.',
  };
}

function isClearKeyDrmFailure(playback: Playback | null, message: string): boolean {
  if (!playback || playback.kind !== 'drm') return false;
  if (playback.provider === 'clearkey') return true;
  return /drm|clearkey|cannot_handle|encryption/i.test(message);
}

/**
 * Turns a native player error into a learner-facing message. The raw text is never shown or logged:
 * ExoPlayer messages can embed stream URLs, signed query strings and DRM plugin dumps.
 */
function describePlaybackError(message: string): string {
  const m = message.toLowerCase();
  if (/\b(401|403)\b|unauthori[sz]ed|forbidden|expired|invalid.?token/.test(m)) {
    return 'Your playback session has expired. Tap Retry to get a fresh stream.';
  }
  if (/drm|clearkey|license|licence|keysystem|cannot_handle|encryption|mediadrm/.test(m)) {
    return 'The protected stream could not be unlocked on this device. Tap Retry to request a new licence.';
  }
  if (/network|timeout|timed out|unable to connect|unknownhost|connection|offline|socket|\b5\d\d\b/.test(m)) {
    return 'Network problem while loading the video. Check your connection and tap Retry.';
  }
  if (/decoder|codec|format|unsupported|mime/.test(m)) {
    return 'This video format could not be played on this device. Tap Retry, or try another device.';
  }
  return 'The video could not be played. Tap Retry to reload it.';
}

export function VideoPlayerView({
  lessonId,
  assetId,
  title,
  initialPositionSec,
  initialCompleted,
  enrolled,
  checkpoints,
  onCheckpointsChange,
  onCompletedChange,
}: Props) {
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [playback, setPlayback] = useState<Playback | null>(null);
  const [playerSource, setPlayerSource] = useState<VideoSource | null>(null);
  const [drmWarning, setDrmWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [activeCheckpoint, setActiveCheckpoint] = useState<VideoCheckpoint | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [checkpointFeedback, setCheckpointFeedback] = useState<CheckpointResult | null>(null);
  const [submittingCheckpoint, setSubmittingCheckpoint] = useState(false);

  const initialSeekDoneRef = useRef(false);
  const completedRef = useRef(initialCompleted);
  const lastSyncAtRef = useRef(0);
  const currentTimeRef = useRef(initialPositionSec);
  const playbackRef = useRef<Playback | null>(null);
  playbackRef.current = playback;
  const fallbackAttemptedRef = useRef(false);
  const fallbackInFlightRef = useRef(false);
  const wasPlayingRef = useRef(false);
  const autoPlayOnReadyRef = useRef(false);
  const activeCheckpointRef = useRef<VideoCheckpoint | null>(null);
  activeCheckpointRef.current = activeCheckpoint;

  const gateSec = useMemo(() => unlockedUntilSec(checkpoints), [checkpoints]);
  const gateSecRef = useRef(gateSec);
  gateSecRef.current = gateSec;

  const checkpointsRef = useRef(checkpoints);
  checkpointsRef.current = checkpoints;

  const player = useVideoPlayer(playerSource, (instance) => {
    instance.timeUpdateEventInterval = 1;
    instance.loop = false;
    instance.keepScreenOnWhilePlaying = true;
  });

  const applyPlayback = useCallback((next: Playback) => {
    const built = buildSource(next);
    setPlayback(next);
    setDrmWarning(built.drmWarning);
    setPlayerSource(built.source);
  }, []);

  const fetchProgressiveFallback = useCallback(async (): Promise<Playback> => {
    const signed = await mediaApi.signedUrl(assetId);
    return {
      kind: 'progressive',
      url: signed.url,
      expiresAt: signed.expiresAt,
      mimeType: signed.mimeType,
      watermark: signed.watermark,
    };
  }, [assetId]);

  const loadGrant = useCallback(async () => {
    fallbackAttemptedRef.current = false;
    fallbackInFlightRef.current = false;
    autoPlayOnReadyRef.current = false;
    try {
      setError(null);
      setPlayerError(null);
      const next = await mediaApi.playback(assetId);
      applyPlayback(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load protected video stream.');
    } finally {
      setLoading(false);
    }
  }, [applyPlayback, assetId]);

  useEffect(() => {
    completedRef.current = initialCompleted;
  }, [initialCompleted]);

  useEffect(() => {
    initialSeekDoneRef.current = false;
    void loadGrant();
  }, [loadGrant]);

  useEffect(() => {
    if (!playback) return;
    const msUntilExpiry = new Date(playback.expiresAt).getTime() - Date.now();
    const refreshDelay = Math.max(25_000, msUntilExpiry - 60_000);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const fresh = fallbackAttemptedRef.current
            ? await fetchProgressiveFallback()
            : await mediaApi.playback(assetId);
          setPlayback(fresh);
          const { source: freshSource } = buildSource(fresh);
          const resumeSec = currentTimeRef.current;
          const shouldResume = player.playing || wasPlayingRef.current;
          await player.replaceAsync(freshSource);
          if (resumeSec > 1) {
            player.currentTime = resumeSec;
          }
          if (shouldResume) {
            player.play();
          }
        } catch {
          // Next refresh or manual retry handles transient expiry issues
        }
      })();
    }, refreshDelay);
    return () => clearTimeout(timer);
  }, [assetId, fetchProgressiveFallback, playback, player]);

  const syncProgress = useCallback(
    async (positionSec: number, completed?: boolean) => {
      if (!enrolled) return;
      try {
        await learningApi.updateProgress(lessonId, {
          positionSec: Math.max(0, Math.floor(positionSec)),
          ...(completed ? { completed: true } : {}),
        });
        if (completed) {
          completedRef.current = true;
          onCompletedChange(true);
        }
      } catch {
        // Non-blocking telemetry
      }
    },
    [enrolled, lessonId, onCompletedChange],
  );

  useEffect(() => {
    const playingSub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) {
        wasPlayingRef.current = true;
      } else if (player.status === 'readyToPlay') {
        wasPlayingRef.current = false;
      }
    });

    const statusSub = player.addListener('statusChange', ({ status, error: err }) => {
      if (status === 'error' && err) {
        if (
          !fallbackAttemptedRef.current &&
          !fallbackInFlightRef.current &&
          isClearKeyDrmFailure(playbackRef.current, err.message)
        ) {
          fallbackAttemptedRef.current = true;
          fallbackInFlightRef.current = true;
          autoPlayOnReadyRef.current = wasPlayingRef.current;
          setPlayerError(null);
          void fetchProgressiveFallback()
            .then((fallback) => {
              applyPlayback(fallback);
            })
            .catch(() => {
              setPlayerError(describePlaybackError(err.message));
            })
            .finally(() => {
              fallbackInFlightRef.current = false;
            });
          return;
        }
        setPlayerError(describePlaybackError(err.message));
      } else if (status === 'readyToPlay') {
        setPlayerError(null);
        if (!initialSeekDoneRef.current && initialPositionSec > 1) {
          initialSeekDoneRef.current = true;
          const cap = gateSecRef.current;
          const safePos =
            cap !== null ? Math.min(initialPositionSec, Math.max(0, cap - 1)) : initialPositionSec;
          player.currentTime = safePos;
        }
        if (autoPlayOnReadyRef.current) {
          autoPlayOnReadyRef.current = false;
          player.play();
        }
      }
    });

    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      currentTimeRef.current = currentTime;
      const cap = gateSecRef.current;
      if (cap !== null && currentTime >= cap) {
        player.pause();
        player.currentTime = Math.max(0, cap - 0.3);
        const pending = checkpointsRef.current.find((c) => !c.passed && c.atSec === cap);
        if (pending && activeCheckpointRef.current?.id !== pending.id) {
          setSelectedOptions([]);
          setCheckpointFeedback(null);
          setActiveCheckpoint(pending);
        }
        return;
      }

      const now = Date.now();
      if (now - lastSyncAtRef.current >= 15_000) {
        lastSyncAtRef.current = now;
        const dur = player.duration;
        const nearEnd = dur > 0 && currentTime >= dur - 5 && cap === null;
        void syncProgress(currentTime, nearEnd && !completedRef.current ? true : undefined);
      }
    });

    const endSub = player.addListener('playToEnd', () => {
      wasPlayingRef.current = false;
      if (gateSecRef.current === null && !completedRef.current) {
        void syncProgress(player.duration || currentTimeRef.current, true);
      }
    });

    return () => {
      playingSub.remove();
      statusSub.remove();
      timeSub.remove();
      endSub.remove();
    };
  }, [applyPlayback, fetchProgressiveFallback, initialPositionSec, player, syncProgress]);

  useEffect(() => {
    return () => {
      if (enrolled && currentTimeRef.current > 0) {
        void learningApi.updateProgress(lessonId, {
          positionSec: Math.floor(currentTimeRef.current),
        });
      }
    };
  }, [enrolled, lessonId]);

  const toggleOption = (optionId: string, allowMultiple: boolean) => {
    setCheckpointFeedback(null);
    setSelectedOptions((prev) => {
      if (allowMultiple) {
        return prev.includes(optionId) ? prev.filter((x) => x !== optionId) : [...prev, optionId];
      }
      return [optionId];
    });
  };

  const handleSubmitCheckpoint = async () => {
    if (!activeCheckpoint || selectedOptions.length === 0) return;
    setSubmittingCheckpoint(true);
    setError(null);
    try {
      const result = await learningApi.answerCheckpoint(
        lessonId,
        activeCheckpoint.id,
        selectedOptions,
      );
      setCheckpointFeedback(result);
      if (result.correct) {
        const updated = checkpoints.map((c) =>
          c.id === activeCheckpoint.id ? { ...c, passed: true } : c,
        );
        onCheckpointsChange(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit checkpoint answer.');
    } finally {
      setSubmittingCheckpoint(false);
    }
  };

  const handleResumeAfterCheckpoint = () => {
    setActiveCheckpoint(null);
    setCheckpointFeedback(null);
    setSelectedOptions([]);
    player.play();
  };

  const handleShielded = useCallback(() => {
    player.pause();
  }, [player]);

  if (loading) {
    return <LoadingView label="Preparing protected video stream..." />;
  }

  return (
    <View style={{ gap: spacing.md }}>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {error && !playerSource ? (
        <AppButton
          title="Retry"
          variant="outline"
          icon={<RefreshCw size={15} color={palette.primary} />}
          onPress={() => void loadGrant()}
        />
      ) : null}
      {drmWarning ? <Banner message={drmWarning} tone="primary" /> : null}
      {playerError ? (
        <View style={styles.playerErrorBox}>
          <Banner message={playerError} tone="destructive" />
          <AppButton
            title="Retry"
            variant="outline"
            icon={<RefreshCw size={15} color={palette.primary} />}
            onPress={() => void loadGrant()}
          />
        </View>
      ) : null}

      <ProtectedVideoStage
        player={player}
        watermark={playback?.watermark}
        onShielded={handleShielded}
        requiresLinearPlayback={gateSec !== null}
        surfaceType={
          playback?.kind === 'drm' && playback.provider !== 'clearkey'
            ? 'surfaceView'
            : 'textureView'
        }
        style={styles.videoFrame}
      />

      <View style={styles.metaBar}>
        <View style={styles.metaBadges}>
          <Badge
            label={playback?.kind === 'drm' ? `DRM (${playback.provider})` : 'Protected Stream'}
            tone="primary"
          />
          {gateSec !== null ? (
            <Badge label={`Checkpoint @ ${formatClock(gateSec)}`} tone="accent" />
          ) : checkpoints.length > 0 ? (
            <Badge label="All checkpoints passed" tone="success" />
          ) : null}
        </View>
        <TouchableOpacity onPress={() => void loadGrant()} style={styles.refreshChip}>
          <RefreshCw size={14} color={palette.primary} />
          <Text style={[styles.refreshText, { color: palette.primary }]}>Refresh Grant</Text>
        </TouchableOpacity>
      </View>

      {checkpoints.length > 0 ? (
        <Card>
          <View style={styles.checkpointHeader}>
            <ShieldCheck size={18} color={palette.primary} />
            <Text style={[styles.cardTitle, { color: palette.foreground }]}>
              In-Video Checkpoints ({checkpoints.filter((c) => c.passed).length}/{checkpoints.length}
              )
            </Text>
          </View>
          <Text style={[styles.helperText, { color: palette.mutedForeground }]}>
            {title} pauses at each checkpoint until you answer correctly.
          </Text>
          <View style={{ gap: spacing.xs }}>
            {checkpoints.map((cp) => (
              <TouchableOpacity
                key={cp.id}
                onPress={() => {
                  if (gateSec !== null && cp.atSec > gateSec && !cp.passed) return;
                  player.pause();
                  player.currentTime = Math.max(0, cp.atSec - 0.3);
                  if (!cp.passed) {
                    setSelectedOptions([]);
                    setCheckpointFeedback(null);
                    setActiveCheckpoint(cp);
                  }
                }}
                style={[
                  styles.cpRow,
                  { borderColor: palette.border, backgroundColor: palette.muted },
                ]}
              >
                {cp.passed ? (
                  <CheckCircle2 size={16} color={palette.success} />
                ) : gateSec !== null && cp.atSec > gateSec ? (
                  <Lock size={16} color={palette.mutedForeground} />
                ) : (
                  <ShieldCheck size={16} color={palette.accent} />
                )}
                <Text style={[styles.cpTime, { color: palette.mutedForeground }]}>
                  {formatClock(cp.atSec)}
                </Text>
                <Text style={[styles.cpText, { color: palette.foreground }]} numberOfLines={1}>
                  {cp.text}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </Card>
      ) : null}

      <Modal visible={Boolean(activeCheckpoint)} transparent animationType="slide">
        <View style={[styles.modalBackdrop, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <AppScrollView
            style={{ maxHeight: height * 0.78 }}
            contentContainerStyle={[styles.modalSheet, { backgroundColor: palette.card }]}
          >
            <Badge
              label={`Checkpoint at ${formatClock(activeCheckpoint?.atSec ?? 0)}`}
              tone="primary"
            />
            <Text style={[styles.modalQuestion, { color: palette.foreground }]}>
              {activeCheckpoint?.text}
            </Text>

            <View style={{ gap: spacing.xs }}>
              {activeCheckpoint?.options.map((opt) => {
                const selected = selectedOptions.includes(opt.id);
                return (
                  <TouchableOpacity
                    key={opt.id}
                    disabled={checkpointFeedback?.correct}
                    onPress={() => toggleOption(opt.id, activeCheckpoint.allowMultiple)}
                    style={[
                      styles.optionCard,
                      {
                        borderColor: selected ? palette.primary : palette.border,
                        backgroundColor: selected ? palette.primaryLight : palette.muted,
                      },
                    ]}
                  >
                    <Text style={[styles.optionText, { color: palette.foreground }]}>
                      {opt.text}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {checkpointFeedback ? (
              <Banner
                tone={checkpointFeedback.correct ? 'success' : 'destructive'}
                message={
                  checkpointFeedback.correct
                    ? checkpointFeedback.explanation ?? 'Correct! Playback is now unlocked.'
                    : `Not quite right (attempt #${checkpointFeedback.attempts}). Try again.`
                }
              />
            ) : null}

            {checkpointFeedback?.correct ? (
              <AppButton title="Continue Video" onPress={handleResumeAfterCheckpoint} />
            ) : (
              <View style={styles.modalActions}>
                <AppButton
                  title="Submit Answer"
                  loading={submittingCheckpoint}
                  disabled={selectedOptions.length === 0}
                  onPress={() => void handleSubmitCheckpoint()}
                  style={{ flex: 1, minWidth: 130 }}
                />
                <AppButton
                  title="Close"
                  variant="ghost"
                  onPress={() => setActiveCheckpoint(null)}
                />
              </View>
            )}
          </AppScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  videoFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    backgroundColor: '#0f0b13',
  },
  video: {
    width: '100%',
    height: '100%',
  },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  metaBadges: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  playerErrorBox: { gap: spacing.sm },
  refreshChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  refreshText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  checkpointHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  helperText: {
    fontFamily: 'Inter_400Regular', fontSize: 13,
  },
  cpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
  },
  cpTime: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    minWidth: 44,
  },
  cpText: {
    fontFamily: 'Inter_400Regular', fontSize: 13,
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 11, 19, 0.72)',
    justifyContent: 'flex-end',
    padding: spacing.md,
  },
  modalSheet: {
    borderRadius: 16,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalQuestion: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
    lineHeight: 22,
  },
  optionCard: {
    padding: spacing.md,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  optionText: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
  },
  modalActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
  },
});
