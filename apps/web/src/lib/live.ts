'use client';

import { LiveClassroomStateSchema, type LiveClassroomState, LIVE_POLL_WAIT_MS } from '@obgyn/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { bffFetch } from './client-fetch';

// ---- Zoom Meeting SDK (component view), loaded from Zoom's CDN -------------------------
//
// The npm package pins React 18.3.1 exactly and this app runs React 19, so the SDK is loaded
// as Zoom's own UMD build: its React 18 lives on `window` and never meets ours. Only the
// version comes from the API (ZOOM_SDK_VERSION); the host is fixed.

export interface ZoomEmbeddedClient {
  init(options: Record<string, unknown>): Promise<unknown>;
  join(options: Record<string, unknown>): Promise<unknown>;
  leaveMeeting(): Promise<unknown>;
  on(event: string, listener: (payload: { state?: string; reason?: string; errorCode?: number }) => void): void;
  off(event: string, listener: (payload: { state?: string; reason?: string; errorCode?: number }) => void): void;
  updateVideoOptions?(options: Record<string, unknown>): unknown;
}
interface ZoomEmbeddedGlobal {
  createClient(): ZoomEmbeddedClient;
  destroyClient?(): void;
}

declare global {
  interface Window {
    ZoomMtgEmbedded?: ZoomEmbeddedGlobal;
  }
}

const ZOOM_CDN = 'https://source.zoom.us';
let sdkLoading: Promise<ZoomEmbeddedGlobal> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-zoom-sdk="${src}"]`)) return resolve();
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.dataset.zoomSdk = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(script);
  });
}

/**
 * Messages of the Zoom SDK's own usage tracking and log upload (SDK 6.10.5): Snowplow
 * ("Snowplow: Status 0, will not retry.") and Laplace ("[Laplace] Tracker report failure
 * (status 0)", and its log cleanup "[AutoCleanLogPlugin]"). They are logged as errors when those
 * requests are blocked (private windows, tracking protection, ad blockers). The meeting is
 * unaffected. Real meeting messages (e.g. "[useRenderVideo]", "[JBH]") are kept.
 */
const ZOOM_ANALYTICS_PREFIXES = ['Snowplow:', '[Laplace]', '[AutoCleanLogPlugin]'];

export function isZoomAnalyticsNoise(args: unknown[]): boolean {
  const first = args[0];
  return typeof first === 'string' && ZOOM_ANALYTICS_PREFIXES.some((prefix) => first.startsWith(prefix));
}

let consoleFiltered = false;
/** Drop only that message, so the console (and Next's error overlay in development) stays meaningful. */
function filterZoomAnalyticsNoise(): void {
  if (consoleFiltered || typeof console === 'undefined') return;
  consoleFiltered = true;
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      if (!isZoomAnalyticsNoise(args)) original(...args);
    };
  }
}

/**
 * Scale that makes content of `content` size fit inside `box` (aspect kept), and the offsets
 * that centre it. Zoom draws a received screen share at its own fixed size, ignoring the size
 * we ask for, so the classroom scales the whole Zoom view to the panel or the full screen.
 */
export function fitInside(content: { width: number; height: number }, box: { width: number; height: number }): { scale: number; x: number; y: number } {
  if (content.width <= 0 || content.height <= 0 || box.width <= 0 || box.height <= 0) return { scale: 1, x: 0, y: 0 };
  const scale = Math.min(box.width / content.width, box.height / content.height, 4);
  return { scale, x: Math.max(0, (box.width - content.width * scale) / 2), y: Math.max(0, (box.height - content.height * scale) / 2) };
}

export function loadZoomSdk(version: string): Promise<ZoomEmbeddedGlobal> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return Promise.reject(new Error('Bad Zoom SDK version'));
  filterZoomAnalyticsNoise();
  sdkLoading ??= (async () => {
    const base = `${ZOOM_CDN}/${version}`;
    // Vendor libraries first, in order (the SDK expects them as globals).
    for (const lib of ['react', 'react-dom', 'redux', 'redux-thunk', 'lodash']) await loadScript(`${base}/lib/vendor/${lib}.min.js`);
    await loadScript(`${base}/zoom-meeting-embedded-${version}.min.js`);
    if (!window.ZoomMtgEmbedded) throw new Error('Zoom SDK did not load');
    return window.ZoomMtgEmbedded;
  })().catch((error: unknown) => {
    sdkLoading = null;
    throw error;
  });
  return sdkLoading;
}

// ---- Classroom state (long poll) ------------------------------------------------------------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Keeps the classroom state current. Each request waits on the server until something
 * changes (or 25 s pass), so questions, answers and quiz launches arrive within a moment.
 * Keeps polling while the tab is hidden: a learner answering a quiz in another tab still
 * gets the next prompt. `refresh()` fetches at once (after one of our own writes).
 */
export function useLiveState(liveClassId: string) {
  const [state, setState] = useState<LiveClassroomState | null>(null);
  const [connected, setConnected] = useState(true);
  const [fatal, setFatal] = useState<number | null>(null);
  const kick = useRef<AbortController | null>(null);
  const versionRef = useRef<number | null>(null);

  useEffect(() => {
    let stopped = false;
    void (async () => {
      while (!stopped) {
        const controller = new AbortController();
        kick.current = controller;
        const since = versionRef.current;
        const query = since === null ? '' : `?since=${since}&wait=${LIVE_POLL_WAIT_MS}`;
        try {
          const res = await bffFetch(`/api/proxy/learn/live-classes/${liveClassId}/state${query}`, { signal: controller.signal });
          if (res.status === 403 || res.status === 404) {
            setFatal(res.status);
            return;
          }
          if (!res.ok) throw new Error(String(res.status));
          const next = LiveClassroomStateSchema.parse(await res.json());
          versionRef.current = next.version;
          setState(next);
          setConnected(true);
        } catch (error) {
          if (stopped) return;
          if ((error as Error).name === 'AbortError') {
            // refresh(): ask again now, without waiting.
            versionRef.current = null;
            continue;
          }
          setConnected(false);
          await sleep(3000);
        }
      }
    })();
    return () => {
      stopped = true;
      kick.current?.abort();
    };
  }, [liveClassId]);

  const refresh = useCallback(() => kick.current?.abort(), []);
  return { state, connected, fatal, refresh };
}

// ---- Server clock ---------------------------------------------------------------------------

/**
 * The server's time, ticking every second (corrected for this device's clock). Until the
 * page has mounted it returns `serverNow` itself, so the server render and hydration show
 * the same countdown (no hydration mismatch).
 */
export function useServerClock(serverNow: string | undefined) {
  const offset = useRef(0);
  useEffect(() => {
    if (serverNow) offset.current = new Date(serverNow).getTime() - Date.now();
  }, [serverNow]);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (now === null) return serverNow ? new Date(serverNow).getTime() : 0;
  return now + offset.current;
}

/** "05:07" or "1:02:03". */
export function clock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`;
}

/** <input type="datetime-local"> value ↔ ISO with this browser's offset. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
