/**
 * The viewer's state: the face on screen and where it came from, the preview inputs (time, values,
 * animation frame, AOD), the canvas view, and the font pack. Framework free (`zustand/vanilla`);
 * the UI reads it with `useStore`.
 *
 * @module
 */

import {
  aod,
  errorMessage,
  styles,
  type Face,
  type Issue,
  type RgbaImage,
  type StyleEntry,
} from '@fit3/format';
import type { Project } from '@fit3/project';
import type { Area, FontPack, RenderOptions } from '@fit3/render';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { sameProject, shownList, type ElementList, type Offset, type Revision } from './edit.ts';
import { addAssets } from './folder.ts';
import { pngFile } from './png.ts';
import type { Resampling } from './resample.ts';
import type { Resize } from './resize.ts';
import { DEFAULT_STEPS_GOAL } from './thumbnails.ts';

export type FaceSource =
  | {
      readonly kind: 'project';
      readonly name: string;
      readonly handle: FileSystemDirectoryHandle;
      /** Made in this browser, with no folder on disk. */
      readonly inBrowser: boolean;
    }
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
  /** The project has edits the face shows only once the folder recompiles. */
  readonly faceBehind?: boolean;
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

/** A resize dragged from the selection drawn in `boxes`, until it is `committing` as an edit. */
export interface Transform extends Resize {
  readonly boxes: readonly (Area | null)[];
  readonly committing: boolean;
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
  /** The layers being edited, by index in the shown style; empty when none is. */
  readonly selected: readonly number[];
  /** How far the selected layers are being dragged, before the drop makes it an edit. */
  readonly drag: Offset | undefined;
  /** The resize being dragged, before it is committed as an edit. */
  readonly transform: Transform | undefined;
  /** Show the selection's size and place against the panel beside its box. */
  readonly sizeShown: boolean;
  readonly resampling: Resampling;
}

/** The revisions before and after the one on screen, for undo and redo. */
export interface History {
  readonly past: readonly Revision[];
  readonly future: readonly Revision[];
}

export interface ViewerState {
  readonly loaded: Loaded | undefined;
  readonly busy: boolean;
  /** Why the last open or reload failed; the last good face stays on screen. */
  readonly problems: readonly string[];
  readonly preview: Preview;
  readonly view: View;
  readonly fonts: FontPack | undefined;
  /** The latest open: what an earlier one shows or fails is stale and dropped. */
  readonly request: number;
  readonly history: History;
  /** The project on screen has edits the folder does not have yet. */
  readonly unsaved: boolean;
  /**
   * What the last edit changed on its own that the person should know, such as a picture scaled to
   * fit; the next edit, undo or redo clears it.
   */
  readonly notices: readonly string[];

  readonly begin: () => number;
  /** Show a new face from the open `request`, its animation from the start. */
  readonly show: (request: number, loaded: Loaded) => void;
  /** Show a new build of the face on screen from the open `request`, its animation where it was. */
  readonly reload: (request: number, loaded: Loaded) => void;
  readonly fail: (request: number, problems: readonly string[]) => void;
  /** Shows `notices`; `[]` dismisses them. */
  readonly notify: (notices: readonly string[]) => void;
  readonly setPreview: (patch: Partial<Omit<Preview, 'values'>>) => void;
  readonly setValues: (patch: Partial<PreviewValues>) => void;
  readonly setView: (patch: Partial<View>) => void;
  /** Hide the layer at `index` from the preview, or show it again. */
  readonly toggleHidden: (index: number) => void;
  /** Hide the layers at `indices` from the preview, or show them again. */
  readonly setHidden: (indices: readonly number[], hidden: boolean) => void;
  /** Show only the layer at `index`, or everything again when it is the soloed one. */
  readonly toggleSolo: (index: number) => void;
  /** Move the animations by `deltaMs` and pause them. */
  readonly step: (deltaMs: number) => void;
  readonly setFonts: (fonts: FontPack) => void;
  /** Select the layers at `indices` of the shown style; none when it is empty. */
  readonly select: (indices: readonly number[]) => void;
  /**
   * Show what `change` makes of the project on screen as its new state; the one it replaces can be
   * undone. A change that gives back the same revision is no edit.
   */
  readonly edit: (change: (current: Revision) => Revision) => void;
  /**
   * Writes a trial's new `pictures` into the project folder's assets, then makes what `toRevision`
   * makes of the names they got there one edit, with `notices` shown and `select` selected, while
   * the project on screen is still `base`. Gives back why not otherwise, the project untouched.
   */
  readonly commitTrial: (
    base: Project,
    pictures: ReadonlyMap<string, RgbaImage>,
    toRevision: (rename: (path: string) => string) => Revision,
    after?: TrialOutcome
  ) => Promise<readonly string[]>;
  readonly undo: () => void;
  readonly redo: () => void;
  /** The folder now holds `project`: nothing is left to save unless the project changed since. */
  readonly saved: (project: Project) => void;
  /** Writing the edits failed: show why, and take the folder's recompiles again. */
  readonly saveFailed: (request: number, problems: readonly string[]) => void;
}

/** What the person sees once a trial is committed. */
export interface TrialOutcome {
  readonly notices?: readonly string[];
  readonly select?: readonly number[];
}

export const FACE_CHANGED = 'the face changed, try again';

const ALL_LAYERS_SHOWN = { hiddenLayers: new Set<number>(), soloLayer: undefined } as const;

const NOTHING_SELECTED: Pick<View, 'selected' | 'drag' | 'transform'> = {
  selected: [],
  drag: undefined,
  transform: undefined,
};

const NO_HISTORY: History = { past: [], future: [] };

/** How many edits can be undone. */
const MAX_UNDO = 200;

/** The revision on screen in `loaded`: `undefined` unless it holds a project folder's face. */
export const revisionOf = (loaded: Loaded | undefined): Revision | undefined =>
  loaded?.project
    ? { project: loaded.project, face: loaded.face, faceBehind: loaded.faceBehind }
    : undefined;

const sameLayers = (a: Revision, b: Revision) =>
  a.project.style.length === b.project.style.length &&
  a.project.aod.length === b.project.aod.length;

/** The element list the preview of `state` shows: the AOD's while it shows the always-on display. */
export const listShownIn = ({ loaded, preview }: ViewerState): ElementList =>
  shownList(preview.aod && loaded !== undefined && aod(loaded.face) !== undefined);

/** Where the layer at `index` of `list` in `from` is in `to`, found by its id; still `index` when it has none there. */
function layerIndexAcross(from: Revision, to: Revision, list: ElementList, index: number): number {
  const id = from.project[list][index]?.id;
  const at = to.project[list].findIndex((element) => element.id === id);
  return at < 0 ? index : at;
}

/**
 * `view` of `list` once the project goes from `from` to `to`: what it holds by layer index follows
 * its layers when they were reordered, and starts over when layers were added or removed, since
 * the indices no longer name the same layers.
 */
function viewAcross(view: View, from: Revision, to: Revision, list: ElementList): View {
  if (!sameLayers(from, to))
    return { ...view, hoverLayer: undefined, ...ALL_LAYERS_SHOWN, ...NOTHING_SELECTED };
  const across = (index: number) => layerIndexAcross(from, to, list, index);
  return {
    ...view,
    hoverLayer: undefined,
    selected: view.selected.map(across),
    hiddenLayers: new Set([...view.hiddenLayers].map(across)),
    soloLayer: view.soloLayer === undefined ? undefined : across(view.soloLayer),
  };
}

/** The state once `next` replaces the revision on screen, `current`, as one edit. */
function edited(
  state: ViewerState,
  current: Revision,
  next: Revision
): Pick<ViewerState, 'loaded' | 'history' | 'unsaved' | 'notices' | 'view'> {
  const { loaded, history, view } = state;
  const across = viewAcross(view, current, next, listShownIn(state));
  return {
    loaded: loaded && { ...loaded, ...next },
    history: { past: [...history.past, current].slice(-MAX_UNDO), future: [] },
    unsaved: true,
    notices: [],
    view: { ...across, drag: undefined, transform: undefined },
  };
}

async function writtenPictures(
  folder: FileSystemDirectoryHandle,
  pictures: ReadonlyMap<string, RgbaImage>
): Promise<ReadonlyMap<string, string>> {
  const files = await Promise.all([...pictures].map(([name, picture]) => pngFile(name, picture)));
  const added = await addAssets(folder, files);
  return new Map(added.map(({ file, name }) => [file.name, name]));
}

/**
 * Whether a recompile of the folder is older than the project on screen: one of the edits written
 * while newer ones were made, or the write of an edit still on its way.
 */
function isStale(state: ViewerState, project: Project | undefined): boolean {
  if (sameProject(project, state.loaded?.project)) return false;
  const { past, future } = state.history;
  return state.unsaved || [...past, ...future].some((r) => sameProject(r.project, project));
}

/** The preview a fresh viewer starts with: the emulator's defaults, plus a steps goal. */
export const DEFAULT_PREVIEW: Preview = {
  aod: false,
  live: false,
  seconds: 10 * 3600 + 8 * 60,
  date: '2023-12-28',
  values: { hr: 89, steps: 3457, battery: 75, kcal: 120, stepsGoal: DEFAULT_STEPS_GOAL },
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
      resampling: 'auto',
      sizeShown: false,
      ...ALL_LAYERS_SHOWN,
      ...NOTHING_SELECTED,
    },
    fonts: undefined,
    request: 0,
    history: NO_HISTORY,
    unsaved: false,
    notices: [],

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
        view: { ...get().view, hoverLayer: undefined, ...ALL_LAYERS_SHOWN, ...NOTHING_SELECTED },
        history: NO_HISTORY,
        unsaved: false,
        notices: [],
      });
    },
    reload: (request, loaded) => {
      if (request !== get().request || isStale(get(), loaded.project)) return;
      const changedElsewhere = !sameProject(loaded.project, get().loaded?.project);
      set({
        loaded,
        busy: false,
        problems: [],
        view: {
          ...get().view,
          hoverLayer: undefined,
          drag: undefined,
          ...(changedElsewhere ? NOTHING_SELECTED : {}),
        },
        ...(changedElsewhere ? { history: NO_HISTORY } : {}),
      });
    },
    fail: (request, problems) => {
      if (request === get().request) set({ busy: false, problems });
    },
    notify: (notices) => set({ notices }),
    setPreview: (patch) => {
      const { preview, view } = get();
      const styleChanged = patch.aod !== undefined && patch.aod !== preview.aod;
      set({
        preview: { ...preview, ...patch },
        view: styleChanged
          ? { ...view, hoverLayer: undefined, ...ALL_LAYERS_SHOWN, ...NOTHING_SELECTED }
          : view,
      });
    },
    setValues: (patch) =>
      set({ preview: { ...get().preview, values: { ...get().preview.values, ...patch } } }),
    setView: (patch) => set({ view: { ...get().view, ...patch } }),
    toggleHidden: (index) => get().setHidden([index], !get().view.hiddenLayers.has(index)),
    setHidden: (indices, hidden) => {
      const hiddenLayers = new Set(get().view.hiddenLayers);
      for (const index of indices) {
        if (hidden) hiddenLayers.add(index);
        else hiddenLayers.delete(index);
      }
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
    select: (selected) => get().setView({ selected, drag: undefined, transform: undefined }),
    edit: (change) => {
      const current = revisionOf(get().loaded);
      if (!current) return;
      const next = change(current);
      if (next !== current) set(edited(get(), current, next));
    },
    commitTrial: async (base, pictures, toRevision, { notices = [], select } = {}) => {
      const holdsBase = () => sameProject(get().loaded?.project, base);
      const source = get().loaded?.source;
      if (source?.kind !== 'project' || !holdsBase()) return [FACE_CHANGED];
      const renames = await writtenPictures(source.handle, pictures).catch((e: unknown) =>
        errorMessage(e)
      );
      if (typeof renames === 'string')
        return [`the pictures could not be written to ${source.name}: ${renames}`];
      const current = revisionOf(get().loaded);
      if (!current || !holdsBase()) return [FACE_CHANGED];
      const next = edited(
        get(),
        current,
        toRevision((path) => renames.get(path) ?? path)
      );
      set({ ...next, view: { ...next.view, selected: select ?? next.view.selected }, notices });
      return [];
    },
    undo: () => {
      const { loaded, history } = get();
      const current = revisionOf(loaded);
      const previous = history.past.at(-1);
      if (!loaded || !current || !previous) return;
      set({
        loaded: { ...loaded, ...previous },
        view: viewAcross(get().view, current, previous, listShownIn(get())),
        history: { past: history.past.slice(0, -1), future: [current, ...history.future] },
        unsaved: true,
        notices: [],
      });
    },
    redo: () => {
      const { loaded, history } = get();
      const current = revisionOf(loaded);
      const [next, ...future] = history.future;
      if (!loaded || !current || !next) return;
      set({
        loaded: { ...loaded, ...next },
        view: viewAcross(get().view, current, next, listShownIn(get())),
        history: { past: [...history.past, current], future },
        unsaved: true,
        notices: [],
      });
    },
    saved: (project) => {
      if (sameProject(project, get().loaded?.project)) set({ unsaved: false });
    },
    saveFailed: (request, problems) => {
      set({ unsaved: false });
      get().fail(request, problems);
    },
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
  fonts: FontPack | undefined,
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
    ...(fonts ? { fonts } : {}),
  };
}
