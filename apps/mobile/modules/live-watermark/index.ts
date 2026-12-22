import { type WatermarkPayload } from '@obgyn/types';
import { requireOptionalNativeModule } from 'expo';

export interface ZoomNativeSupport {
  supported: boolean;
  reason?: 'MISSING_NATIVE_LIBRARY' | 'UNSUPPORTED_ARCH' | 'SDK_LOAD_FAILED';
  processAbi: string;
  deviceAbis: string[];
  packagedAbis: string[];
  message?: string;
}

interface LiveWatermarkNative {
  show(name: string, detail: string): void;
  hide(): void;
  showQuizPrompt(launchId: string, title: string, body: string): void;
  hideQuizPrompt(): void;
  returnToMeeting(): boolean;
  getZoomNativeSupport?: () => ZoomNativeSupport;
  addListener(event: 'onQuizStart', listener: (event: { launchId: string }) => void): { remove(): void };
}

// Optional: a dev build made before this module existed simply has no overlay.
const native = requireOptionalNativeModule<LiveWatermarkNative>('LiveWatermark');
/** Builds made before the quiz prompt was added have show/hide only. */
const hasQuiz = typeof native?.showQuizPrompt === 'function';
const hasZoomSupportCheck = typeof native?.getZoomNativeSupport === 'function';

/**
 * Checks whether the Zoom Meeting SDK native libraries match the running app process ABI
 * before initializing ZoomSDK. Returns `null` on older native builds that do not yet
 * include this preflight check.
 */
export function getZoomNativeSupport(): ZoomNativeSupport | null {
  if (!hasZoomSupportCheck) return null;
  try {
    return native!.getZoomNativeSupport!();
  } catch {
    return null;
  }
}

/**
 * Shows the sliding user watermark over Zoom's native meeting screens (CLAUDE.md rule 3).
 * Same text as components/WatermarkOverlay.
 */
export function showLiveWatermark(watermark: WatermarkPayload): void {
  native?.show(watermark.displayName, `u:${watermark.userRef} · s:${watermark.sessionRef}`);
}

export function hideLiveWatermark(): void {
  native?.hide();
}

/** "Quiz started" card over Zoom's meeting screen (Android). */
export function showMeetingQuizPrompt(launchId: string, title: string, body: string): void {
  if (hasQuiz) native!.showQuizPrompt(launchId, title, body);
}

export function hideMeetingQuizPrompt(): void {
  if (hasQuiz) native!.hideQuizPrompt();
}

/** Brings Zoom's meeting screen back after the quiz. False when there is none to return to. */
export function returnToMeeting(): boolean {
  return hasQuiz ? native!.returnToMeeting() : false;
}

/** The learner tapped Start Quiz over the meeting: the meeting is minimised, open the quiz. */
export function onMeetingQuizStart(listener: (launchId: string) => void): () => void {
  if (!hasQuiz) return () => undefined;
  const sub = native!.addListener('onQuizStart', (event) => listener(event.launchId));
  return () => sub.remove();
}

export const liveWatermarkAvailable = native !== null;
