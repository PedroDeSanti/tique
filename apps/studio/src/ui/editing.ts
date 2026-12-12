/**
 * The edits the viewer's controls make to the face on screen, through the store.
 *
 * @module
 */

import { errorMessage, PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '@fit3/format';
import { picturesOf, type Project } from '@fit3/project';

import {
  isPlaced,
  moved,
  removed,
  reordered,
  withPicture,
  withColour,
  withRotation,
  withPictures,
  withSource,
  type ElementList,
  type Offset,
  type Revision,
} from '@/lib/edit';
import { dotDigitStyle, dotLook, type DotColour, type DotSize } from '@/lib/dot-digits';
import { folderReader } from '@/lib/folder';
import { ready, tryEntry } from '@/lib/gallery';
import { groupMembers, grouped, soleIndex, ungrouped } from '@/lib/groups';
import { claimName } from '@/lib/names';
import { fittedPicture, type FittedPicture } from '@/lib/png';
import { assetPaths, tryRevision } from '@/lib/project';
import { fetchStock } from '@/lib/stock';
import type { AddableTrial } from '@/lib/style-trial';
import { blockOf, placeAfter, type LayerMove } from '@/lib/order';
import { listShownIn, revisionOf, type ViewerState } from '@/lib/viewer-store';
import type { Size } from '@/lib/viewport';
import {
  freeGroupName,
  styleAsGroup,
  withAdded,
  type WidgetKind,
  type WidgetStyle,
} from '@/lib/widget-style';

import { viewer } from './viewer';

export { listShownIn };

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

/**
 * Moves the layers at `block` of the list shown to index `place` among the others in the draw
 * order, as one edit; the selection and hidden layers follow them.
 */
export function moveLayersTo(block: readonly number[], place: number): void {
  const list = listShown();
  viewer.getState().edit((revision) => reordered(revision, list, block, place));
}

/** Moves the selected layers, with their groups, `move`'s way in the draw order, as one edit, when they can go. */
export function moveSelectedLayers(move: LayerMove): void {
  const { list, indices } = selection();
  const elements = viewer.getState().loaded?.project?.[list] ?? [];
  const block = blockOf(elements, indices);
  const place = block && placeAfter(elements, block, move);
  if (block && place !== undefined) moveLayersTo(block, place);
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

/** Draws the selected text or rule in `color`, as one edit. */
export function setSelectedColour(color: string): void {
  const at = soleSelection();
  if (at) viewer.getState().edit((revision) => withColour(revision, at.list, at.index, color));
}

/** Turns the selected text `degrees` clockwise about its box's centre (0: upright). */
export function setSelectedRotation(degrees: number): void {
  const at = soleSelection();
  if (at) viewer.getState().edit((revision) => withRotation(revision, at.list, at.index, degrees));
}

const sizeOf = ({ width, height }: Size) => `${width}×${height}`;

/** The size an added picture is shrunk to fit: four panels each way, room to zoom into part of it. */
const ADDED_PICTURE_FIT: Size = { width: 4 * PANEL_WIDTH, height: 4 * PANEL_HEIGHT };

const scalingNotice = ({ name, scaled }: FittedPicture) =>
  scaled
    ? [`${name} was ${sizeOf(scaled.from)}; scaled to ${sizeOf(scaled.to)} to fit four panels`]
    : [];

const byFileName = (a: File, b: File) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Says that `files` were not added and why, leaving the project and its face as they were. */
function refuseAdding(files: readonly File[], problems: readonly string[]): void {
  const names = files.map((file) => file.name).join(', ');
  viewer.getState().notify([`${names} not added, the face is unchanged:`, ...problems]);
}

/**
 * Makes what `change` makes of the project on screen, with `files` as new pictures, one edit once
 * it compiles, each picture shrunk to fit four panels when it is bigger and named so it shadows no
 * picture the project has; `change` also gets the first picture's pixels. It is refused with the
 * compiler's reasons otherwise, and nothing is written, so no edit can leave the face unable to build.
 */
async function addIfItCompiles(
  files: readonly File[],
  change: (
    current: Revision,
    paths: readonly [string, ...string[]],
    firstPicture: RgbaImage
  ) => Revision,
  select?: (current: Revision) => readonly number[]
): Promise<void> {
  const { loaded, commitTrial } = viewer.getState();
  if (loaded?.source.kind !== 'project' || !loaded.project) return;
  const base: Revision = { project: loaded.project, face: loaded.face };
  const fitted = await Promise.all(
    files.map((file) => fittedPicture(file, ADDED_PICTURE_FIT))
  ).catch((e: unknown) => errorMessage(e));
  if (typeof fitted === 'string') {
    refuseAdding(files, [fitted]);
    return;
  }
  const taken = new Set(assetPaths(base.project).map((path) => path.toLowerCase()));
  const named = fitted.map(({ name, picture }) => ({ path: claimName(taken, name), picture }));
  const [first, ...rest] = named;
  if (first === undefined) return;
  const pictures = new Map(named.map(({ path, picture }) => [path, picture]));
  const pathsAs = (rename: (path: string) => string): readonly [string, ...string[]] => [
    rename(first.path),
    ...rest.map(({ path }) => rename(path)),
  ];
  const { project } = change(
    base,
    pathsAs((path) => path),
    first.picture
  );
  const trial = await tryRevision(
    folderReader(loaded.source.handle),
    fetchStock,
    project,
    pictures
  );
  const problems = trial.ok
    ? await commitTrial(
        base.project,
        pictures,
        (rename) => ({
          project: change(base, pathsAs(rename), first.picture).project,
          face: trial.revision.face,
        }),
        { notices: fitted.flatMap(scalingNotice), select: select?.(base) }
      )
    : trial.problems;
  if (problems.length > 0) refuseAdding(files, problems);
}

/**
 * Gives the selected element `files` as its pictures, in file-name order (frame 0 first). An element
 * reusing a stock widget keeps its picture count, so a different count is refused before anything
 * is tried.
 */
export async function replaceSelectedPictures(files: readonly File[]): Promise<void> {
  const at = soleSelection();
  const element = at && viewer.getState().loaded?.project?.[at.list][at.index];
  if (!at || !element) return;
  const count = picturesOf(element).length;
  if (element.reuse !== undefined && files.length !== count) {
    refuseAdding(files, [
      `${element.id} reuses a stock widget, so it needs exactly ${count} pictures`,
    ]);
    return;
  }
  await addIfItCompiles(files.toSorted(byFileName), (revision, paths) =>
    withPictures(revision, at.list, at.index, paths)
  );
}

/** Draws picture `file` on top of the style, at the panel's top-left corner, and selects it. */
export async function addPicture(file: File): Promise<void> {
  await addIfItCompiles(
    [file],
    (revision, [path], picture) => withPicture(revision, path, picture),
    (revision) => [revision.project.style.length]
  );
}

/**
 * Adds `style` on top of the style `trial` compiled it onto as one new group named after `widget`,
 * as one edit, and selects the group so it can be dragged at once. The edit replaces the project
 * `from`, the one on screen when the trial was made; when the face is no longer that one, gives
 * back why not, without changing the project.
 */
export async function addStyle(
  widget: WidgetKind,
  style: WidgetStyle,
  trial: AddableTrial,
  from: Project = trial.base.project
): Promise<readonly string[]> {
  if (!canAddOrRemoveIn(viewer.getState()))
    return ['styles are added to the style of a project folder, not to its AOD'];
  const { project } = trial.base;
  const first = project.style.length;
  const group = freeGroupName(project.style, widget);
  return viewer
    .getState()
    .commitTrial(
      from,
      style.pictures,
      (rename) =>
        withAdded(trial.base, styleAsGroup(style, project.style, group, rename), trial.face),
      { select: style.elements.map((_, i) => first + i) }
    );
}

/**
 * Draws the selected time group in the dot font of `size` and `colour`, in its place, as one edit;
 * gives back why not.
 */
export async function recolourSelected(
  size: DotSize,
  colour: DotColour
): Promise<readonly string[]> {
  const { loaded, view } = viewer.getState();
  const revision = revisionOf(loaded);
  if (!revision) return [];
  const look = ready(dotDigitStyle(dotLook(size, colour)));
  const tried = await tryEntry(look, 'time', revision, view.selected);
  if (!tried.ok) return tried.problems;
  return addStyle('time', tried.style, tried, revision.project);
}
