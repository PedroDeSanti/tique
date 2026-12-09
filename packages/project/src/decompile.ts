// .bin → face.json + assets. Every widget becomes an element that reuses itself, so compiling the
// result onto the same bytes as skeleton gives the same face back. What does not round-trip
// semantically is listed in ../README.md ("Decompile").
import {
  aod,
  FormatError,
  dataSourceName,
  decodeRaster,
  entryName,
  parse,
  setting,
  styles,
  WidgetType,
  widgetImages,
  type FontBindingEntry,
  type PreviewEntry,
  type RgbaImage,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import {
  formatColor,
  SCHEMA_VERSION,
  type Align,
  type Element,
  type Project,
  type Source,
} from './schema.ts';

export interface DecompileOptions {
  /** What face.json names as skeleton: the stock id these bytes are, or a .bin path holding them. */
  skeleton: number | string;
  /** Default: the face's own id if it is in 201–250, else 201. */
  faceId?: number;
  /** Default: "face <id>". */
  name?: string;
}

export interface Decompiled {
  project: Project;
  /** Asset path (relative to `assets/`) → pixels. */
  assets: Map<string, RgbaImage>;
}

const source = (id: number): Source => {
  const name = dataSourceName(id);
  return name.startsWith('source ') ? id : name;
};

const align = (code: number, target: number): Align =>
  target === 0 && code >= 1 && code <= 3
    ? (['left', 'center', 'right'] as const)[code - 1]!
    : { code, target };

/**
 * Decompile a face's first style and its AOD into a project whose elements all reuse the widgets
 * they came from. Images are exported once per raster, named after the first element using them.
 */
export function decompile(bytes: Uint8Array, options: DecompileOptions): Decompiled {
  const face = parse(bytes);
  const faceId = Number(setting(face)?.faceId ?? 0);
  const style0 = styles(face)[0];
  const aodStyle = aod(face);
  if (!style0 || !aodStyle)
    throw new FormatError(`not a face: it has no ${style0 ? 'aod.bin' : 'style0.bin'}`);
  const assets = new Map<string, RgbaImage>();
  const bindings = new Map(
    face.entries
      .filter((e): e is FontBindingEntry => e.kind === 'fontBinding')
      .map((e) => [Number(/font_(\d+)\.bin$/.exec(entryName(e.path))?.[1]), e] as const)
  );

  const list = (scope: 'style' | 'aod', style: StyleEntry): Element[] => {
    const named = new Map<number, string>(); // raster index → asset path
    const exported = (w: Widget, id: string): string[] =>
      widgetImages(w).map((ref, i, all) => {
        let path = named.get(ref);
        if (!path) {
          path =
            all.length === 1
              ? `${scope}/${id}.png`
              : `${scope}/${id}/${String(i).padStart(3, '0')}.png`;
          named.set(ref, path);
          assets.set(path, decodeRaster(style.images[ref]!));
        }
        return path;
      });
    return style.widgets.map((w, reuse): Element => {
      const type = WidgetType[w.type] ?? `Type${w.type}`;
      const id = `w${String(reuse).padStart(2, '0')}-${type.toLowerCase()}${'source' in w && w.source ? `-${dataSourceName(w.source).replace(/ /g, '')}` : ''}`;
      switch (w.type) {
        case WidgetType.Static:
          return {
            kind: 'image',
            id,
            reuse,
            x: w.x,
            y: w.y,
            image: exported(w, id)[0]!,
            align: align(w.alignCode, w.alignTarget),
            ...(w.interaction ? { interaction: w.interaction } : {}),
            ...(w.source ? { source: source(w.source) } : {}),
          };
        case WidgetType.Sprite: {
          const images = exported(w, id);
          const digit =
            images.length <= 10 && /Tens|Units|Hundreds|Thousands/.test(dataSourceName(w.source));
          return {
            kind: digit ? 'digit' : 'sprite',
            id,
            reuse,
            source: source(w.source),
            x: w.x,
            y: w.y,
            images,
          };
        }
        case WidgetType.Animation:
          return {
            kind: 'animation',
            id,
            reuse,
            x: w.x,
            y: w.y,
            images: exported(w, id),
            // A whole fps when it gives back the same period (83 ms → 12), else the exact ratio.
            fps:
              Math.round(1000 / Math.round(1000 / w.periodMs)) === w.periodMs
                ? Math.round(1000 / w.periodMs)
                : 1000 / w.periodMs,
          };
        case WidgetType.Pair: {
          const b = bindings.get(w.font);
          const ambiguous =
            [...bindings.values()].filter(
              (x) => x.selector === b?.selector && x.pixelSize === b?.pixelSize
            ).length > 1;
          return {
            kind: 'text',
            id,
            reuse,
            source: source(w.source),
            x: w.x,
            y: w.y,
            width: w.width,
            height: w.height,
            // A font index past the bindings keeps its number as selector 255 so compile flags it.
            font: b
              ? {
                  selector: b.selector,
                  size: b.pixelSize,
                  ...(ambiguous ? { binding: w.font } : {}),
                }
              : { selector: 255, size: 1, binding: w.font },
            color: formatColor(w.color),
            align: align(w.alignCode, w.alignTarget),
            numberFormat: w.numberFormat,
            ...(w.dictionaryBase === 0xffff ? {} : { dictionary: w.dictionaryBase }),
          };
        }
        case WidgetType.Rule:
          return {
            kind: 'rule',
            id,
            reuse,
            source: source(w.source),
            x: w.x1,
            y: w.y1,
            x2: w.x2,
            y2: w.y2,
            thickness: w.thickness,
            color: formatColor(w.color),
            rounded: w.rounded === 0 || w.rounded === 1 ? w.rounded === 1 : w.rounded,
          };
        default:
          return { kind: 'keep', id, reuse, type };
      }
    });
  };

  const project: Project = {
    format: 'fit3-face',
    version: SCHEMA_VERSION,
    name: options.name ?? `face ${faceId}`,
    faceId: options.faceId ?? (faceId >= 201 && faceId <= 250 ? faceId : 201),
    skeleton: options.skeleton,
    style: list('style', style0),
    aod: list('aod', aodStyle),
  };
  const preview = face.entries.find((e): e is PreviewEntry => e.kind === 'preview')?.frames[0];
  if (preview) {
    project.preview = 'preview.png';
    assets.set('preview.png', decodeRaster(preview));
  }
  return { project, assets };
}
