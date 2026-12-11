/**
 * The edits the viewer's controls make to the face on screen, through the store.
 *
 * @module
 */

import { aod, errorMessage } from '@fit3/format';
import { MAX_PNG, picturesOf } from '@fit3/project';

import {
  isPlaced,
  moved,
  removed,
  sameProject,
  shownList,
  withPicture,
  withPictures,
  withSource,
  type ElementList,
  type Offset,
  type Revision,
} from '@/lib/edit';
import type { Size } from '@/lib/downscale';
import { addAssets, folderReader } from '@/lib/folder';
import { groupMembers, grouped, soleIndex, ungrouped } from '@/lib/groups';
import { fittedPicture, pngFile, type FittedPicture } from '@/lib/png';
import { loadProject, ProjectLoadError } from '@/lib/project';
import { fetchStock } from '@/lib/stock';
import type { AddableTrial } from '@/lib/style-trial';
import type { ViewerState } from '@/lib/viewer-store';
import {
  freeGroupName,
  styleAsGroup,
  withAdded,
  type WidgetKind,
  type WidgetStyle,
} from '@/lib/widget-style';

import { viewer } from './viewer';

/** The element list the preview of `state` shows, for `useViewer` to follow. */
export const listShownIn = ({ loaded, preview }: ViewerState) =>
  shownList(preview.aod && loaded !== undefined && aod(loaded.face) !== undefined);

/** The element list the preview shows now. */
export const listShown = () => listShownIn(viewer.getState());

/** Whether the layer at `index` of the shown style is a project element with a place to move. */
export function canMove(index: number): boolean {
  const element = viewer.getState().loaded?.project?.[listShown()][index];
  return element !== undefined && isPlaced(element);
}

/** Whether elements can be added to or removed from the list shown: the AOD's are fixed. */
export const canAddOrRemoveIn = (state: ViewerState) =>
  state.loaded?.project !== undefined && listShownIn(state) === 'style';

export const isStill = ({ dx, dy }: Offset) => dx === 0 && dy === 0;

/** The layers a click on the layer at `index` of the shown style selects: its whole group. */
export function groupAround(index: number): readonly number[] {
  return groupMembers(viewer.getState().loaded?.project?.[listShown()] ?? [], index);
}

function selection(): { list: ElementList; indices: readonly number[] } {
  return { list: listShown(), indices: viewer.getState().view.selected };
}

function soleSelection(): { list: ElementList; index: number } | undefined {
  const { list, indices } = selection();
  const index = soleIndex(indices);
  return index === undefined ? undefined : { list, index };
}

/** Moves the selected elements by `offset`, as one edit. */
export function moveSelected(offset: Offset): void {
  const { list, indices } = selection();
  if (!isStill(offset))
    viewer.getState().edit((revision) => moved(revision, list, indices, offset));
}

/** Removes the selected elements, as one edit. */
export function removeSelected(): void {
  const { indices } = selection();
  if (canAddOrRemoveIn(viewer.getState()))
    viewer.getState().edit((revision) => removed(revision, indices));
}

/** Groups the selected elements, as one edit, when they are two or more in a row of no group. */
export function groupSelected(): void {
  const { list, indices } = selection();
  viewer.getState().edit((revision) => grouped(revision, list, indices));
}

/** Undoes the selected group, as one edit, keeping its members selected. */
export function ungroupSelected(): void {
  const { list, indices } = selection();
  viewer.getState().edit((revision) => ungrouped(revision, list, indices));
}

export function setSelectedSource(source: number): void {
  const at = soleSelection();
  if (at) viewer.getState().edit((revision) => withSource(revision, at.list, at.index, source));
}

const sizeOf = ({ width, height }: Size) => `${width}×${height}`;

const scalingNotices = ({ file, scaled }: FittedPicture) =>
  scaled
    ? [`${file.name} was ${sizeOf(scaled.from)}; scaled to ${sizeOf(scaled.to)} to fit the band`]
    : [];

/** Pictures copied into the project folder's assets, and what the person should know of them. */
interface CopiedPictures {
  readonly paths: readonly string[];
  readonly notices: readonly string[];
}

/**
 * Copies `files` into the project folder's assets, each shrunk to fit the panel when it is bigger,
 * reporting why when it cannot.
 */
async function copiedPictures(files: readonly File[]): Promise<CopiedPictures | undefined> {
  const { loaded, request, fail } = viewer.getState();
  if (loaded?.source.kind !== 'project') return undefined;
  try {
    const fitted = await Promise.all(files.map((file) => fittedPicture(file, MAX_PNG)));
    const copied = await addAssets(
      loaded.source.handle,
      fitted.map(({ file }) => file)
    );
    return { paths: copied.map(({ name }) => name), notices: fitted.flatMap(scalingNotices) };
  } catch (e) {
    fail(request, [`adding pictures to ${loaded.source.name}: ${errorMessage(e)}`]);
    return undefined;
  }
}

const FACE_CHANGED = 'the face changed, try again';

/**
 * Makes `change` an edit only once the project it makes compiles, with the face it compiles to, and
 * tells `notices`; refuses it with the compiler's reasons otherwise, leaving the project as it was,
 * so no edit can leave the face unable to build. Gives whether the edit was made.
 */
async function editIfItCompiles(
  change: (current: Revision) => Revision,
  notices: readonly string[]
): Promise<boolean> {
  const { loaded, request, fail } = viewer.getState();
  if (loaded?.source.kind !== 'project' || !loaded.project) return false;
  const base = loaded.project;
  const { project } = change({ project: base, face: loaded.face, faceBehind: loaded.faceBehind });
  const compiled = await loadProject(folderReader(loaded.source.handle), fetchStock, project).catch(
    (e: unknown) => (e instanceof ProjectLoadError ? e.problems : [errorMessage(e)])
  );
  if (!('face' in compiled)) {
    fail(request, compiled);
    return false;
  }
  let edited = false;
  viewer.getState().edit((current) => {
    if (!sameProject(current.project, base)) return current;
    edited = true;
    return { project, face: compiled.face };
  });
  if (!edited) fail(request, [FACE_CHANGED]);
  else viewer.getState().notify(notices);
  return edited;
}

const byFileName = (a: File, b: File) => a.name.localeCompare(b.name, undefined, { numeric: true });

/**
 * Gives the selected element `files` as its pictures, in file-name order (frame 0 first). An element
 * reusing a stock widget keeps its picture count, so a different count is refused before anything
 * is copied.
 */
export async function replaceSelectedPictures(files: readonly File[]): Promise<void> {
  const at = soleSelection();
  const { loaded, request, fail } = viewer.getState();
  const element = at && loaded?.project?.[at.list][at.index];
  if (!at || !element) return;
  const count = picturesOf(element).length;
  if (element.reuse !== undefined && files.length !== count) {
    fail(request, [`${element.id} reuses a stock widget, so it needs exactly ${count} pictures`]);
    return;
  }
  const copied = await copiedPictures(files.toSorted(byFileName));
  const [first, ...rest] = copied?.paths ?? [];
  if (copied && first !== undefined)
    await editIfItCompiles(
      (revision) => withPictures(revision, at.list, at.index, [first, ...rest]),
      copied.notices
    );
}

/** Draws picture `file` on top of the style, at the panel's top-left corner, and selects it. */
export async function addPicture(file: File): Promise<void> {
  const copied = await copiedPictures([file]);
  const [path] = copied?.paths ?? [];
  const index = viewer.getState().loaded?.project?.style.length;
  if (!copied || path === undefined || index === undefined) return;
  if (await editIfItCompiles((revision) => withPicture(revision, path), copied.notices))
    viewer.getState().select([index]);
}

/**
 * Adds `style` on top of the shown style as one new group named after `widget`, as one edit, with
 * the face `trial` compiled it onto, and selects the group so it can be dragged at once. Gives back
 * why not, without changing the project, when the face is no longer the one the trial was made on.
 */
export async function addStyle(
  widget: WidgetKind,
  style: WidgetStyle,
  trial: AddableTrial
): Promise<readonly string[]> {
  const { loaded } = viewer.getState();
  if (loaded?.source.kind !== 'project' || !canAddOrRemoveIn(viewer.getState()))
    return ['styles are added to the style of a project folder, not to its AOD'];
  if (loaded.project !== trial.base.project) return [FACE_CHANGED];
  const files = await Promise.all(
    [...style.pictures].map(([name, picture]) => pngFile(name, picture))
  );
  const copied = await addAssets(loaded.source.handle, files).catch((e: unknown) =>
    errorMessage(e)
  );
  if (typeof copied === 'string') return [`the pictures could not be added: ${copied}`];
  const renames = new Map(copied.map(({ file, name }) => [file.name, name]));
  let added = false;
  viewer.getState().edit((revision) => {
    if (revision.project !== trial.base.project) return revision;
    added = true;
    const { style: elements } = revision.project;
    const group = freeGroupName(elements, widget);
    return withAdded(revision, styleAsGroup(style, elements, group, renames), trial.face);
  });
  if (!added) return [FACE_CHANGED];
  const first = trial.base.project.style.length;
  viewer.getState().select(style.elements.map((_, i) => first + i));
  return [];
}
