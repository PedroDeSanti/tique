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

/** Where the face on screen came from. */
export type FaceSource =
  | {
      readonly kind: 'project';
      readonly name: string;
      /** The folder, when opened with the File System Access API: polled for changes. */
      readonly handle?: FileSystemDirectoryHandle;
    }
  | { readonly kind: 'bin'; readonly name: string }
  | { readonly kind: 'stock'; readonly id: number; readonly name: string };

/** The face on screen. */
export interface Loaded {
  readonly source: FaceSource;
  readonly face: Face;
  readonly bytes: Uint8Array;
  readonly project: Project | undefined;
  /** `validate` of the bytes. */
  readonly issues: readonly Issue[];
  /** The compiler's warnings (projects only). */
  readonly warnings: readonly string[];
}

/** The values the sliders set. */
export interface PreviewValues {
  readonly hr: number;
  readonly steps: number;
  readonly battery: number;
  readonly kcal: number;
  readonly stepsGoal: number;
}

/** What the face is rendered with. */
export interface Preview {
  readonly aod: boolean;
  /** Follow the clock instead of {@link Preview.seconds} and {@link Preview.date}. */
  readonly live: boolean;
  /** Seconds since midnight, 0–86399. */
  readonly seconds: number;
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly values: PreviewValues;
  /** The animation step. */
  readonly frame: number;
  readonly playing: boolean;
}

/** Zoom factors of the canvas. */
export type Zoom = 1 | 2 | 3;

/** How the canvas shows the face. */
export interface View {
  readonly zoom: Zoom;
  /** Black out the panel's rounded corners. */
  readonly mask: boolean;
  /** Draw the pixel grid (at 3×). */
  readonly grid: boolean;
  /** The layer the pointer is over in the list, outlined on the canvas. */
  readonly hoverLayer: number | undefined;
}

/** The viewer's state and actions. */
export interface ViewerState {
  readonly loaded: Loaded | undefined;
  /** The face is being opened. */
  readonly busy: boolean;
  /** Why the last open or reload failed; the last good face stays on screen. */
  readonly problems: readonly string[];
  readonly preview: Preview;
  readonly view: View;
  readonly fonts: FontPack | undefined;
  /** Where the font pack came from. */
  readonly fontsFrom: 'dev' | 'file' | undefined;

  readonly begin: () => void;
  readonly show: (loaded: Loaded) => void;
  readonly fail: (problems: readonly string[]) => void;
  readonly setPreview: (patch: Partial<Omit<Preview, 'values'>>) => void;
  readonly setValues: (patch: Partial<PreviewValues>) => void;
  readonly setView: (patch: Partial<View>) => void;
  /** Move the animation by `delta` frames and pause it. */
  readonly step: (delta: number) => void;
  readonly setFonts: (fonts: FontPack, from: 'dev' | 'file') => void;
}

/** The preview a fresh viewer starts with: the emulator's defaults, plus a steps goal. */
export const DEFAULT_PREVIEW: Preview = {
  aod: false,
  live: false,
  seconds: 10 * 3600 + 8 * 60,
  date: '2023-12-28',
  values: { hr: 89, steps: 3457, battery: 75, kcal: 120, stepsGoal: 6000 },
  frame: 0,
  playing: true,
};

/** A new viewer store. */
export function createViewerStore(): StoreApi<ViewerState> {
  return createStore<ViewerState>()((set, get) => ({
    loaded: undefined,
    busy: false,
    problems: [],
    preview: DEFAULT_PREVIEW,
    view: { zoom: 2, mask: false, grid: true, hoverLayer: undefined },
    fonts: undefined,
    fontsFrom: undefined,

    begin: () => set({ busy: true }),
    show: (loaded) => {
      const same = get().loaded?.source;
      const reload =
        same !== undefined && same.kind === loaded.source.kind && same.name === loaded.source.name;
      set({
        loaded,
        busy: false,
        problems: [],
        preview: reload ? get().preview : { ...get().preview, frame: 0 },
        view: { ...get().view, hoverLayer: undefined },
      });
    },
    fail: (problems) => set({ busy: false, problems }),
    setPreview: (patch) => set({ preview: { ...get().preview, ...patch } }),
    setValues: (patch) =>
      set({ preview: { ...get().preview, values: { ...get().preview.values, ...patch } } }),
    setView: (patch) => set({ view: { ...get().view, ...patch } }),
    step: (delta) => {
      const { preview } = get();
      set({ preview: { ...preview, playing: false, frame: Math.max(0, preview.frame + delta) } });
    },
    setFonts: (fonts, from) => set({ fonts, fontsFrom: from }),
  }));
}

/** The largest zoom at which the watch and the islands above and below it fit `height` px. */
export function fitZoom(height: number): Zoom {
  return height >= 402 * 3 + 196 ? 3 : height >= 402 * 2 + 196 ? 2 : 1;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `HH:MM:SS` of `seconds` since midnight. */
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

/** The `render` options of `preview`; `now` stands for the clock in live mode. */
export function renderOptions(
  preview: Preview,
  fonts: FontPack | undefined,
  now: Date
): RenderOptions {
  const { values } = preview;
  return {
    aod: preview.aod,
    time: preview.live
      ? clockOf(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds())
      : clockOf(preview.seconds),
    date: preview.live ? dayOf(now) : preview.date,
    values: { hr: values.hr, steps: values.steps, battery: values.battery, kcal: values.kcal },
    goals: { steps: values.stepsGoal },
    animFrame: preview.frame,
    ...(fonts ? { fonts } : {}),
  };
}
