/**
 * Trying a gallery style on the face on screen before adding it: the face's widgets are kept byte for
 * byte and the style's elements are appended, then the whole is compiled as `bun fit3 build` would,
 * with the band's limits (one animation, picture memory under 800 KiB, the validator's errors). What
 * the compiler refuses is why the style cannot be added; what it makes is the face to show.
 *
 * @module
 */

import {
  aod,
  errorMessage,
  serialize,
  styles,
  WidgetType,
  type Face,
  type Widget,
} from '@fit3/format';
import { compile, CompileError, type Element, type Project } from '@fit3/project';

import type { Revision } from './edit.ts';
import type { WidgetStyle } from './widget-style.ts';

/**
 * A style compiled onto the face of revision `base`: the face it makes and where its elements
 * landed, or why it cannot.
 */
export type Trial =
  | {
      readonly ok: true;
      readonly base: Revision;
      readonly face: Face;
      readonly added: readonly number[];
    }
  | { readonly ok: false; readonly problems: readonly string[] };

/** A trial that went through. */
export type AddableTrial = Extract<Trial, { ok: true }>;

/** A trial that did not, and why. */
export type RefusedTrial = Extract<Trial, { ok: false }>;

const keptWidgets = (widgets: readonly Widget[]): Element[] =>
  widgets.map((widget, reuse) => ({
    kind: 'keep',
    id: `#kept ${reuse}`,
    reuse,
    type: WidgetType[widget.type] ?? `Type${widget.type}`,
  }));

function faceProjectWith(project: Project, face: Face, added: readonly Element[]): Project {
  const { preview: _drawnByTheCompiler, ...rest } = project;
  return {
    ...rest,
    style: [...keptWidgets(styles(face)[0]?.widgets ?? []), ...added],
    aod: keptWidgets(aod(face)?.widgets ?? []),
  };
}

function pictureOf(style: WidgetStyle, path: string) {
  const picture = style.pictures.get(path);
  if (!picture) throw new Error(`${style.name} has no picture ${path}`);
  return picture;
}

const FACE_BEHIND = 'the face is catching up with the last edit, try again';

/**
 * `style` compiled on top of the face of `revision`; refused while the face has not caught up with
 * the project, since its widgets would then not match the project's elements.
 */
export function tryStyle(revision: Revision, style: WidgetStyle): Trial {
  if (revision.faceBehind) return { ok: false, problems: [FACE_BEHIND] };
  const { project, face } = revision;
  const kept = styles(face)[0]?.widgets.length ?? 0;
  try {
    const out = compile(
      faceProjectWith(project, face, style.elements),
      (path) => pictureOf(style, path),
      serialize(face),
      { uncut: true }
    );
    const added = style.elements.map((_, i) => kept + i);
    return { ok: true, base: revision, face: out.face, added };
  } catch (e) {
    return { ok: false, problems: e instanceof CompileError ? e.problems : [errorMessage(e)] };
  }
}
