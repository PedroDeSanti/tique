// Pre-flight checks (§10–§12). Errors block install; warnings are worth showing.
import { DIR_RECORD, entryName, HEADER, parse, pixelBytes, serialize, view } from './container.ts';
import { crc16 } from './crc16.ts';
import { preview } from './edit.ts';
import { errorMessage } from './errors.ts';
import {
  ImageFormat,
  MAX_CONTAINER_BYTES,
  MIN_CONTAINER_BYTES,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  PICTURE_MEMORY_WARN_BYTES,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  WidgetType,
  type Face,
  type LocaleTableEntry,
  type RuleWidget,
  type SettingEntry,
  type StyleEntry,
} from './model.ts';
import { widgetImages } from './widgets.ts';

export interface Issue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** Entry path the issue is about, if any. */
  path?: string;
}

const PATH_RE = /^\.\/SM-R390_(\d{5})_256x402\/[^/]+$/;
/** The heap pictures live in; exceeding it asserts and boot-loops the watch. */
const PICTURE_HEAP_BYTES = 3 * 1024 * 1024;

/** Σ over widgets of (largest referenced raster data_size + 64): what the watch holds while a style is shown. */
export function pictureMemory(style: StyleEntry): number {
  let total = 0;
  for (const w of style.widgets) {
    const sizes = widgetImages(w).map((i) => {
      const r = style.images[i];
      return r ? r.data.length + r.trailer.length : 0;
    });
    if (sizes.length) total += Math.max(...sizes) + 64;
  }
  return total;
}

/** How a Rule's stroke leaves the panel, per FitFace RuleEdges: 'flat' boot-looped a watch. */
export function ruleCrossing(r: RuleWidget): 'flat' | 'upright' | null {
  const t = r.thickness;
  if (t <= 0) return null;
  const above = t >> 1;
  const below = (t - 1) >> 1;
  if (r.x1 === r.x2 && r.y1 !== r.y2) {
    const out =
      r.x1 - above < 0 ||
      r.x1 + below >= PANEL_WIDTH ||
      Math.min(r.y1, r.y2) < 0 ||
      Math.max(r.y1, r.y2) - 1 >= PANEL_HEIGHT;
    return out ? 'upright' : null;
  }
  if (r.y1 - above >= 0 && r.y1 + below < PANEL_HEIGHT) return null;
  for (let p = 1; p <= 100; p++) {
    const x = r.x1 + Math.trunc(((r.x2 - r.x1) * p) / 100);
    const y = r.y1 + Math.trunc(((r.y2 - r.y1) * p) / 100);
    if (y === r.y1 && x !== r.x1) return 'flat';
  }
  return null;
}

/**
 * §8.3 type 7: a flat stroke crossing the top/bottom edge boot-looped a watch. Conservatively, no
 * endpoint's stroke, at any slope, may leave rows 0–401. Only vendor Rules reused with their
 * geometry unchanged are exempt (the compiler checks that; 00066 and 00089 ship such diagonals).
 */
export const ruleLeavesPanel = (y1: number, y2: number, thickness: number): boolean =>
  Math.min(y1, y2) - (thickness >> 1) < 0 ||
  Math.max(y1, y2) + ((thickness - 1) >> 1) >= PANEL_HEIGHT;

/** Container-level checks that only make sense on raw bytes (CRCs, packing). */
function checkBytes(b: Uint8Array, issues: Issue[]): void {
  const err = (code: string, message: string) => {
    issues.push({ severity: 'error', code, message });
  };
  const v = view(b);
  if (b.length < HEADER) return err('too_small', `file is ${b.length} bytes`);
  if (v.getUint32(8, true) !== b.length - HEADER)
    err('bad_payload_size', `header payload size ≠ file size − ${HEADER}`);
  if (v.getUint16(0x10, true) !== crc16(b, HEADER))
    err('bad_container_crc', 'header CRC-16 mismatch');
  for (let i = 0x12; i < HEADER; i++) {
    if (b[i]) {
      issues.push({
        severity: 'warning',
        code: 'header_reserved',
        message: 'header bytes 0x12..0x1F not zero',
      });
      break;
    }
  }
  const count = v.getUint32(0x0c, true);
  let expected = HEADER + DIR_RECORD * count;
  for (let i = 0; i < count && HEADER + DIR_RECORD * (i + 1) <= b.length; i++) {
    const d = HEADER + DIR_RECORD * i;
    const off = v.getUint32(d + 64, true);
    const size = v.getUint32(d + 68, true);
    const path = new TextDecoder().decode(b.subarray(d, d + 64)).split('\0')[0];
    if (b.subarray(d, d + 64).indexOf(0) < 0)
      err('unterminated_path', `entry ${i} path has no NUL`);
    if (off + size > b.length) {
      err('entry_out_of_bounds', `${path} runs past EOF`);
      continue;
    }
    if (v.getUint16(d + 72, true) !== crc16(b, off, off + size))
      err('bad_entry_crc', `${path}: CRC mismatch`);
    if (off !== expected)
      err('non_canonical_packing', `${path} is not packed right after the previous entry`);
    expected = off + size;
  }
  if (expected !== b.length) err('trailing_bytes', 'bytes after the last entry');
}

/** Validate raw container bytes or a parsed face. */
export function validate(input: Uint8Array | Face): Issue[] {
  const issues: Issue[] = [];
  let face: Face;
  let size: number | undefined;
  if (input instanceof Uint8Array) {
    checkBytes(input, issues);
    try {
      face = parse(input);
    } catch (e) {
      issues.push({ severity: 'error', code: 'parse', message: errorMessage(e) });
      return issues;
    }
    size = input.length;
  } else {
    face = input;
    try {
      size = serialize(face).length;
    } catch (e) {
      issues.push({ severity: 'error', code: 'serialize', message: errorMessage(e) });
    }
  }
  checkFace(face, size, issues);
  return issues;
}

/** `size` is unknown when the face does not serialize. */
function checkFace(face: Face, size: number | undefined, issues: Issue[]): void {
  const add = (severity: Issue['severity'], code: string, message: string, path?: string) =>
    issues.push(
      path === undefined ? { severity, code, message } : { severity, code, message, path }
    );
  const err = (code: string, message: string, path?: string) => add('error', code, message, path);
  const warn = (code: string, message: string, path?: string) =>
    add('warning', code, message, path);

  if (size !== undefined && size > MAX_CONTAINER_BYTES) {
    err(
      'too_large',
      `${size} bytes > 4 MiB: the watch acknowledges it and silently keeps the old face`
    );
  }
  if (size !== undefined && size < MIN_CONTAINER_BYTES)
    err('too_small', `${size} bytes < ${MIN_CONTAINER_BYTES}`);
  if (face.version !== 4) err('bad_version', `container version ${face.version}, must be 4`);

  // Paths and identity (§2.2, §11).
  const ids = new Set<string>();
  for (const e of face.entries) {
    const m = PATH_RE.exec(e.path);
    if (m) ids.add(m[1]!);
    else
      err(
        'bad_path',
        `path "${e.path}" does not match ./SM-R390_<5 digits>_256x402/<name>`,
        e.path
      );
  }
  if (ids.size > 1) err('mixed_face_ids', `paths name several face IDs: ${[...ids].join(', ')}`);
  const names = face.entries.map((e) => entryName(e.path));
  for (const required of ['setting.bin', 'preview.bin', 'aod.bin', 'style0.bin']) {
    const n = names.filter((x) => x === required).length;
    if (n !== 1) err('required_entry', `${required} appears ${n} times, must be exactly once`);
  }
  const styleNums = names.flatMap((n) => /^style(\d+)\.bin$/.exec(n)?.[1] ?? []).map(Number);
  const styleCount = styleNums.length;
  if (styleCount > 10) err('too_many_styles', `${styleCount} styles; the watch takes 1–10`);
  if (styleNums.toSorted((a, b) => a - b).some((n, i) => n !== i)) {
    err('style_numbering', 'styles must be numbered style0.. without gaps');
  }

  const setting = face.entries.find((e): e is SettingEntry => e.kind === 'setting');
  if (setting) {
    const p = setting.path;
    const marker = new TextDecoder().decode(setting.raw.subarray(0, 5));
    const magic = view(setting.raw).getUint32(0x0c, true);
    if (marker !== 'LQ_WF' || magic !== 0x12345678)
      err('setting_marker', 'setting.bin lacks LQ_WF / 0x12345678', p);
    if (!/^\d{5}$/.test(setting.faceId))
      err('face_id_format', `face ID "${setting.faceId}" is not 5 digits`, p);
    const id = Number(setting.faceId);
    if (!(id >= 1 && id <= 255))
      err('face_id_range', `face ID ${id} outside 1–255 (sent as one byte)`, p);
    else if (id < 201 || id > 250) {
      warn(
        'face_id_not_custom',
        `face ID ${id} is outside the custom range 201–250; it replaces any face with that ID`,
        p
      );
    }
    if (ids.size === 1 && !ids.has(setting.faceId))
      err('face_id_mismatch', 'setting.bin face ID ≠ path face ID', p);
    if (setting.styleCount !== styleCount)
      err(
        'style_count',
        `setting says ${setting.styleCount} styles, container has ${styleCount}`,
        p
      );
    if (setting.defaultStyle >= styleCount)
      err('default_style', `default style ${setting.defaultStyle} ≥ style count`, p);
  }

  // Fonts and dictionaries (§4.2, §4.3).
  const bindings = names.flatMap((n) => /^font_(\d+)\.bin$/.exec(n)?.[1] ?? []).map(Number);
  if (bindings.toSorted((a, b) => a - b).some((n, i) => n !== i))
    warn('font_numbering', 'font_N.bin bindings have gaps');
  const tables = face.entries.filter((e): e is LocaleTableEntry => e.kind === 'localeTable');
  const dictSize = tables.length ? Math.min(...tables.map((t) => t.items.length)) : 0;
  for (const t of tables) {
    t.items.forEach((s, i) => {
      const len = new TextEncoder().encode(s).length;
      if (len < 1 || len > 64)
        err('dictionary_item_length', `item ${i} is ${len} bytes; must be 1–64`, t.path);
    });
  }
  const dictRef = (idx: number, what: string, path: string) => {
    if (idx !== 0xffff && idx >= dictSize) {
      warn(
        'dictionary_index',
        `${what} names dictionary item ${idx}, smallest table has ${dictSize}`,
        path
      );
    }
  };

  const thumbs = preview(face);
  if (thumbs) {
    if (thumbs.frames.length !== styleCount) {
      warn(
        'preview_count',
        `${thumbs.frames.length} preview frames for ${styleCount} styles`,
        thumbs.path
      );
    }
    if (
      thumbs.frames.some(
        (f) =>
          f.width !== PREVIEW_WIDTH ||
          f.height !== PREVIEW_HEIGHT ||
          f.format !== ImageFormat.RGB565 ||
          f.trailer.length !== 4
      )
    ) {
      err(
        'preview_frame',
        'preview frames must be exactly 178×280 RGB565 with a 4-byte trailer',
        thumbs.path
      );
    }
  }

  for (const s of face.entries) {
    if (s.kind !== 'style') continue;
    const p = s.path;
    const where = (i: number) => `widget ${i} (type ${s.widgets[i]!.type})`;
    if (!s.widgets.length) warn('empty_style', 'style has no widgets; the watch draws it black', p);
    if (!s.images.length) warn('no_images', 'style has no images', p);
    if (s.fontCount < 1 || s.fontCount > 10)
      warn('font_count', `font count ${s.fontCount} not in 1–10`, p);
    else if (s.fontCount > bindings.length)
      warn('font_count', `style loads ${s.fontCount} bindings, ${bindings.length} exist`, p);

    s.images.forEach((r, i) => {
      if (![ImageFormat.RGB565, ImageFormat.RGB565A, ImageFormat.Indexed8].includes(r.format)) {
        err(
          'image_format',
          `image ${i} has format 0x${r.format.toString(16)}; only 0x80/0x82/0x88 draw`,
          p
        );
        return;
      }
      if (!r.width || !r.height) err('image_size', `image ${i} is ${r.width}×${r.height}`, p);
      else if (r.data.length !== pixelBytes(r.width, r.height, r.format))
        err('image_data', `image ${i} data size wrong`, p);
      if (r.trailer.length !== 4)
        warn('image_trailer', `image ${i} trailer is ${r.trailer.length} bytes, not 4`, p);
    });

    let animations = 0;
    s.widgets.forEach((w, i) => {
      if (w.globalIndex !== i)
        warn('global_index', `${where(i)} has global index ${w.globalIndex}`, p);
      for (const ref of widgetImages(w)) {
        if (!(ref >= 0 && ref < s.images.length))
          err('image_ref', `${where(i)} names missing image ${ref}`, p);
      }
      if ('alignCode' in w && w.alignCode >= 4 && w.alignCode !== 0xffff) {
        warn('align_code', `${where(i)} uses alignment code ${w.alignCode} (unverified)`, p);
      }
      if ('font' in w && w.font >= s.fontCount)
        warn('font_index', `${where(i)} uses font ${w.font} ≥ ${s.fontCount}`, p);
      switch (w.type) {
        case WidgetType.Sprite:
          if (w.frames.length < 1 || w.frames.length > 255)
            err('sprite_frames', `${where(i)} has ${w.frames.length} frames; 1–255`, p);
          break;
        case WidgetType.Animation:
          animations++;
          if (w.frames.length < 1 || w.frames.length > 255) {
            err('animation_frames', `${where(i)} has ${w.frames.length} frames; 1–255`, p);
          }
          if (w.repeat === 0) err('animation_repeat', `${where(i)} repeat is 0`, p);
          if (w.periodMs === 0) err('animation_period', `${where(i)} period is 0 ms`, p);
          break;
        case WidgetType.Pair:
          if (w.source === 116)
            warn(
              'pair_source_116',
              `${where(i)} uses source 116, which adds a firmware overlay`,
              p
            );
          if (w.dictionaryBase !== 0xffff) dictRef(w.dictionaryBase, where(i), p);
          break;
        case WidgetType.Comp:
          for (const part of w.parts) {
            dictRef(part.prefix, where(i), p);
            dictRef(part.suffix, where(i), p);
            if (part.source !== 0xffff) dictRef(part.base, where(i), p);
          }
          if (w.order !== 0) dictRef(w.order, where(i), p);
          break;
        case WidgetType.Arc:
        case WidgetType.ImageArc:
          if (w.thickness === 0) err('arc_thickness', `${where(i)} has thickness 0`, p);
          break;
        case WidgetType.Rule: {
          const c = ruleCrossing(w);
          if (c === 'flat')
            err(
              'rule_edge',
              `${where(i)}: flat line stroke crosses the top/bottom edge (boot-looped a watch)`,
              p
            );
          if (c === 'upright')
            warn('rule_edge', `${where(i)}: upright line crosses a panel edge (untested)`, p);
          break;
        }
        case WidgetType.Complication:
          if (w.source !== 75)
            warn('complication_source', `${where(i)} is type 9 but source ${w.source} ≠ 75`, p);
          break;
        default:
      }
    });
    if (animations > 1)
      warn(
        'animations',
        `${animations} Animations drift apart on the watch; use one per moving picture`,
        p
      );

    const mem = pictureMemory(s);
    if (mem >= PICTURE_HEAP_BYTES)
      err(
        'picture_memory',
        `pictures need ${mem} bytes; the 3 MiB heap overflows and boot-loops`,
        p
      );
    else if (mem > PICTURE_MEMORY_WARN_BYTES) {
      warn(
        'picture_memory',
        `pictures need ${mem} bytes > 800 KiB (vendor max 725,188); risk of boot loop`,
        p
      );
    }
  }
}
