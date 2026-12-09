/**
 * The viewer's clocks and watchers: the live clock, the animation, the folder poll, the dev font
 * pack, the keyboard and drops.
 *
 * @module
 */

import { errorMessage, type StyleEntry } from '@fit3/format';
import { animationFrame } from '@fit3/render';
import { useEffect, useState } from 'react';

import { fetchDevFontPack } from '@/lib/fontpack';
import { folderSignature } from '@/lib/folder';
import { playingAnimations } from '@/lib/layers';
import { reloadFolder } from '@/lib/open';
import { shownStyle, type Zoom } from '@/lib/viewer-store';

import { openDropped } from './open-files';
import { stepFrames, viewer, useViewer } from './viewer';

const ZOOMS = { '1': 1, '2': 2, '3': 3 } as const satisfies Record<string, Zoom>;

const POLL_MS = 700;

/** The current time, ticking every second while `live`; a fixed instant otherwise. */
export function useNow(live: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return now;
}

/** The style on screen: the AOD when the preview asks for it, else style 0. */
export function useShownStyle(): StyleEntry | undefined {
  const face = useViewer((s) => s.loaded?.face);
  const aod = useViewer((s) => s.preview.aod);
  return face && shownStyle(face, { aod });
}

/** Play the shown style's animations from the frame clock, each by its own period. */
export function useAnimation(): void {
  const playing = useViewer((s) => s.preview.playing);
  const style = useShownStyle();
  useEffect(() => {
    const animations = playingAnimations(style);
    if (!playing || animations.length === 0) return undefined;
    const framesAt = (elapsedMs: number) => animations.map((w) => animationFrame(w, { elapsedMs }));
    const resumedFromMs = viewer.getState().preview.elapsedMs;
    let firstFrameAt: number | undefined;
    let frameRequest = 0;
    const advance = (now: number) => {
      firstFrameAt ??= now;
      const elapsedMs = resumedFromMs + now - firstFrameAt;
      const shownFrames = framesAt(viewer.getState().preview.elapsedMs);
      const changed = framesAt(elapsedMs).some((frame, i) => frame !== shownFrames[i]);
      if (changed) viewer.getState().setPreview({ elapsedMs });
      frameRequest = requestAnimationFrame(advance);
    };
    frameRequest = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frameRequest);
  }, [playing, style]);
}

/** Whether a folder error means the folder is gone for good: deleted, or its permission revoked. */
function isFolderGone(e: unknown): boolean {
  return e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'NotAllowedError');
}

/**
 * Recompile the open project folder whenever a file in it changes. A new open cancels the watch; a
 * folder that is gone stops it with one error.
 */
export function useFolderWatch(): void {
  const source = useViewer((s) => s.loaded?.source);
  const request = useViewer((s) => s.request);
  const handle = source?.kind === 'project' ? source.handle : undefined;
  useEffect(() => {
    if (!handle) return undefined;
    let lastSignature: string | undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const signature = await folderSignature(handle);
        const changed = lastSignature !== undefined && signature !== lastSignature;
        lastSignature = signature;
        if (changed && !cancelled) await reloadFolder(viewer, handle, request);
      } catch (e) {
        viewer.getState().fail(request, [`watching ${handle.name}: ${errorMessage(e)}`]);
        if (isFolderGone(e)) return;
      }
      if (!cancelled) timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [handle, request]);
}

/** Load the dev server's font pack once, if it has one. */
export function useDevFontPack(): void {
  useEffect(() => {
    fetchDevFontPack().then(
      (pack) => {
        if (pack && !viewer.getState().fonts) viewer.getState().setFonts({ pack, from: 'dev' });
      },
      () => undefined
    );
  }, []);
}

/** Space plays, arrows step, 1–3 zoom, A, M and G toggle the AOD, mask and grid. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, [role="slider"], [contenteditable="true"]')
      )
        return;
      const s = viewer.getState();
      const key = event.key.toLowerCase();
      if (key === ' ') s.setPreview({ playing: !s.preview.playing });
      else if (key === 'arrowright') stepFrames(1);
      else if (key === 'arrowleft') stepFrames(-1);
      else if (key === '1' || key === '2' || key === '3') s.setView({ zoom: ZOOMS[key] });
      else if (key === 'a') s.setPreview({ aod: !s.preview.aod });
      else if (key === 'm') s.setView({ mask: !s.view.mask });
      else if (key === 'g') s.setView({ grid: !s.view.grid });
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Open a folder or `.bin` dropped anywhere on the page; `true` while something is dragged over it. */
export function useDropOpen(): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const over = (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      if (event.dataTransfer) void openDropped(event.dataTransfer.items);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return dragging;
}
