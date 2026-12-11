/**
 * The viewer's clocks and watchers: the live clock, the animation, the folder poll, the last face,
 * the dev font pack, the keyboard and drops.
 *
 * @module
 */

import { errorMessage, type StyleEntry } from '@fit3/format';
import { animationFrame } from '@fit3/render';
import { useEffect, useState } from 'react';

import type { Offset } from '@/lib/edit';
import { fetchFontPack } from '@/lib/fontpack';
import { folderSignature, writeProject } from '@/lib/folder';
import { rememberFace, restoreLastFace } from '@/lib/last-face';
import { playingAnimations } from '@/lib/layers';
import { reloadFolder } from '@/lib/open';
import { shownStyle } from '@/lib/viewer-store';

import type { LayerMove } from '@/lib/order';

import {
  canMove,
  groupSelected,
  moveSelected,
  moveSelectedLayers,
  removeSelected,
  ungroupSelected,
} from './editing';
import { openDropped } from './open-files';
import { cancelTransform, canResizeIn, commitTransform } from './resizing';
import type { ViewportControls } from './use-viewport';
import { stepFrames, viewer, useViewer } from './viewer';
import { zoomCommandFor } from './zoom-commands';

const POLL_MS = 700;

/** Keeping the last face is a convenience: without it, as in some private windows, the viewer starts empty. */
const reportStorageFailure = (error: unknown) =>
  console.warn('The last face could not be kept or reopened.', error);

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

/** Writes each edit of a project folder back to its `face.json`; the folder watch then recompiles. */
export function useWriteBack(): void {
  const unsaved = useViewer((s) => s.unsaved);
  const loaded = useViewer((s) => s.loaded);
  const request = useViewer((s) => s.request);
  useEffect(() => {
    const { source, project } = loaded ?? {};
    if (!unsaved || source?.kind !== 'project' || !project) return;
    writeProject(source.handle, project).then(
      () => viewer.getState().saved(project),
      (e: unknown) =>
        viewer.getState().saveFailed(request, [`saving ${source.name}: ${errorMessage(e)}`])
    );
  }, [unsaved, loaded, request]);
}

/** Opens the face last on screen when the page loads, and keeps each new face for next time. */
export function useLastFace(): void {
  const loaded = useViewer((s) => s.loaded);
  useEffect(() => {
    void restoreLastFace(viewer).catch(reportStorageFailure);
  }, []);
  useEffect(() => {
    if (loaded) void rememberFace(loaded).catch(reportStorageFailure);
  }, [loaded]);
}

/** Load the archived or the dev server's font pack once, unless the user picked one first. */
export function useFontPack(): void {
  useEffect(() => {
    fetchFontPack().then(
      (pack) => {
        if (!viewer.getState().fonts) viewer.getState().setFonts(pack);
      },
      () => undefined
    );
  }, []);
}

/** Whether `event` is typed into a field or a control that takes keys of its own. */
export const isTyping = (event: KeyboardEvent) =>
  event.target instanceof Element &&
  event.target.closest(
    'input, textarea, [role="slider"], [role="listbox"], [contenteditable]:not([contenteditable="false"])'
  ) !== null;

/** How far Shift with an arrow moves an element, in panel pixels. */
const BIG_NUDGE = 10;

const ARROW_OFFSETS: Readonly<Record<string, Offset>> = {
  arrowleft: { dx: -1, dy: 0 },
  arrowright: { dx: 1, dy: 0 },
  arrowup: { dx: 0, dy: -1 },
  arrowdown: { dx: 0, dy: 1 },
};

function nudgeFor(key: string, shift: boolean): Offset | undefined {
  const { selected } = viewer.getState().view;
  const offset = ARROW_OFFSETS[key];
  if (!offset || !selected.some(canMove)) return undefined;
  const step = shift ? BIG_NUDGE : 1;
  return { dx: offset.dx * step, dy: offset.dy * step };
}

const toggleSize = () => {
  const { view, setView } = viewer.getState();
  setView({ sizeShown: !view.sizeShown });
};

/** The layer move of a bracket key: a step up or down, or with Shift all the way (`}` and `{` on most layouts). */
function layerMoveFor(key: string, shift: boolean): LayerMove | undefined {
  if (key === ']' || key === '}') return shift ? 'front' : 'forward';
  if (key === '[' || key === '{') return shift ? 'back' : 'backward';
  return undefined;
}

function commandAction(event: KeyboardEvent): (() => void) | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event)) return undefined;
  const key = event.key.toLowerCase();
  const s = viewer.getState();
  const layerMove = layerMoveFor(key, event.shiftKey);
  if (layerMove) return () => moveSelectedLayers(layerMove);
  if (key === 'z') return event.shiftKey ? s.redo : s.undo;
  if (key === 'g') return event.shiftKey ? ungroupSelected : groupSelected;
  if (key === 't') return canResizeIn(s) ? toggleSize : undefined;
  return key === 'y' ? s.redo : undefined;
}

/** What Enter or Esc does to a resize being dragged: commit it at once, or cancel it. */
function transformAction(key: string): (() => void) | undefined {
  const { transform } = viewer.getState().view;
  if (!transform || transform.committing) return undefined;
  if (key === 'enter') return () => void commitTransform();
  return key === 'escape' ? cancelTransform : undefined;
}

/** What a key does to the viewer, or `false` when it does nothing; Space plays on its release. */
function keyAction(key: string, shift: boolean, viewport: ViewportControls): (() => void) | false {
  const s = viewer.getState();
  const nudge = nudgeFor(key, shift);
  if (nudge) return () => moveSelected(nudge);
  const actions: Record<string, () => void> = {
    ' ': () => undefined,
    arrowright: () => stepFrames(1),
    arrowleft: () => stepFrames(-1),
    escape: () => s.select([]),
    delete: removeSelected,
    backspace: removeSelected,
    a: () => s.setPreview({ aod: !s.preview.aod }),
    m: () => s.setView({ mask: !s.view.mask }),
    g: () => s.setView({ grid: !s.view.grid }),
    o: () => s.setView({ activeArea: !s.view.activeArea }),
  };
  const zoom = zoomCommandFor(key);
  return actions[key] ?? (zoom ? () => zoom.run(viewport) : false);
}

const togglePlaying = () => {
  const s = viewer.getState();
  s.setPreview({ playing: !s.preview.playing });
};

const zoomsThePage = (event: WheelEvent) => event.ctrlKey || event.metaKey;

function keepPageScale(event: Event) {
  event.preventDefault();
}

/**
 * Keeps the browser from zooming the page, as canvas editors such as Excalidraw and draw.io do: a
 * trackpad pinch arrives as a wheel with Ctrl, and Safari pinches as gestures, over the panels as
 * well as the stage, which zooms the watch on its own.
 */
export function useNoPageZoom(): void {
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (zoomsThePage(event)) keepPageScale(event);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('gesturestart', keepPageScale);
    document.addEventListener('gesturechange', keepPageScale);
    return () => {
      window.removeEventListener('wheel', onWheel);
      document.removeEventListener('gesturestart', keepPageScale);
      document.removeEventListener('gesturechange', keepPageScale);
    };
  }, []);
}

/**
 * Space plays (unless it was held to drag the view), arrows move the selected elements (ten pixels
 * with Shift) or else step the animation, Esc drops the selection and Delete or Backspace removes
 * the selected elements, Ctrl or Cmd with Z undoes, with Shift-Z or Y redoes, with G groups the
 * selection and with Shift-G ungroups it, with ] and [ brings it forward and sends it backward (to
 * the front and the back with Shift), with T shows the selection's size or hides it, the zoom
 * menu's keys zoom, and A, M, G and O toggle the AOD, mask, grid and active area. While a handle
 * is dragged, Enter commits the resize at once and Esc cancels it.
 */
export function useShortcuts(viewport: ViewportControls): void {
  useEffect(() => {
    const ignored = (event: KeyboardEvent) =>
      event.metaKey || event.ctrlKey || event.altKey || isTyping(event);
    const onKeyDown = (event: KeyboardEvent) => {
      const command = commandAction(event);
      if (command) {
        event.preventDefault();
        command();
        return;
      }
      if (ignored(event)) return;
      const key = event.key.toLowerCase();
      const action = transformAction(key) ?? keyAction(key, event.shiftKey, viewport);
      if (!action) return;
      event.preventDefault();
      action();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== ' ' || ignored(event) || viewport.spaceDragged()) return;
      event.preventDefault();
      togglePlaying();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [viewport]);
}

/** Whether a drag carries files or folders from outside the page, not a layer row dragged in it. */
const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;

/** Open a folder or `.bin` dropped anywhere on the page; `true` while something is dragged over it. */
export function useDropOpen(): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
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
