/**
 * What a failed join means for the person waiting in the classroom, from the LMS's own error
 * code (the API checks Zoom before handing out a join) or the Meeting SDK's error. Raw Zoom
 * errors are never shown; the classroom waits and retries, or explains what to do.
 *  - not-started: the instructor hasn't started the meeting in Zoom yet (or has ended it);
 *  - gone: the meeting behind the link no longer exists (deleted, or an instant meeting that
 *    ended), so the instructor has to paste a new link;
 *  - other: anything else (network, the SDK, ...).
 */
export type ZoomFailure = 'not-started' | 'gone' | 'other';

/** How often the classroom tries again while it waits for the meeting to start. */
export const WAIT_RETRY_MS = 15_000;
/** How often the instructor's "start it in Zoom" guide asks whether it has started. */
export const HOST_RECHECK_MS = 10_000;

// Meeting SDK (web) error codes: 3008 "Meeting has not started"; 3000/3001/3002 the meeting
// number doesn't exist, was not found or has expired.
const NOT_STARTED_CODES = new Set([3008]);
const GONE_CODES = new Set([3000, 3001, 3002]);

export function zoomFailure(input: { apiCode?: string | null; sdkCode?: number | null; reason?: string | null }): ZoomFailure {
  if (input.apiCode === 'ZOOM_MEETING_NOT_STARTED') return 'not-started';
  if (input.apiCode === 'ZOOM_MEETING_GONE') return 'gone';
  if (input.sdkCode != null && NOT_STARTED_CODES.has(input.sdkCode)) return 'not-started';
  if (input.sdkCode != null && GONE_CODES.has(input.sdkCode)) return 'gone';
  const reason = input.reason ?? '';
  if (/not\s+(?:yet\s+)?(?:been\s+)?started|hasn't started|has not started/i.test(reason)) return 'not-started';
  if (/not\s+(?:be\s+)?found|does\s+not\s+exist|not\s+exist(?:ed)?|expired/i.test(reason)) return 'gone';
  return 'other';
}
