// Editing helpers. The usual custom face: take a stock skeleton, swap its images, renumber it.
import { entryName } from './container.ts';
import { FormatError } from './errors.ts';
import { encodeRaster, type RgbaImage } from './image.ts';
import {
  WidgetType,
  type Face,
  type ImageFormat,
  type SettingEntry,
  type StyleEntry,
} from './model.ts';

/** Selectable styles in container order (style0..N). */
export const styles = (face: Face): StyleEntry[] =>
  face.entries.filter(
    (e): e is StyleEntry => e.kind === 'style' && entryName(e.path) !== 'aod.bin'
  );

/** The always-on-display style. */
export const aod = (face: Face): StyleEntry | undefined =>
  face.entries.find((e): e is StyleEntry => e.kind === 'style' && entryName(e.path) === 'aod.bin');

export const setting = (face: Face): SettingEntry | undefined =>
  face.entries.find((e): e is SettingEntry => e.kind === 'setting');

/**
 * Replace image `index` of a style with new pixels of any size. Keeps the old format unless
 * `format` is given. Widgets point at images by index, so serialize() recomputes every
 * offset and size. Hand pivots are scaled with the image so the rotation centre stays put
 * relative to the artwork.
 */
export function replaceImage(
  style: StyleEntry,
  index: number,
  image: RgbaImage,
  format?: ImageFormat
): void {
  const old = style.images[index];
  if (!old) throw new FormatError(`${style.path} has no image ${index}`);
  style.images[index] = encodeRaster(image, format ?? old.format);
  for (const w of style.widgets) {
    if (w.type === WidgetType.Hand && w.image === index) {
      w.pivotX = Math.round((w.pivotX * image.width) / old.width);
      w.pivotY = Math.round((w.pivotY * image.height) / old.height);
    }
  }
}

/** Renumber a face (§11): every path and setting.bin. Name slots are left alone, as on hardware. */
export function setFaceId(face: Face, id: number): void {
  if (!Number.isInteger(id) || id < 1 || id > 255)
    throw new FormatError(`face ID ${id} not in 1–255`);
  const five = String(id).padStart(5, '0');
  for (const e of face.entries) {
    e.path = e.path.replace(/SM-R390_\d{5}_256x402/, `SM-R390_${five}_256x402`);
    if (e.kind === 'setting') e.faceId = five;
  }
}
