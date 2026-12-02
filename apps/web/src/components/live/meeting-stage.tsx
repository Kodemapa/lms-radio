'use client';

import { type LiveJoin } from '@obgyn/types';
import { Mic, MicOff, Video, VideoOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { initials } from '@/lib/initials';
import { api } from '@/lib/instructor-api';
import { clock, loadZoomSdk, type ZoomEmbeddedClient } from '@/lib/live';

export interface MeetingHandle {
  /** Leave the meeting (this person only). */
  leave(): Promise<void>;
}

type StageEvent = 'joined' | 'left' | 'error';

/**
 * Zoom Meeting SDK, component view: the meeting renders inside our page (no Zoom app, no new
 * window). Joining is identified by `customerKey` (our user id), which Zoom echoes in the
 * participant webhooks used for attendance.
 */
export const ZoomStage = forwardRef<MeetingHandle, { join: Extract<LiveJoin, { mode: 'ZOOM' }>; onEvent: (event: StageEvent, detail?: string) => void }>(
  function ZoomStage({ join, onEvent }, ref) {
    const root = useRef<HTMLDivElement>(null);
    const client = useRef<ZoomEmbeddedClient | null>(null);
    const onEventRef = useRef(onEvent);
    onEventRef.current = onEvent;

    useImperativeHandle(ref, () => ({
      leave: async () => {
        await client.current?.leaveMeeting().catch(() => undefined);
      },
    }));

    useEffect(() => {
      let disposed = false;
      const element = root.current;
      if (!element) return;
      const onConnection = (payload: { state?: string; reason?: string }) => {
        if (payload.state === 'Closed') onEventRef.current('left');
        if (payload.state === 'Fail') onEventRef.current('error', payload.reason);
      };
      void (async () => {
        const sdk = await loadZoomSdk(join.sdkVersion);
        if (disposed) return;
        const zoom = sdk.createClient();
        client.current = zoom;
        const rect = element.getBoundingClientRect();
        await zoom.init({
          zoomAppRoot: element,
          language: 'en-US',
          patchJsMedia: true,
          leaveOnPageUnload: true,
          customize: {
            video: {
              isResizable: true,
              viewSizes: { default: { width: Math.max(320, Math.floor(rect.width)), height: Math.max(240, Math.floor(rect.height) - 56) } },
            },
          },
        });
        zoom.on('connection-change', onConnection);
        await zoom.join({
          signature: join.signature,
          sdkKey: join.sdkKey,
          meetingNumber: join.meetingNumber,
          password: join.password,
          userName: join.userName,
          userEmail: join.userEmail,
          zak: join.zak ?? '',
          customerKey: join.customerKey,
        });
        if (!disposed) onEventRef.current('joined');
      })().catch((error: unknown) => {
        if (!disposed) onEventRef.current('error', (error as { reason?: string; message?: string })?.reason ?? (error as Error)?.message);
      });

      // Keep the video filling the panel when the window or layout changes.
      const observer = new ResizeObserver(([entry]) => {
        if (!entry || !client.current?.updateVideoOptions) return;
        const { width, height } = entry.contentRect;
        try {
          client.current.updateVideoOptions({ viewSizes: { default: { width: Math.max(320, Math.floor(width)), height: Math.max(240, Math.floor(height) - 56) } } });
        } catch {
          // older SDKs: keep the first size
        }
      });
      observer.observe(element);

      return () => {
        disposed = true;
        observer.disconnect();
        const zoom = client.current;
        client.current = null;
        zoom?.off('connection-change', onConnection);
        void zoom?.leaveMeeting().catch(() => undefined);
        try {
          window.ZoomMtgEmbedded?.destroyClient?.();
        } catch {
          // already gone
        }
      };
    }, [join]);

    return <div ref={root} className="zoom-root size-full overflow-hidden" />;
  },
);

/**
 * Development stand-in for a Zoom meeting (no credentials configured). It looks and behaves
 * like a joined meeting and reports join / leave the way Zoom's webhooks would, so
 * attendance, Q&A and the quiz tab flow can be tested end to end.
 */
export const MockStage = forwardRef<
  MeetingHandle,
  { liveClassId: string; join: Extract<LiveJoin, { mode: 'MOCK' }>; hostName: string | null; startedAt: string | null; now: number; onEvent: (event: StageEvent) => void }
>(function MockStage({ liveClassId, join, hostName, startedAt, now, onEvent }, ref) {
  const t = useTranslations('Live.mock');
  const [mic, setMic] = useState(false);
  const [cam, setCam] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useImperativeHandle(ref, () => ({
    leave: async () => {
      await api('POST', `learn/live-classes/${liveClassId}/mock-event`, { event: 'left' }).catch(() => undefined);
      onEventRef.current('left');
    },
  }));

  useEffect(() => {
    let active = true;
    void api('POST', `learn/live-classes/${liveClassId}/mock-event`, { event: 'joined' })
      .catch(() => undefined)
      .then(() => active && onEventRef.current('joined'));
    return () => {
      active = false;
    };
  }, [liveClassId]);

  const elapsed = startedAt ? (now - new Date(startedAt).getTime()) / 1000 : 0;
  const tiles = [
    { name: hostName ?? t('instructor'), label: t('instructor'), speaking: true },
    { name: join.userName, label: join.host ? t('youHost') : t('you'), speaking: false },
  ];

  return (
    <div className="flex size-full flex-col bg-[#1d1726] text-white">
      <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
        <span className="rounded-full bg-amber-400/90 px-2 py-0.5 font-semibold text-[#2f2340]">{t('badge')}</span>
        <span className="tabular-nums text-white/80" aria-label={t('elapsed')}>{clock(elapsed)}</span>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-3 p-3 sm:grid-cols-2">
        {tiles.map((tile) => (
          <div key={tile.label} className={`relative flex min-h-40 items-center justify-center rounded-2xl bg-white/5 ${tile.speaking ? 'ring-2 ring-accent' : ''}`}>
            <span className="flex size-20 items-center justify-center rounded-full bg-gradient-to-br from-[#c9b5ef] to-[#fbc9a1] text-2xl font-semibold text-[#2f2340]">
              {initials(tile.name)}
            </span>
            <span className="absolute bottom-2 start-2 rounded-md bg-black/50 px-2 py-0.5 text-xs">
              {tile.name} · {tile.label}
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-3 border-t border-white/10 p-3">
        <button
          type="button"
          aria-pressed={mic}
          onClick={() => setMic((v) => !v)}
          className="flex size-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
          aria-label={mic ? t('muteMic') : t('unmuteMic')}
        >
          {mic ? <Mic aria-hidden className="size-5" /> : <MicOff aria-hidden className="size-5" />}
        </button>
        <button
          type="button"
          aria-pressed={cam}
          onClick={() => setCam((v) => !v)}
          className="flex size-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
          aria-label={cam ? t('stopVideo') : t('startVideo')}
        >
          {cam ? <Video aria-hidden className="size-5" /> : <VideoOff aria-hidden className="size-5" />}
        </button>
      </div>
    </div>
  );
});
