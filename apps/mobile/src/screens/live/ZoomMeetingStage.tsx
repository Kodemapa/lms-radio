import { type LiveClassSummary, type LiveJoin, type WatermarkPayload } from '@obgyn/types';
import { AlertCircle, CalendarClock, LogIn, PhoneOff, Radio, Video } from 'lucide-react-native';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { returnToMeeting } from '../../../modules/live-watermark';
import { ProtectedSurface } from '../../components/ProtectedSurface';
import { AppButton, Badge } from '../../components/ui';
import { fonts, spacing, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';
import { LIVE } from './liveText';
import { NativeZoomSession } from './NativeZoomSession';

export type ZoomSessionStatus = 'idle' | 'connecting' | 'waiting' | 'joined';

interface Props {
  cls: LiveClassSummary;
  isHost: boolean;
  joinInfo: LiveJoin | null;
  inMeeting: boolean;
  joining: boolean;
  zoomStatus?: ZoomSessionStatus;
  /** This person left the meeting (Rejoin). */
  left: boolean;
  joinError: string | null;
  classStatus: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  watermark: WatermarkPayload;
  onJoin: () => void;
  onLeave: () => void;
  /** Learner, registration on: open "Your registration". */
  onManageRegistration?: () => void;
  onZoomJoined?: () => void;
  onZoomWaiting?: () => void;
  /** The native Zoom session failed (compatibility, authorisation, passcode, network…). */
  onZoomError?: (reason: string) => void;
}

class ZoomErrorBoundary extends React.Component<
  { onError: (reason: string) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error?.message || 'Zoom session failed unexpectedly.');
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

/**
 * Protected stage for a live class, with the desktop classroom's states: waiting for the
 * instructor, ready to join, connecting, joined, left (Rejoin), ended and cancelled. In ZOOM mode the
 * meeting or webinar opens in Zoom's native meeting screen (NativeZoomSession), with the
 * sliding watermark drawn over it; MOCK mode (development) is simulated here.
 */
export function ZoomMeetingStage({
  cls,
  isHost,
  joinInfo,
  inMeeting,
  joining,
  zoomStatus = 'joined',
  left,
  joinError,
  classStatus,
  watermark,
  onJoin,
  onLeave,
  onManageRegistration,
  onZoomJoined,
  onZoomWaiting,
  onZoomError,
}: Props) {
  const palette = usePalette();
  const webinar = joinInfo?.format === 'WEBINAR';
  const isZoomMode = joinInfo?.mode === 'ZOOM';
  const isConnecting = inMeeting && isZoomMode && zoomStatus === 'connecting';
  const isWaitingForHost = inMeeting && isZoomMode && zoomStatus === 'waiting';

  return (
    <ProtectedSurface watermark={watermark} style={styles.stage}>
      {inMeeting && isZoomMode ? (
        <ZoomErrorBoundary onError={(reason) => onZoomError?.(reason)}>
          <NativeZoomSession
            join={joinInfo}
            watermark={watermark}
            onJoined={() => onZoomJoined?.()}
            onWaitingForHost={() => onZoomWaiting?.()}
            onLeft={onLeave}
            onError={(reason) => onZoomError?.(reason)}
          />
        </ZoomErrorBoundary>
      ) : null}
      <View style={styles.inner}>
        {inMeeting ? (
          <>
            <View style={styles.topBar}>
              <Badge
                label={
                  joinInfo?.mode === 'MOCK'
                    ? webinar
                      ? 'Development mock webinar'
                      : LIVE.mockBadge
                    : webinar
                      ? 'Zoom webinar'
                      : 'Zoom meeting'
                }
                tone={isConnecting ? 'accent' : 'success'}
              />
              {isZoomMode ? <Badge label={`#${joinInfo.meetingNumber}`} tone="neutral" /> : null}
            </View>
            <View style={styles.center}>
              <View style={[styles.iconCircle, { backgroundColor: palette.primaryLight }]}>
                {isConnecting ? (
                  <ActivityIndicator size="small" color={palette.primary} />
                ) : (
                  <Radio size={28} color={palette.primary} />
                )}
              </View>
              <Text style={styles.title}>
                {isConnecting
                  ? 'Connecting to Zoom…'
                  : isWaitingForHost
                    ? 'Waiting for the host'
                    : LIVE.readyTitle}
              </Text>
              <Text style={styles.subtitle}>
                {isConnecting
                  ? 'Preparing the meeting inside the app. Keep this screen open.'
                  : isWaitingForHost
                    ? "The meeting hasn't started in Zoom yet. You'll enter automatically once the host starts it."
                    : isZoomMode
                      ? 'The class is open in Zoom’s meeting screen. Your attendance is recorded while you stay in it.'
                      : webinar && joinInfo?.mode === 'MOCK' && !joinInfo.host
                        ? 'Webinar: you’re watching. Ask questions in the Q&A panel.'
                        : `Joined as ${joinInfo?.userName ?? watermark.displayName}. Your attendance is recorded while you stay.`}
              </Text>
            </View>
            {isZoomMode && !isConnecting ? (
              <AppButton
                title="Return to meeting"
                icon={<Video size={16} color={palette.primaryForeground} />}
                onPress={() => {
                  returnToMeeting();
                }}
              />
            ) : null}
            <AppButton
              title={isConnecting ? 'Cancel' : LIVE.leave}
              variant="destructive"
              icon={<PhoneOff size={16} color={palette.destructiveForeground} />}
              onPress={onLeave}
            />
          </>
        ) : classStatus === 'SCHEDULED' ? (
          <View style={styles.center}>
            <CalendarClock size={40} color={palette.accent} />
            <Text style={styles.title}>{LIVE.waitingTitle}</Text>
            <Text style={styles.subtitle}>Scheduled for {formatDateTime(cls.startsAt)}</Text>
            <Text style={styles.subtitle}>{isHost ? LIVE.waitingHost : LIVE.waitingLearner}</Text>
            {!isHost && cls.registrationMode !== 'OFF' && onManageRegistration ? (
              <TouchableOpacity accessibilityRole="link" onPress={onManageRegistration} style={styles.link}>
                <Text style={[styles.linkText, { color: palette.accent }]}>{LIVE.manageRegistration}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : classStatus === 'LIVE' ? (
          <View style={styles.center}>
            <Text style={styles.title}>{left ? LIVE.youLeft : LIVE.readyTitle}</Text>
            {joinError ? (
              <View accessibilityRole="alert" style={styles.errorBox}>
                <AlertCircle size={16} color="#fecaca" style={{ marginTop: 2 }} />
                <Text style={styles.errorText}>{joinError}</Text>
              </View>
            ) : null}
            <AppButton
              title={joining ? LIVE.joining : joinError ? LIVE.retry : left ? LIVE.rejoin : LIVE.join}
              loading={joining}
              disabled={joining}
              icon={<LogIn size={16} color={palette.primaryForeground} />}
              onPress={onJoin}
              style={{ alignSelf: 'stretch', marginTop: spacing.xs }}
            />
          </View>
        ) : (
          <View style={styles.center}>
            <Text style={styles.title}>{classStatus === 'CANCELLED' ? LIVE.cancelledTitle : LIVE.endedTitle}</Text>
            {classStatus === 'CANCELLED' && cls.cancelReason ? <Text style={styles.subtitle}>Cancelled: {cls.cancelReason}</Text> : null}
          </View>
        )}
      </View>
    </ProtectedSurface>
  );
}

const styles = StyleSheet.create({
  stage: { borderRadius: 24, backgroundColor: '#1d1726', minHeight: 260 },
  inner: { padding: spacing.lg, gap: spacing.md, justifyContent: 'center', minHeight: 260 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  center: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  iconCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#ffffff', fontSize: 18, fontFamily: fonts.semibold, textAlign: 'center' },
  subtitle: { color: 'rgba(255,255,255,0.75)', fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    alignSelf: 'stretch',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 12,
    backgroundColor: 'rgba(220, 38, 38, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(254, 202, 202, 0.35)',
  },
  errorText: {
    flex: 1,
    color: '#fecaca',
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: fonts.medium, fontSize: 14, textDecorationLine: 'underline' },
});
