/**
 * The resizes the viewer's controls make, through the store: the selection box's handles on the
 * canvas, and the inspector's size fields, font and resampling.
 *
 * @module
 */

import { originalsOf, picturesOf, withPicturesOf } from '@fit3/project';
import type { Area } from '@fit3/render';

import { withFont, type Revision } from '@/lib/edit';
import { folderReader } from '@/lib/folder';
import { tryRevision } from '@/lib/project';
import { boxSize } from '@/lib/layers';
import type { Resampling } from '@/lib/resample';
import { canResize, selectionBox, tryResize, type Resize, type TextFont } from '@/lib/resize';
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

/** Whether the selection of `state` is one text, which grows only by whole fonts, keeping its shape. */
export function resizesAsText(state: ViewerState): boolean {
  const [index, ...others] = state.view.selected;
  const element =
    index === undefined ? undefined : state.loaded?.project?.[listShownIn(state)][index];
  return others.length === 0 && element?.kind === 'text';
}

/** Starts resizing the selection drawn in `boxes` by a handle, when it can be resized. */
export function startTransform(boxes: Boxes): void {
  const s = viewer.getState();
  const from = selectionBox(boxes, s.view.selected);
  if (from && canResizeIn(s) && !s.view.transform)
    s.setView({ transform: { from, to: from, boxes, committing: false } });
}

/** Previews the selection resized to `to`, until the resize is being committed. */
export function transformTo(to: Area): void {
  const { view, setView } = viewer.getState();
  if (view.transform && !view.transform.committing)
    setView({ transform: { ...view.transform, to } });
}

/** Whether a resize is being dragged or committed, so no other gesture starts until it is done. */
export const isResizing = () => viewer.getState().view.transform !== undefined;

/** Drops the resize being dragged: the selection stays as it was. */
export const cancelTransform = () => viewer.getState().setView({ transform: undefined });

/** Commits the resize being dragged as one edit, resampling the pictures now. */
export async function commitTransform(): Promise<void> {
  const { view, setView } = viewer.getState();
  const { transform } = view;
  if (!transform || transform.committing) return;
  setView({ transform: { ...transform, committing: true } });
  await resizeSelected(transform.boxes, transform);
  cancelTransform();
}

const FACE_BEHIND = 'the face is catching up with the last edit, try again';

const sameSize = ({ from, to }: Resize) => {
  const before = boxSize(from);
  const after = boxSize(to);
  return before.width === after.width && before.height === after.height;
};

/** Says that the elements named `names` were not resized and why, leaving the face as it was. */
function refuseResizing(names: readonly string[], problems: readonly string[]): void {
  viewer
    .getState()
    .notify([`${names.join(', ')} not resized, the face is unchanged:`, ...problems]);
}

/**
 * Resizes the selection drawn in `boxes` by `resize`, as one edit: a move when only its place
 * changes. New pictures are written beside the old ones, which undo still points at; a resize the
 * band would refuse is reported in a plain notice instead, and nothing is written.
 */
export async function resizeSelected(boxes: Boxes, resize: Resize): Promise<void> {
  if (sameSize(resize)) {
    moveSelected({ dx: resize.to.x1 - resize.from.x1, dy: resize.to.y1 - resize.from.y1 });
    return;
  }
  const s = viewer.getState();
  const { loaded } = s;
  const project = loaded?.project;
  if (loaded?.source.kind !== 'project' || !project || !canResizeIn(s)) return;
  const list = listShown();
  const indices = s.view.selected;
  const names = indices.flatMap((index) => project[list][index]?.id ?? []);
  if (loaded.faceBehind) {
    refuseResizing(names, [FACE_BEHIND]);
    return;
  }
  const trial = await tryResize(
    { project, face: loaded.face },
    {
      list,
      indices,
      boxes,
      resize,
      resampling: s.view.resampling,
      read: folderReader(loaded.source.handle),
      fetchStock,
    }
  );
  const renamedIn = (revision: Revision, rename: (path: string) => string): Revision => {
    const elements = revision.project[list].map((element, index) =>
      indices.includes(index)
        ? withPicturesOf(element, picturesOf(element).map(rename), originalsOf(element))
        : element
    );
    return { ...revision, project: { ...revision.project, [list]: elements } };
  };
  const problems = trial.ok
    ? await s.commitTrial(project, trial.pictures, (rename) => renamedIn(trial.revision, rename))
    : trial.problems;
  if (problems.length > 0) refuseResizing(names, problems);
}

/**
 * Gives the selected text `font`, as one edit once it compiles; a font the band would refuse (more
 * fonts than a face may bind) is reported in a plain notice instead, and nothing changes.
 */
export async function setSelectedFont(font: TextFont): Promise<void> {
  const s = viewer.getState();
  const { loaded } = s;
  const project = loaded?.project;
  const [index] = s.view.selected;
  if (loaded?.source.kind !== 'project' || !project) return;
  if (index === undefined || s.view.selected.length !== 1) return;
  const list = listShown();
  const name = project[list][index]?.id ?? 'the text';
  const refuse = (problems: readonly string[]) =>
    s.notify([`${name} keeps its font, the face is unchanged:`, ...problems]);
  if (loaded.faceBehind) {
    refuse([FACE_BEHIND]);
    return;
  }
  const revision = withFont({ project, face: loaded.face }, list, index, font);
  const trial = await tryRevision(
    folderReader(loaded.source.handle),
    fetchStock,
    revision.project,
    new Map()
  );
  const problems = trial.ok
    ? await s.commitTrial(project, new Map(), () => trial.revision)
    : trial.problems;
  if (problems.length > 0) refuse(problems);
}

export const setResampling = (resampling: Resampling) => viewer.getState().setView({ resampling });
