import { describe, expect, it } from 'vitest';
import { fitInside, isZoomAnalyticsNoise } from './live';

describe('fitInside (Zoom view scaled to the panel / full screen)', () => {
  it('scales Zoom\'s fixed-size screen-share view up to fill a full HD screen, centred', () => {
    // What Zoom draws while showing a screen share (height fixed at 615 by the SDK).
    const fit = fitInside({ width: 1093, height: 671 }, { width: 1920, height: 1080 });
    expect(fit.scale).toBeCloseTo(1080 / 671, 3);
    expect(fit.y).toBe(0);
    expect(fit.x).toBeCloseTo((1920 - 1093 * fit.scale) / 2, 3);
  });

  it('shrinks content larger than the panel', () => {
    const fit = fitInside({ width: 1600, height: 900 }, { width: 800, height: 600 });
    expect(fit.scale).toBe(0.5);
    expect(fit.x).toBe(0);
    expect(fit.y).toBe(75);
  });

  it('leaves the view alone before Zoom has drawn anything', () => {
    expect(fitInside({ width: 0, height: 0 }, { width: 800, height: 600 })).toEqual({ scale: 1, x: 0, y: 0 });
  });
});

describe('isZoomAnalyticsNoise', () => {
  it('matches only the SDK\'s tracking messages (Snowplow, Laplace)', () => {
    expect(isZoomAnalyticsNoise(['Snowplow: Status 0, will not retry.'])).toBe(true);
    expect(isZoomAnalyticsNoise(['Snowplow: ', 'Status 0'])).toBe(true);
    expect(isZoomAnalyticsNoise(['[Laplace] Tracker report failure (status 0)'])).toBe(true);
    expect(isZoomAnalyticsNoise(['[Laplace] Failed to report logs'])).toBe(true);
    expect(isZoomAnalyticsNoise(['[AutoCleanLogPlugin] cleanup failed'])).toBe(true);
    expect(isZoomAnalyticsNoise(['[useRenderVideo] render failed'])).toBe(false);
    expect(isZoomAnalyticsNoise(['[JBH] waiting for host'])).toBe(false);
    expect(isZoomAnalyticsNoise(['Zoom join failed', 3008])).toBe(false);
    expect(isZoomAnalyticsNoise([new Error('Snowplow: x')])).toBe(false);
  });
});
