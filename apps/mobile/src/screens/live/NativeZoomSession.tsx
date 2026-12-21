import { type LiveJoin } from '@obgyn/types';
import { useZoom, useZoomEvents, ZoomSDKProvider } from '@zoom/meetingsdk-react-native';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

type ZoomJoin = Extract<LiveJoin, { mode: 'ZOOM' }>;

interface Props {
  join: ZoomJoin;
  /** The native meeting screen is up and this person is in the meeting or webinar. */
  onJoined: () => void;
  /** They left, or the host ended it. */
  onLeft: () => void;
  onError: (reason: string) => void;
}

// iOS and Android report success with different names.
const AUTH_OK = new Set(['MobileRTCAuthError_Success', 'ZOOM_ERROR_SUCCESS']);
const MEET_OK = new Set(['MobileRTCMeetError_Success', 'MEETING_ERROR_SUCCESS']);
const IN_MEETING = new Set(['MobileRTCMeetingState_InMeeting', 'InMeeting']);
const GONE = new Set(['MobileRTCMeetingState_Idle', 'MobileRTCMeetingState_Ended', 'MobileRTCMeetingState_Failed', 'Idle', 'Ended', 'Failed']);
/**
 * Android: ask for the camera and microphone before entering, so Zoom's mute / video buttons
 * work at once (Zoom's own screen otherwise fails silently on some devices). A refusal is not
 * an error: the learner can still watch and listen. Webinar attendees never send audio or
 * video, so they aren't asked. iOS asks by itself (usage strings in app.json).
 */
async function askForCameraAndMicrophone(join: ZoomJoin): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (join.format === 'WEBINAR' && !join.zak) return;
  try {
    await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.CAMERA,
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ]);
  } catch {
    // Not fatal: join without them.
  }
}

/** If the SDK never reports authorisation (e.g. it was already authorised), try anyway. */
const AUTH_FALLBACK_MS = 6_000;

/**
 * Zoom Meeting SDK for React Native: the class's meeting or webinar in Zoom's native meeting
 * screen, inside our app (never the Zoom app). The SDK is authorised with the join signature the
 * API signed with the class's own Zoom account, so classes on different accounts work.
 * The instructor who starts the class gets a ZAK and starts it as host; everyone else joins
 * with customerKey = their user id (attendance webhooks).
 *
 * Capture blocking: Zoom's meeting screen is its own Android activity, so FLAG_SECURE is set on
 * every activity by plugins/with-live-classes.js (CLAUDE.md rule 4).
 */
export function NativeZoomSession(props: Props) {
  const config = useMemo(() => ({ jwtToken: props.join.signature, domain: 'zoom.us', enableLog: false }), [props.join.signature]);
  return (
    <ZoomSDKProvider config={config}>
      <Session {...props} />
    </ZoomSDKProvider>
  );
}

function Session({ join, onJoined, onLeft, onError }: Props) {
  const zoom = useZoom();
  const entered = useRef(false);
  const connected = useRef(false);
  const handlers = useRef({ onJoined, onLeft, onError });
  handlers.current = { onJoined, onLeft, onError };

  const enter = useCallback(async () => {
    if (entered.current) return;
    entered.current = true;
    const common = {
      userName: join.userName,
      meetingNumber: join.meetingNumber,
      customerKey: join.customerKey,
      noInvite: true,
      noRecord: true,
      noDrivingMode: true,
      noMeetingEndMessage: true,
      // No Zoom-side registration: learners registered in the LMS.
      noWebinarRegisterDialog: true,
    };
    await askForCameraAndMicrophone(join);
    try {
      const result = join.zak
        ? await zoom.startMeeting({ ...common, zoomAccessToken: join.zak })
        : await zoom.joinMeeting({ ...common, password: join.password });
      if (!MEET_OK.has(result)) handlers.current.onError(String(result));
    } catch (error) {
      handlers.current.onError(error instanceof Error ? error.message : String(error));
    }
  }, [join, zoom]);

  useZoomEvents({
    onAuthReturn: ({ error }) => {
      if (AUTH_OK.has(error)) void enter();
      else handlers.current.onError(String(error));
    },
    onMeetingStateChange: ({ state }) => {
      if (IN_MEETING.has(state)) {
        connected.current = true;
        handlers.current.onJoined();
      } else if (connected.current && GONE.has(state)) {
        connected.current = false;
        handlers.current.onLeft();
      }
    },
    onMeetingError: ({ error, message }) => {
      if (!MEET_OK.has(error)) handlers.current.onError(message ?? String(error));
    },
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      void zoom.isInitialized().then((ready) => (ready ? enter() : undefined));
    }, AUTH_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [enter, zoom]);

  // Leaving the screen leaves the meeting (the SDK is torn down with it).
  useEffect(() => () => zoom.cleanup(), [zoom]);

  return null;
}
