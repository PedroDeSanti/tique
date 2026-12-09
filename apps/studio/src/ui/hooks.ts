/**
 * The viewer's clocks and watchers: the live clock, the animation, the folder poll, the dev font
 * pack and the keyboard.
 *
 * @module
 */

import { useEffect, useState } from 'react';

import { fetchDevFontPack } from '@/lib/fontpack';
import { folderSignature } from '@/lib/folder';
import { animationFps } from '@/lib/layers';
import { openFolder } from '@/lib/open';
import { shownStyle, type Zoom } from '@/lib/viewer-store';

import { openDropped } from './open-files';
import { viewer, useViewer } from './viewer';

/** The zoom of each digit key. */
const ZOOMS = { '1': 1, '2': 2, '3': 3 } as const satisfies Record<string, Zoom>;

/** How often a project folder is checked for changes. */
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

/** The shown style's animation rate, `undefined` when it has no Animation. */
export function useFps(): number | undefined {
  const face = useViewer((s) => s.loaded?.face);
  const aod = useViewer((s) => s.preview.aod);
  return face ? animationFps(shownStyle(face, { aod })) : undefined;
}

/** Advance the animation frame at the face's fps while playing. */
export function useAnimation(): void {
  const playing = useViewer((s) => s.preview.playing);
  const fps = useFps();
  useEffect(() => {
    if (!playing || fps === undefined) return undefined;
    const timer = setInterval(() => {
      const { preview, setPreview } = viewer.getState();
      setPreview({ frame: preview.frame + 1 });
    }, 1000 / fps);
    return () => clearInterval(timer);
  }, [playing, fps]);
}

/** Recompile the open project folder whenever a file in it changes. */
export function useFolderWatch(): void {
  const source = useViewer((s) => s.loaded?.source);
  const handle = source?.kind === 'project' ? source.handle : undefined;
  useEffect(() => {
    if (!handle) return undefined;
    let last: string | undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const now = await folderSignature(handle);
        if (last !== undefined && now !== last) await openFolder(viewer, handle);
        last = now;
      } catch (e) {
        viewer
          .getState()
          .fail([`watching ${handle.name}: ${e instanceof Error ? e.message : String(e)}`]);
      }
      if (!stopped) timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [handle]);
}

/** Load the dev server's font pack once, if it has one. */
export function useDevFontPack(): void {
  useEffect(() => {
    fetchDevFontPack().then(
      (pack) => {
        if (pack && !viewer.getState().fonts) viewer.getState().setFonts(pack, 'dev');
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
      else if (key === 'arrowright') s.step(1);
      else if (key === 'arrowleft') s.step(-1);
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
