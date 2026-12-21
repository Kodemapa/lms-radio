import { describe, expect, it } from 'vitest';
import { zoomFailure } from './zoom-failure';

describe('zoomFailure', () => {
  it('reads the LMS codes first', () => {
    expect(zoomFailure({ apiCode: 'ZOOM_MEETING_NOT_STARTED' })).toBe('not-started');
    expect(zoomFailure({ apiCode: 'ZOOM_MEETING_GONE' })).toBe('gone');
  });

  it('reads Meeting SDK codes', () => {
    expect(zoomFailure({ sdkCode: 3008, reason: 'whatever' })).toBe('not-started');
    expect(zoomFailure({ sdkCode: 3001 })).toBe('gone');
  });

  it('falls back to the SDK reason text', () => {
    expect(zoomFailure({ reason: 'Meeting has not started' })).toBe('not-started');
    expect(zoomFailure({ reason: 'The meeting number is not found' })).toBe('gone');
    expect(zoomFailure({ reason: 'Meeting number is not existed' })).toBe('gone');
    expect(zoomFailure({ reason: 'This meeting link has expired' })).toBe('gone');
  });

  it('leaves everything else alone', () => {
    expect(zoomFailure({ reason: 'Network error' })).toBe('other');
    expect(zoomFailure({ apiCode: 'CLASS_NOT_LIVE' })).toBe('other');
    expect(zoomFailure({})).toBe('other');
  });
});
