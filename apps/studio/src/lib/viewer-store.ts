/**
 * The viewer's state: the face on screen and where it came from, the preview inputs (time, values,
 * animation frame, AOD), the canvas view, and the font pack. Framework free (`zustand/vanilla`);
 * the UI reads it with `useStore`.
 *
 * @module
 */

import { aod, styles, type Face, type Issue, type StyleEntry } from '@fit3/format';
import type { Project } from '@fit3/project';
import type { FontPack, RenderOptions } from '@fit3/render';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { BODY } from './device';

export type FaceSource =
  | { readonly kind: 'project'; readonly name: string; readonly handle: FileSystemDirectoryHandle }
  | { readonly kind: 'bin'; readonly name: string }
  | { readonly kind: 'stock'; readonly id: number; readonly name: string };

export interface Loaded {
  readonly source: FaceSource;
  readonly face: Face;
  readonly bytes: Uint8Array;
  readonly project: Project | undefined;
  readonly issues: readonly Issue[];
  /** The compiler's warnings (projects only). */
  readonly warnings: readonly string[];
}

export interface PreviewValues {
  readonly hr: number;
  readonly steps: number;
  readonly battery: number;
  readonly kcal: number;
  readonly stepsGoal: number;
}

export interface Preview {
  readonly aod: boolean;
  /** Follow the clock instead of {@link Preview.seconds} and {@link Preview.date}. */
  readonly live: boolean;
  /** Seconds since midnight, 0–86399. */
  readonly seconds: number;
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly values: PreviewValues;
  /** How far the animations have played. */
  readonly elapsedMs: number;
  readonly playing: boolean;
}

export type Zoom = 1 | 2 | 3;

export interface View {
  readonly zoom: Zoom;
  /** Black out the panel's rounded corners. */
  readonly mask: boolean;
  /** Draw the pixel grid (at 3×). */
  readonly grid: boolean;
  /** Outline the panel's active area, which is otherwise as black as the glass around it. */
  readonly activeArea: boolean;
  /** The panel pixel under the pointer. */
  readonly pixel: { readonly x: number; readonly y: number } | undefined;
  /** The layer the pointer is over in the list, outlined on the canvas. */
  readonly hoverLayer: number | undefined;
}

/** The ROM font pack and whether the dev server or the user's file supplied it. */
export interface Fonts {
  readonly pack: FontPack;
  readonly from: 'dev' | 'file';
}

export interface ViewerState {
  readonly loaded: Loaded | undefined;
  readonly busy: boolean;
  /** Why the last open or reload failed; the last good face stays on screen. */
  readonly problems: readonly string[];
  readonly preview: Preview;
  readonly view: View;
  readonly fonts: Fonts | undefined;
  /** The latest open: what an earlier one shows or fails is stale and dropped. */
  readonly request: number;

  readonly begin: () => number;
  /** Show a new face from the open `request`, its animation from the start. */
  readonly show: (request: number, loaded: Loaded) => void;
  /** Show a new build of the face on screen from the open `request`, its animation where it was. */
  readonly reload: (request: number, loaded: Loaded) => void;
  readonly fail: (request: number, problems: readonly string[]) => void;
  readonly setPreview: (patch: Partial<Omit<Preview, 'values'>>) => void;
  readonly setValues: (patch: Partial<PreviewValues>) => void;
  readonly setView: (patch: Partial<View>) => void;
  /** Move the animations by `deltaMs` and pause them. */
  readonly step: (deltaMs: number) => void;
  readonly setFonts: (fonts: Fonts) => void;
}

const ISLANDS_HEIGHT = 196;

/** The preview a fresh viewer starts with: the emulator's defaults, plus a steps goal. */
export const DEFAULT_PREVIEW: Preview = {
  aod: false,
  live: false,
  seconds: 10 * 3600 + 8 * 60,
  date: '2023-12-28',
  values: { hr: 89, steps: 3457, battery: 75, kcal: 120, stepsGoal: 6000 },
  elapsedMs: 0,
  playing: true,
};

export function createViewerStore(): StoreApi<ViewerState> {
  return createStore<ViewerState>()((set, get) => ({
    loaded: undefined,
    busy: false,
    problems: [],
    preview: DEFAULT_PREVIEW,
    view: {
      zoom: 2,
      mask: false,
      grid: true,
      activeArea: false,
      pixel: undefined,
      hoverLayer: undefined,
    },
    fonts: undefined,
    request: 0,

    begin: () => {
      const request = get().request + 1;
      set({ busy: true, request });
      return request;
    },
    show: (request, loaded) => {
      if (request !== get().request) return;
      set({
        loaded,
        busy: false,
        problems: [],
        preview: { ...get().preview, elapsedMs: 0 },
        view: { ...get().view, hoverLayer: undefined },
      });
    },
    reload: (request, loaded) => {
      if (request !== get().request) return;
      set({ loaded, busy: false, problems: [], view: { ...get().view, hoverLayer: undefined } });
    },
    fail: (request, problems) => {
      if (request === get().request) set({ busy: false, problems });
    },
    setPreview: (patch) => set({ preview: { ...get().preview, ...patch } }),
    setValues: (patch) =>
      set({ preview: { ...get().preview, values: { ...get().preview.values, ...patch } } }),
    setView: (patch) => set({ view: { ...get().view, ...patch } }),
    step: (deltaMs) => {
      const { preview } = get();
      const elapsedMs = Math.max(0, preview.elapsedMs + deltaMs);
      set({ preview: { ...preview, playing: false, elapsedMs } });
    },
    setFonts: (fonts) => set({ fonts }),
  }));
}

/** The largest zoom at which the watch and the islands above and below it fit `height` px. */
export function fitZoom(height: number): Zoom {
  const fits = (zoom: Zoom) => BODY.height * zoom + ISLANDS_HEIGHT <= height;
  return fits(3) ? 3 : fits(2) ? 2 : 1;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `HH:MM:SS` of `seconds` since midnight, wrapped to one day. */
export function clockOf(seconds: number): string {
  const s = ((Math.trunc(seconds) % 86400) + 86400) % 86400;
  return `${pad(Math.trunc(s / 3600))}:${pad(Math.trunc(s / 60) % 60)}:${pad(s % 60)}`;
}

/** `YYYY-MM-DD` of `date`, local time. */
export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The style the preview shows: the AOD when asked and present, else style 0. */
export function shownStyle(face: Face, preview: Pick<Preview, 'aod'>): StyleEntry | undefined {
  return (preview.aod ? aod(face) : undefined) ?? styles(face)[0];
}

/** The `HH:MM:SS` the preview shows: `now`'s in live mode, else the scrubbed time. */
export function previewClock(preview: Preview, now: Date): string {
  return preview.live
    ? clockOf(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds())
    : clockOf(preview.seconds);
}

/** The `render` options of `preview`; `now` stands for the clock in live mode. */
export function renderOptions(
  preview: Preview,
  fonts: Fonts | undefined,
  now: Date
): RenderOptions {
  const { values } = preview;
  return {
    aod: preview.aod,
    time: previewClock(preview, now),
    date: preview.live ? dayOf(now) : preview.date,
    values: { hr: values.hr, steps: values.steps, battery: values.battery, kcal: values.kcal },
    goals: { steps: values.stepsGoal },
    elapsedMs: preview.elapsedMs,
    ...(fonts ? { fonts: fonts.pack } : {}),
  };
}
