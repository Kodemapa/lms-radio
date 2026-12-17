import { type LiveJoin, type WatermarkPayload } from '@obgyn/types';
import { PhoneOff, Radio, Video } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ProtectedSurface } from '../../components/ProtectedSurface';
import { AppButton, Badge } from '../../components/ui';
import { spacing, usePalette } from '../../theme/tokens';

interface Props {
  joinInfo: LiveJoin | null;
  inMeeting: boolean;
  joining: boolean;
  classStatus: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  watermark: WatermarkPayload;
  onJoin: () => void;
  onLeave: () => void;
}

/**
 * Protected native stage for live classes.
 * Supports server MOCK mode natively and isolates the ZOOM SDK integration point
 * so @zoom/meetingsdk-react-native can be plugged in when Zoom SDK binaries are configured.
 */
export function ZoomMeetingStage({
  joinInfo,
  inMeeting,
  joining,
  classStatus,
  watermark,
  onJoin,
  onLeave,
}: Props) {
  const palette = usePalette();

  return (
    <ProtectedSurface watermark={watermark} style={styles.stage}>
      <View style={styles.inner}>
        <View style={styles.topBar}>
          <Badge
            label={
              inMeeting
                ? joinInfo?.mode === 'MOCK'
                  ? 'MOCK SESSION ACTIVE'
                  : 'ZOOM MEETING CONNECTED'
                : classStatus
            }
            tone={inMeeting ? 'success' : classStatus === 'LIVE' ? 'primary' : 'neutral'}
          />
          {joinInfo?.mode === 'ZOOM' ? (
            <Badge label={`Zoom #${joinInfo.meetingNumber}`} tone="neutral" />
          ) : null}
        </View>

        <View style={styles.center}>
          <View style={[styles.iconCircle, { backgroundColor: palette.primaryLight }]}>
            {inMeeting ? (
              <Radio size={28} color={palette.primary} />
            ) : (
              <Video size={28} color={palette.primary} />
            )}
          </View>
          <Text style={styles.title}>
            {inMeeting
              ? joinInfo?.mode === 'MOCK'
                ? 'Mock Live Classroom Stage'
                : 'Zoom Meeting Stage Ready'
              : classStatus === 'ENDED'
                ? 'Live Class Has Ended'
                : 'Join Live Class Stream'}
          </Text>
          <Text style={styles.subtitle}>
            {inMeeting
              ? joinInfo?.mode === 'ZOOM'
                ? `Signed SDK credentials loaded for ${joinInfo.userName}. Attendance heartbeats are active every 20s.`
                : `Joined as ${joinInfo?.userName ?? watermark.displayName}. Attendance heartbeats are active.`
              : classStatus === 'ENDED'
                ? 'You can still review Q&A history and live quiz results below.'
                : 'Attendance is tracked automatically while you remain in the meeting stage.'}
          </Text>
        </View>

        <View style={styles.controls}>
          {inMeeting ? (
            <AppButton
              title="Leave Meeting"
              variant="destructive"
              icon={<PhoneOff size={16} color={palette.destructiveForeground} />}
              onPress={onLeave}
            />
          ) : classStatus !== 'ENDED' && classStatus !== 'CANCELLED' ? (
            <AppButton
              title={classStatus === 'LIVE' ? 'Join Meeting Stage' : 'Check & Join Stage'}
              loading={joining}
              icon={<Video size={16} color={palette.primaryForeground} />}
              onPress={onJoin}
            />
          ) : null}
        </View>
      </View>
    </ProtectedSurface>
  );
}

const styles = StyleSheet.create({
  stage: {
    borderRadius: 14,
    backgroundColor: '#191321',
    minHeight: 240,
  },
  inner: {
    padding: spacing.lg,
    gap: spacing.md,
    justifyContent: 'space-between',
    minHeight: 240,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  center: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#ffffff',
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
  },
  subtitle: {
    color: '#d4cadc',
    fontFamily: 'Inter_400Regular', fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  controls: {
    alignSelf: 'stretch',
  },
});
