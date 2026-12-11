/**
 * The resizes the viewer's controls make, through the store: the selection box's handles on the
 * canvas, and the inspector's size fields, font and resampling.
 *
 * @module
 */

import { errorMessage } from '@fit3/format';
import type { Area } from '@fit3/render';

import { sameProject } from '@/lib/edit';
import { addAssets, folderReader } from '@/lib/folder';
import { boxSize } from '@/lib/layers';
import { pngFile } from '@/lib/png';
import type { Resampling } from '@/lib/resample';
import {
  canResize,
  renamedPictures,
  selectionBox,
  tryResize,
  withFont,
  type Resize,
  type TextFont,
} from '@/lib/resize';
import { fetchStock } from '@/lib/stock';
import type { ViewerState } from '@/lib/viewer-store';

import { listShown, listShownIn, moveSelected } from './editing';
import { viewer } from './viewer';

type Boxes = readonly (Area | null)[];

/** Whether the selection of `state` can be resized: one element or one group of a project folder. */
export function canResizeIn(state: ViewerState): boolean {
  const { loaded, view } = state;
  const elements = loaded?.project?.[listShownIn(state)];
  return (
    loaded?.source.kind === 'project' &&
    elements !== undefined &&
    canResize(elements, view.selected)
  );
}

/** Starts resizing the selection drawn in `boxes` by a handle, when it can be resized. */
export function startTransform(boxes: Boxes): void {
  const s = viewer.getState();
  const from = selectionBox(boxes, s.view.selected);
  if (from && canResizeIn(s) && !s.view.transform) s.setView({ transform: { from, to: from } });
}

/** Previews the selection resized to `to`. */
export function transformTo(to: Area): void {
  const { view, setView } = viewer.getState();
  if (view.transform) setView({ transform: { ...view.transform, to } });
}

/** Drops the resize being dragged: the selection stays as it was. */
export const cancelTransform = () => viewer.getState().setView({ transform: undefined });

let committing = false;

/** Commits the resize being dragged as one edit, resampling the pictures now. */
export async function commitTransform(boxes: Boxes): Promise<void> {
  const { transform } = viewer.getState().view;
  if (!transform || committing) return;
  committing = true;
  try {
    await resizeSelected(boxes, transform);
  } finally {
    committing = false;
    cancelTransform();
  }
}

const FACE_BEHIND = 'the face is catching up with the last edit, try again';
const FACE_CHANGED = 'the face changed, try again';

const sameSize = ({ from, to }: Resize) => {
  const before = boxSize(from);
  const after = boxSize(to);
  return before.width === after.width && before.height === after.height;
};

/**
 * Resizes the selection drawn in `boxes` by `resize`, as one edit: a move when only its place
 * changes. New pictures are written beside the old ones, which undo still points at; a resize the
 * band would refuse is reported instead, and nothing is written.
 */
export async function resizeSelected(boxes: Boxes, resize: Resize): Promise<void> {
  if (sameSize(resize)) {
    moveSelected({ dx: resize.to.x1 - resize.from.x1, dy: resize.to.y1 - resize.from.y1 });
    return;
  }
  const s = viewer.getState();
  const { loaded, request, fail } = s;
  const project = loaded?.project;
  if (loaded?.source.kind !== 'project' || !project || !canResizeIn(s)) return;
  if (loaded.faceBehind) {
    fail(request, [FACE_BEHIND]);
    return;
  }
  const list = listShown();
  const indices = s.view.selected;
  const { handle } = loaded.source;
  const trial = await tryResize(
    { project, face: loaded.face },
    {
      list,
      indices,
      boxes,
      resize,
      resampling: s.view.resampling,
      read: folderReader(handle),
      fetchStock,
    }
  );
  if (!trial.ok) {
    fail(
      request,
      trial.problems.map((problem) => `resizing: ${problem}`)
    );
    return;
  }
  const files = await Promise.all(
    [...trial.pictures].map(([name, picture]) => pngFile(name, picture))
  );
  const copied = await addAssets(handle, files).catch((e: unknown) => errorMessage(e));
  if (typeof copied === 'string') {
    fail(request, [`the resized pictures could not be written: ${copied}`]);
    return;
  }
  const renames = new Map(copied.map(({ file, name }) => [file.name, name]));
  const rename = (path: string) => renames.get(path) ?? path;
  let resized = false;
  viewer.getState().edit((revision) => {
    if (!sameProject(revision.project, project)) return revision;
    resized = true;
    const elements = trial.revision.project[list].map((element, index) =>
      indices.includes(index) ? renamedPictures(element, rename) : element
    );
    return { project: { ...trial.revision.project, [list]: elements }, face: trial.revision.face };
  });
  if (!resized) fail(request, [FACE_CHANGED]);
}

/** Sets the font of the selected text element. */
export function setSelectedFont(font: TextFont): void {
  const { view, edit } = viewer.getState();
  const [index] = view.selected;
  if (index !== undefined && view.selected.length === 1)
    edit((revision) => withFont(revision, listShown(), index, font));
}

export const setResampling = (resampling: Resampling) => viewer.getState().setView({ resampling });
