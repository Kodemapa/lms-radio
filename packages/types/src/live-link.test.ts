import { describe, expect, it } from 'vitest';
import { parseZoomLink } from './live';

describe('parseZoomLink', () => {
  it.each([
    ['https://us06web.zoom.us/j/81234567890?pwd=abc.1', '81234567890', false],
    ['https://zoom.us/j/81234567890', '81234567890', false],
    ['us02web.zoom.us/w/91234567890?tk=x', '91234567890', true],
    ['https://example.zoom.us/wc/join/81234567890', '81234567890', false],
    ['https://zoomgov.com/j/1612345678', '1612345678', false],
    ['812 3456 7890', '81234567890', false],
  ])('reads %s', (link, number, webinar) => {
    expect(parseZoomLink(link)).toEqual({ meetingNumber: number, webinarHint: webinar });
  });

  it.each([
    'https://evil.example/j/81234567890',
    'https://zoom.us.evil.example/j/81234567890',
    'https://zoom.us/my/someone',
    'https://zoom.us/j/12',
    'javascript:alert(1)',
    'not a link',
  ])('refuses %s', (link) => {
    expect(parseZoomLink(link)).toBeNull();
  });
});
