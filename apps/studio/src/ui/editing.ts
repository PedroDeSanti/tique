/**
 * The edits the viewer's controls make to the face on screen, through the store.
 *
 * @module
 */

import { aod, errorMessage } from '@fit3/format';
import type { Element } from '@fit3/project';

import {
  appended,
  isPlaced,
  moved,
  removed,
  shownList,
  withPictures,
  withSource,
  type Offset,
  type Revision,
} from '@/lib/edit';
import { addAssets, claimName } from '@/lib/folder';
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

/** The project on screen and its face, or nothing when the face on screen is not a project. */
function revisionOnScreen(): Revision | undefined {
  const { loaded } = viewer.getState();
  return loaded?.project ? { project: loaded.project, face: loaded.face } : undefined;
}

/** Makes `edit` of the project on screen and its selected element, if there is one. */
function editSelected(edit: (revision: Revision, index: number) => Revision): void {
  const s = viewer.getState();
  const revision = revisionOnScreen();
  const { selected } = s.view;
  if (revision && selected !== undefined) s.edit(edit(revision, selected));
}

/** Moves the selected element by `offset`, as one edit. */
export function moveSelected(offset: Offset): void {
  if (isStill(offset)) return;
  editSelected((revision, index) => moved(revision, listShown(), index, offset));
}

/** Removes the selected element from the style. */
export function removeSelected(): void {
  if (!canAddOrRemoveIn(viewer.getState())) return;
  editSelected(removed);
  viewer.getState().select(undefined);
}

/** Makes the selected element draw from data source `source`. */
export const setSelectedSource = (source: number) =>
  editSelected((revision, index) => withSource(revision, listShown(), index, source));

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

/** Gives the selected element `files` as its pictures, in file-name order (frame 0 first). */
export async function replaceSelectedPictures(files: readonly File[]): Promise<void> {
  const paths = await copiedAssets(files.toSorted(byFileName));
  if (paths) editSelected((revision, index) => withPictures(revision, listShown(), index, paths));
}

/** Draws picture `file` on top of the style, at the panel's top-left corner, and selects it. */
export async function addPicture(file: File): Promise<void> {
  const [path] = (await copiedAssets([file])) ?? [];
  const revision = revisionOnScreen();
  if (!path || !revision) return;
  const ids = new Set(revision.project.style.map((element) => element.id));
  const id = claimName(ids, file.name.replace(/\.[^.]*$/, ''));
  const element: Element = { kind: 'image', id, x: 0, y: 0, image: path, format: 'rgb565a' };
  const s = viewer.getState();
  s.edit(appended(revision, element));
  s.select(revision.project.style.length);
}
