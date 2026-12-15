import {
  type CheckpointResult,
  type Playback,
  type VideoCheckpoint,
  unlockedUntilSec,
} from '@obgyn/types';
import {
  useVideoPlayer,
  VideoView,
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
import { ProtectedSurface } from '../../components/ProtectedSurface';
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

  const gateSec = useMemo(() => unlockedUntilSec(checkpoints), [checkpoints]);
  const gateSecRef = useRef(gateSec);
  gateSecRef.current = gateSec;

  const checkpointsRef = useRef(checkpoints);
  checkpointsRef.current = checkpoints;

  const { source, drmWarning } = useMemo(
    () =>
      playback
        ? buildSource(playback)
        : { source: null as VideoSource | null, drmWarning: null },
    [playback],
  );

  const player = useVideoPlayer(source, (instance) => {
    instance.timeUpdateEventInterval = 1;
    instance.loop = false;
    instance.keepScreenOnWhilePlaying = true;
  });

  const loadGrant = useCallback(async () => {
    try {
      setError(null);
      const next = await mediaApi.playback(assetId);
      setPlayback(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load protected video stream.');
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    initialSeekDoneRef.current = false;
    completedRef.current = initialCompleted;
    void loadGrant();
  }, [initialCompleted, loadGrant]);

  useEffect(() => {
    if (!playback) return;
    const msUntilExpiry = new Date(playback.expiresAt).getTime() - Date.now();
    const refreshDelay = Math.max(25_000, msUntilExpiry - 60_000);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const fresh = await mediaApi.playback(assetId);
          setPlayback(fresh);
          const { source: freshSource } = buildSource(fresh);
          const resumeSec = currentTimeRef.current;
          if (freshSource) {
            await player.replaceAsync(freshSource);
            if (resumeSec > 1) {
              player.currentTime = resumeSec;
            }
          }
        } catch {
          // Next refresh or manual retry handles transient expiry issues
        }
      })();
    }, refreshDelay);
    return () => clearTimeout(timer);
  }, [assetId, playback, player]);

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
    const statusSub = player.addListener('statusChange', ({ status, error: err }) => {
      if (status === 'error' && err) {
        setPlayerError(err.message);
      } else if (status === 'readyToPlay') {
        setPlayerError(null);
        if (!initialSeekDoneRef.current && initialPositionSec > 1) {
          initialSeekDoneRef.current = true;
          const cap = gateSecRef.current;
          const safePos =
            cap !== null ? Math.min(initialPositionSec, Math.max(0, cap - 1)) : initialPositionSec;
          player.currentTime = safePos;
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
        if (pending) {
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
      if (gateSecRef.current === null && !completedRef.current) {
        void syncProgress(player.duration || currentTimeRef.current, true);
      }
    });

    return () => {
      statusSub.remove();
      timeSub.remove();
      endSub.remove();
    };
  }, [initialPositionSec, player, syncProgress]);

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

  if (loading) {
    return <LoadingView label="Preparing protected video stream..." />;
  }

  return (
    <View style={{ gap: spacing.md }}>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {drmWarning ? <Banner message={drmWarning} tone="primary" /> : null}
      {playerError ? (
        <Banner
          message={`Playback issue: ${playerError}. You can refresh the stream token below.`}
          tone="destructive"
        />
      ) : null}

      <ProtectedSurface
        watermark={playback?.watermark}
        onShielded={() => player.pause()}
        style={styles.videoFrame}
      >
        <VideoView
          player={player}
          style={styles.video}
          contentFit="contain"
          nativeControls
          allowsFullscreen
          requiresLinearPlayback={gateSec !== null}
          surfaceType={playback?.kind === 'drm' ? 'surfaceView' : 'textureView'}
        />
      </ProtectedSurface>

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
  refreshChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  refreshText: {
    fontSize: 12,
    fontWeight: '600',
  },
  checkpointHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 13,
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
    fontWeight: '700',
    minWidth: 44,
  },
  cpText: {
    fontSize: 13,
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
    fontWeight: '700',
    lineHeight: 22,
  },
  optionCard: {
    padding: spacing.md,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  optionText: {
    fontSize: 14,
    fontWeight: '500',
  },
  modalActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'center',
  },
});
