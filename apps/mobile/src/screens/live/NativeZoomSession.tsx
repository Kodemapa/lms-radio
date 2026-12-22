import { type LiveJoin, type WatermarkPayload } from '@obgyn/types';
import { useZoom, useZoomEvents, ZoomSDKProvider } from '@zoom/meetingsdk-react-native';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import {
  getZoomNativeSupport,
  hideLiveWatermark,
  showLiveWatermark,
} from '../../../modules/live-watermark';
import { toast } from '../../components/Toast';

type ZoomJoin = Extract<LiveJoin, { mode: 'ZOOM' }>;

export interface ZoomCompatibilityResult {
  supported: boolean;
  reason?: string;
  message?: string;
}

interface Props {
  join: ZoomJoin;
  /** Drawn natively over Zoom's meeting screens while the session is open (CLAUDE.md rule 3). */
  watermark: WatermarkPayload;
  /** The native meeting screen is up and this person is in the meeting or webinar. */
  onJoined: () => void;
  /** Connected to Zoom, waiting for the host to start the meeting. */
  onWaitingForHost?: () => void;
  /** They left, or the host ended it. */
  onLeft: () => void;
  /** Joining, authorization, compatibility, or validation failed (user stays on classroom screen). */
  onError: (reason: string) => void;
}

// iOS and Android report success with different names.
const AUTH_OK = new Set(['MobileRTCAuthError_Success', 'ZOOM_ERROR_SUCCESS']);
const MEET_OK = new Set(['MobileRTCMeetError_Success', 'MEETING_ERROR_SUCCESS']);
const IN_MEETING = new Set(['MobileRTCMeetingState_InMeeting', 'InMeeting']);
const WAITING_FOR_HOST = new Set(['MobileRTCMeetingState_WaitingForHost', 'WaitingForHost']);
const GONE = new Set([
  'MobileRTCMeetingState_Idle',
  'MobileRTCMeetingState_Ended',
  'MobileRTCMeetingState_Failed',
  'Idle',
  'Ended',
  'Failed',
]);
const FAILED_STATES = new Set(['MobileRTCMeetingState_Failed', 'Failed']);

/** If the SDK never reports authorisation (e.g. it was already authorised), check isInitialized(). */
const AUTH_FALLBACK_MS = 6_000;
/** Timeout if Zoom neither connects nor reports an error (e.g. stalled network). */
const CONNECT_TIMEOUT_MS = 30_000;

/**
 * Validates required Zoom join parameters before initializing the SDK or joining.
 * Never returns or logs sensitive credentials, tokens, or passcodes.
 */
export function validateZoomJoinParams(join: ZoomJoin): string | null {
  if (!join.signature || typeof join.signature !== 'string' || !join.signature.trim()) {
    return 'Missing Zoom session authorization. Please try again.';
  }
  const normalizedMeetingNumber = (join.meetingNumber ?? '').replace(/[\s-]/g, '');
  if (!normalizedMeetingNumber || !/^\d{6,15}$/.test(normalizedMeetingNumber)) {
    return 'The meeting number for this class is invalid. Please contact the instructor.';
  }
  if (!join.userName || typeof join.userName !== 'string' || !join.userName.trim()) {
    return 'Missing participant display name. Please refresh the classroom and try again.';
  }
  if (join.zak !== undefined && join.zak !== null && (typeof join.zak !== 'string' || !join.zak.trim())) {
    return 'Invalid host session credentials. Please try starting the class again.';
  }
  return null;
}

/**
 * Verifies that the native Zoom Meeting SDK module and architecture-matching native libraries
 * are available before mounting `ZoomSDKProvider`, preventing fatal `UnsatisfiedLinkError`
 * crashes on incompatible x86/x86_64 builds or un-rebuilt dev clients.
 */
export function checkZoomCompatibility(): ZoomCompatibilityResult {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return {
      supported: false,
      reason: 'PLATFORM_UNSUPPORTED',
      message: 'In-app Zoom classes are supported only on Android and iOS devices.',
    };
  }

  if (!NativeModules.RNZoomSDK) {
    return {
      supported: false,
      reason: 'MODULE_MISSING',
      message:
        'The Zoom Meeting SDK is not installed in this app build. Rebuild the app and try again.',
    };
  }

  const support = getZoomNativeSupport();
  if (Platform.OS === 'android') {
    if (!support) {
      return {
        supported: false,
        reason: 'OLD_BUILD',
        message:
          'This Android build is missing the Zoom compatibility check and may crash on incompatible emulators. Rebuild the app with ARM support (arm64-v8a / armeabi-v7a) and try again.',
      };
    }
    if (!support.supported) {
      return {
        supported: false,
        reason: support.reason ?? 'UNSUPPORTED_ARCH',
        message:
          support.message ??
          'This device or emulator architecture is not supported by the Zoom Meeting SDK.',
      };
    }
  } else if (support && !support.supported) {
    return {
      supported: false,
      reason: support.reason ?? 'UNSUPPORTED_ARCH',
      message: support.message ?? 'The Zoom Meeting SDK is not available on this device.',
    };
  }

  return { supported: true };
}

/**
 * Maps Zoom SDK error codes into clear, user-friendly messages without exposing tokens or passcodes.
 */
export function formatZoomError(rawReason: string): string {
  const code = (rawReason ?? '').trim();
  if (!code) return "Couldn't join the meeting. Please try again.";

  // Already a friendly human-readable sentence from our own validation/preflight checks.
  if (code.includes(' ') && !code.includes('Error_') && !code.includes('ERROR_') && !code.includes('SDKERR_')) {
    return code;
  }

  const upper = code.toUpperCase();
  if (upper.includes('MEETING_NOT_START') || upper.includes('MEETINGNOTSTART')) {
    return "This meeting hasn't started yet. Wait for the instructor to start it in Zoom, then try again.";
  }
  if (upper.includes('MEETING_NOT_EXIST') || upper.includes('MEETINGNOTEXIST')) {
    return 'This Zoom meeting could not be found. It may have been removed or rescheduled.';
  }
  if (upper.includes('MEETING_OVER') || upper.includes('MEETINGOVER')) {
    return 'This meeting has already ended.';
  }
  if (upper.includes('PASSWORD') || upper.includes('PASSCODE')) {
    return 'The meeting passcode was rejected. Refresh the classroom or contact the instructor.';
  }
  if (
    upper.includes('NETWORK_UNAVAILABLE') ||
    upper.includes('CONNECTIONERROR') ||
    upper.includes('CONNECTION_ERROR') ||
    upper.includes('TIMEOUT') ||
    upper.includes('OVERTIME') ||
    upper.includes('NETWORKISSUE')
  ) {
    return 'Unable to connect to Zoom. Check your internet connection and try again.';
  }
  if (
    upper.includes('TOKENWRONG') ||
    upper.includes('TOKEN_WRONG') ||
    upper.includes('KEYORSECRET') ||
    upper.includes('UNAUTHENTICATION')
  ) {
    return 'Zoom authorization failed for this session. Please try again.';
  }
  if (upper.includes('CLIENTINCOMPATIBLE') || upper.includes('INCOMPATIBLE')) {
    return 'This app version is incompatible with Zoom. Please update the app.';
  }
  if (upper.includes('NOPERMISSION') || upper.includes('NO_PERMISSION')) {
    return 'Permission is required to join or start this meeting.';
  }
  if (upper.includes('INVALID_PARAMETER') || upper.includes('INVALID_ARGUMENTS')) {
    return 'Some meeting details are invalid. Please refresh the classroom and try again.';
  }
  if (upper.includes('SERVICE_BUSY') || upper.includes('TOO_FREQUENT')) {
    return 'Zoom is busy right now. Wait a moment and try again.';
  }
  if (upper.includes('UNINITIALIZE')) {
    return 'Zoom could not initialize properly. Please try again.';
  }
  if (upper.includes('LOCKED')) {
    return 'This meeting is currently locked by the host.';
  }

  return `Couldn't join the meeting (${code}). Please try again.`;
}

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
    const results = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.CAMERA,
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ]);
    const camDenied = results[PermissionsAndroid.PERMISSIONS.CAMERA] !== PermissionsAndroid.RESULTS.GRANTED;
    const micDenied =
      results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] !== PermissionsAndroid.RESULTS.GRANTED;
    if (camDenied || micDenied) {
      const deniedParts = [micDenied ? 'microphone' : null, camDenied ? 'camera' : null].filter(Boolean);
      toast.info(
        `Denied ${deniedParts.join(' and ')} access. You can still watch and listen, or enable permissions in Android Settings.`,
      );
    }
  } catch {
    // Not fatal: join without them.
  }
}

/**
 * Zoom Meeting SDK for React Native: the class's meeting or webinar in Zoom's native meeting
 * screen, inside our app (never the Zoom app). The SDK is authorised with the join signature the
 * API signed with the class's own Zoom account, so classes on different accounts work.
 * The instructor who starts the class gets a ZAK and starts it as host; everyone else joins
 * with customerKey = their user id (attendance webhooks).
 *
 * Capture blocking: Zoom's meeting screen is its own Android activity, so FLAG_SECURE is set on
 * every activity by plugins/with-live-classes.js (CLAUDE.md rule 4). The RN watermark under it
 * can't be seen either, so modules/live-watermark draws it natively on top (rule 3).
 */
export function NativeZoomSession(props: Props) {
  const preflightError = useMemo(() => {
    const compat = checkZoomCompatibility();
    if (!compat.supported) {
      return compat.message ?? 'Zoom is not supported on this device.';
    }
    return validateZoomJoinParams(props.join);
  }, [props.join]);

  const onErrorRef = useRef(props.onError);
  onErrorRef.current = props.onError;

  useEffect(() => {
    if (preflightError) {
      onErrorRef.current(preflightError);
    }
  }, [preflightError]);

  const config = useMemo(
    () => ({ jwtToken: props.join.signature, domain: 'zoom.us', enableLog: false }),
    [props.join.signature],
  );

  // Never mount ZoomSDKProvider when compatibility or parameter validation fails.
  if (preflightError) return null;

  return (
    <ZoomSDKProvider config={config}>
      <Session {...props} />
    </ZoomSDKProvider>
  );
}

function Session({ join, watermark, onJoined, onWaitingForHost, onLeft, onError }: Props) {
  const zoom = useZoom();

  // On before Zoom's screen opens, off when the session goes away.
  const { displayName, userRef, sessionRef } = watermark;
  useEffect(() => {
    showLiveWatermark({ displayName, userRef, sessionRef });
    return () => hideLiveWatermark();
  }, [displayName, userRef, sessionRef]);

  const mountedRef = useRef(true);
  const authDoneRef = useRef(false);
  const enteredRef = useRef(false);
  const connectedRef = useRef(false);
  const settledErrorRef = useRef(false);
  const authTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onJoined, onWaitingForHost, onLeft, onError });
  handlers.current = { onJoined, onWaitingForHost, onLeft, onError };

  const clearTimers = useCallback(() => {
    if (authTimerRef.current) {
      clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }
    if (connectTimerRef.current) {
      clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
  }, []);

  const failOnce = useCallback(
    (rawReason: string) => {
      if (!mountedRef.current || settledErrorRef.current) return;
      settledErrorRef.current = true;
      clearTimers();
      hideLiveWatermark();
      handlers.current.onError(formatZoomError(rawReason));
    },
    [clearTimers],
  );

  const enter = useCallback(async () => {
    if (!mountedRef.current || enteredRef.current || settledErrorRef.current) return;
    enteredRef.current = true;
    if (authTimerRef.current) {
      clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }

    const common = {
      userName: join.userName.trim(),
      meetingNumber: join.meetingNumber.replace(/[\s-]/g, ''),
      customerKey: join.customerKey,
      noInvite: true,
      noRecord: true,
      noDrivingMode: true,
      noMeetingEndMessage: true,
      // No Zoom-side registration: learners registered in the LMS.
      noWebinarRegisterDialog: true,
    };

    await askForCameraAndMicrophone(join);
    if (!mountedRef.current || settledErrorRef.current) return;

    try {
      const result = join.zak
        ? await zoom.startMeeting({ ...common, zoomAccessToken: join.zak })
        : await zoom.joinMeeting({ ...common, password: join.password });
      if (!MEET_OK.has(result)) {
        failOnce(String(result));
      }
    } catch (error) {
      failOnce(error instanceof Error ? error.message : String(error));
    }
  }, [failOnce, join, zoom]);

  useZoomEvents({
    onAuthReturn: ({ error }) => {
      if (!mountedRef.current || settledErrorRef.current) return;
      authDoneRef.current = true;
      if (authTimerRef.current) {
        clearTimeout(authTimerRef.current);
        authTimerRef.current = null;
      }
      if (AUTH_OK.has(error)) {
        void enter();
      } else {
        failOnce(String(error));
      }
    },
    onMeetingStateChange: ({ state }) => {
      if (!mountedRef.current || settledErrorRef.current) return;
      if (IN_MEETING.has(state)) {
        connectedRef.current = true;
        clearTimers();
        handlers.current.onJoined();
      } else if (WAITING_FOR_HOST.has(state)) {
        if (connectTimerRef.current) {
          clearTimeout(connectTimerRef.current);
          connectTimerRef.current = null;
        }
        handlers.current.onWaitingForHost?.();
      } else if (FAILED_STATES.has(state) && !connectedRef.current) {
        // Wait briefly for onMeetingError to supply a more specific error code, otherwise fail cleanly.
        if (!connectTimerRef.current) {
          connectTimerRef.current = setTimeout(() => {
            failOnce('Meeting failed to connect.');
          }, 800);
        }
      } else if (connectedRef.current && GONE.has(state)) {
        connectedRef.current = false;
        clearTimers();
        hideLiveWatermark();
        handlers.current.onLeft();
      }
    },
    onMeetingError: ({ error, message }) => {
      if (!mountedRef.current || settledErrorRef.current) return;
      if (!MEET_OK.has(error)) {
        failOnce(message || String(error));
      }
    },
  });

  useEffect(() => {
    mountedRef.current = true;

    authTimerRef.current = setTimeout(() => {
      if (!mountedRef.current || authDoneRef.current || enteredRef.current || settledErrorRef.current) {
        return;
      }
      Promise.resolve(zoom.isInitialized())
        .then((ready) => {
          if (ready && mountedRef.current && !enteredRef.current && !settledErrorRef.current) {
            void enter();
          }
        })
        .catch(() => {
          // Handled by the overall connect timeout below.
        });
    }, AUTH_FALLBACK_MS);

    connectTimerRef.current = setTimeout(() => {
      if (!mountedRef.current || connectedRef.current || settledErrorRef.current) return;
      failOnce('ZOOM_ERROR_NETWORK_UNAVAILABLE');
    }, CONNECT_TIMEOUT_MS);

    // Leaving the screen leaves the meeting (the SDK is torn down with it).
    return () => {
      mountedRef.current = false;
      clearTimers();
      hideLiveWatermark();
      try {
        void Promise.resolve(zoom.cleanup()).catch(() => undefined);
      } catch {
        // Ignore native cleanup errors on unmount.
      }
    };
  }, [clearTimers, enter, failOnce, zoom]);

  return null;
}
