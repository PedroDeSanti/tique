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

export interface View {
  /** Black out the panel's rounded corners. */
  readonly mask: boolean;
  /** Draw the pixel grid when zoomed in past its threshold. */
  readonly grid: boolean;
  /** Outline the panel's active area, which is otherwise as black as the glass around it. */
  readonly activeArea: boolean;
  /** The panel pixel under the pointer. */
  readonly pixel: { readonly x: number; readonly y: number } | undefined;
  /** The layer the pointer is over in the list, outlined on the canvas. */
  readonly hoverLayer: number | undefined;
  /** The layers left out of the preview, by index; the face itself keeps them. */
  readonly hiddenLayers: ReadonlySet<number>;
  /** The one layer the preview shows, when one is soloed. */
  readonly soloLayer: number | undefined;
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
  /** Hide the layer at `index` from the preview, or show it again. */
  readonly toggleHidden: (index: number) => void;
  /** Show only the layer at `index`, or everything again when it is the soloed one. */
  readonly toggleSolo: (index: number) => void;
  /** Move the animations by `deltaMs` and pause them. */
  readonly step: (deltaMs: number) => void;
  readonly setFonts: (fonts: Fonts) => void;
}

const ALL_LAYERS_SHOWN = { hiddenLayers: new Set<number>(), soloLayer: undefined } as const;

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
      mask: false,
      grid: true,
      activeArea: false,
      pixel: undefined,
      hoverLayer: undefined,
      ...ALL_LAYERS_SHOWN,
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
        view: { ...get().view, hoverLayer: undefined, ...ALL_LAYERS_SHOWN },
      });
    },
    reload: (request, loaded) => {
      if (request !== get().request) return;
      set({ loaded, busy: false, problems: [], view: { ...get().view, hoverLayer: undefined } });
    },
    fail: (request, problems) => {
      if (request === get().request) set({ busy: false, problems });
    },
    setPreview: (patch) => {
      const { preview, view } = get();
      const styleChanged = patch.aod !== undefined && patch.aod !== preview.aod;
      set({
        preview: { ...preview, ...patch },
        view: styleChanged ? { ...view, hoverLayer: undefined, ...ALL_LAYERS_SHOWN } : view,
      });
    },
    setValues: (patch) =>
      set({ preview: { ...get().preview, values: { ...get().preview.values, ...patch } } }),
    setView: (patch) => set({ view: { ...get().view, ...patch } }),
    toggleHidden: (index) => {
      const hiddenLayers = new Set(get().view.hiddenLayers);
      if (!hiddenLayers.delete(index)) hiddenLayers.add(index);
      get().setView({ hiddenLayers });
    },
    toggleSolo: (index) =>
      get().setView({ soloLayer: get().view.soloLayer === index ? undefined : index }),
    step: (deltaMs) => {
      const { preview } = get();
      const elapsedMs = Math.max(0, preview.elapsedMs + deltaMs);
      set({ preview: { ...preview, playing: false, elapsedMs } });
    },
    setFonts: (fonts) => set({ fonts }),
  }));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `HH:MM:SS` of `seconds` since midnight, wrapped to one day. */
export function clockOf(seconds: number): string {
  const s = ((Math.trunc(seconds) % 86400) + 86400) % 86400;
  return `${pad(Math.trunc(s / 3600))}:${pad(Math.trunc(s / 60) % 60)}:${pad(s % 60)}`;
}

const CLOCK_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;

/** Seconds since midnight of a 24 h `H:MM` or `H:MM:SS`, or `undefined` when it is not one. */
export function parseClock(text: string): number | undefined {
  const match = CLOCK_PATTERN.exec(text.trim());
  if (!match) return undefined;
  const [hours = 0, minutes = 0, seconds = 0] = match.slice(1).map((part) => Number(part ?? 0));
  const inRange = hours < HOURS_PER_DAY && minutes < MINUTES_PER_HOUR && seconds < MINUTES_PER_HOUR;
  return inRange ? hours * 3600 + minutes * 60 + seconds : undefined;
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

/** Whether the layer at `index` is in the preview: the soloed one, else every one not hidden. */
export function isLayerShown(
  view: Pick<View, 'hiddenLayers' | 'soloLayer'>,
  index: number
): boolean {
  return view.soloLayer === undefined ? !view.hiddenLayers.has(index) : view.soloLayer === index;
}

const showsEveryLayer = (view: Pick<View, 'hiddenLayers' | 'soloLayer'>) =>
  view.soloLayer === undefined && view.hiddenLayers.size === 0;

/**
 * The `render` options of `preview`; `now` stands for the clock in live mode, and `layers` says
 * which layers are shown.
 */
export function renderOptions(
  preview: Preview,
  fonts: Fonts | undefined,
  now: Date,
  layers: Pick<View, 'hiddenLayers' | 'soloLayer'> = ALL_LAYERS_SHOWN
): RenderOptions {
  const { values } = preview;
  return {
    ...(showsEveryLayer(layers) ? {} : { visible: (index: number) => isLayerShown(layers, index) }),
    aod: preview.aod,
    time: previewClock(preview, now),
    date: preview.live ? dayOf(now) : preview.date,
    values: { hr: values.hr, steps: values.steps, battery: values.battery, kcal: values.kcal },
    goals: { steps: values.stepsGoal },
    elapsedMs: preview.elapsedMs,
    ...(fonts ? { fonts: fonts.pack } : {}),
  };
}
