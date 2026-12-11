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

import type { WidgetStyle } from './widget-style.ts';

/** A style compiled onto a face: the face it makes and where its elements landed, or why it cannot. */
export type Trial =
  | { readonly ok: true; readonly face: Face; readonly added: readonly number[] }
  | { readonly ok: false; readonly problems: readonly string[] };

const keptWidgets = (widgets: readonly Widget[]): Element[] =>
  widgets.map((widget, reuse) => ({
    kind: 'keep',
    id: `#kept ${reuse}`,
    reuse,
    type: WidgetType[widget.type] ?? `Type${widget.type}`,
  }));

/** `project` drawing exactly what `face` draws, by keeping every widget of `face`, then `added`. */
function keptWith(project: Project, face: Face, added: readonly Element[]): Project {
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

/** `style` compiled on top of `face`, the face on screen of `project`. */
export function tryStyle(project: Project, face: Face, style: WidgetStyle): Trial {
  const kept = styles(face)[0]?.widgets.length ?? 0;
  try {
    const out = compile(
      keptWith(project, face, style.elements),
      (path) => pictureOf(style, path),
      serialize(face)
    );
    const added = style.elements.map((_, i) => kept + i);
    return { ok: true, face: out.face, added };
  } catch (e) {
    return { ok: false, problems: e instanceof CompileError ? e.problems : [errorMessage(e)] };
  }
}
