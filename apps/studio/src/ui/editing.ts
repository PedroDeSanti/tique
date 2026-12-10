/**
 * The edits the viewer's controls make to the face on screen, through the store.
 *
 * @module
 */

import { aod, errorMessage } from '@fit3/format';
import { picturesOf } from '@fit3/project';

import {
  isPlaced,
  moved,
  removed,
  shownList,
  withPicture,
  withPictures,
  withSource,
  type ElementList,
  type Offset,
} from '@/lib/edit';
import { addAssets } from '@/lib/folder';
import type { ViewerState } from '@/lib/viewer-store';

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

/** The selected element: its list and index, while one is selected. */
function selection(): { list: ElementList; index: number } | undefined {
  const { selected } = viewer.getState().view;
  return selected === undefined ? undefined : { list: listShown(), index: selected };
}

/** Moves the selected element by `offset`, as one edit. */
export function moveSelected(offset: Offset): void {
  const at = selection();
  if (at && !isStill(offset))
    viewer.getState().edit((revision) => moved(revision, at.list, at.index, offset));
}

export function removeSelected(): void {
  const at = selection();
  if (at && canAddOrRemoveIn(viewer.getState()))
    viewer.getState().edit((revision) => removed(revision, at.index));
}

export function setSelectedSource(source: number): void {
  const at = selection();
  if (at) viewer.getState().edit((revision) => withSource(revision, at.list, at.index, source));
}

/** Copies `files` into the project folder's assets, reporting why when it cannot. */
async function copiedAssets(files: readonly File[]): Promise<string[] | undefined> {
  const { loaded, request, fail } = viewer.getState();
  if (loaded?.source.kind !== 'project') return undefined;
  try {
    return await addAssets(loaded.source.handle, files);
  } catch (e) {
    fail(request, [`adding pictures to ${loaded.source.name}: ${errorMessage(e)}`]);
    return undefined;
  }
}

const byFileName = (a: File, b: File) => a.name.localeCompare(b.name, undefined, { numeric: true });

/**
 * Gives the selected element `files` as its pictures, in file-name order (frame 0 first). An element
 * reusing a stock widget keeps its picture count, so a different count is refused before anything
 * is copied.
 */
export async function replaceSelectedPictures(files: readonly File[]): Promise<void> {
  const at = selection();
  const { loaded, request, fail } = viewer.getState();
  const element = at && loaded?.project?.[at.list][at.index];
  if (!at || !element) return;
  const count = picturesOf(element).length;
  if (element.reuse !== undefined && files.length !== count) {
    fail(request, [`${element.id} reuses a stock widget, so it needs exactly ${count} pictures`]);
    return;
  }
  const [first, ...rest] = (await copiedAssets(files.toSorted(byFileName))) ?? [];
  if (first !== undefined)
    viewer
      .getState()
      .edit((revision) => withPictures(revision, at.list, at.index, [first, ...rest]));
}

/** Draws picture `file` on top of the style, at the panel's top-left corner, and selects it. */
export async function addPicture(file: File): Promise<void> {
  const [path] = (await copiedAssets([file])) ?? [];
  const s = viewer.getState();
  if (path === undefined || !s.loaded?.project) return;
  const index = s.loaded.project.style.length;
  s.edit((revision) => withPicture(revision, path));
  s.select(index);
}
