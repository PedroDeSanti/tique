// Widget record layouts (§8). One table drives both reading and writing.
import { FormatError } from './errors.ts';
import { WidgetType, type CompPart, type Widget } from './model.ts';

type Kind = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'ptr';

type WidgetOf<T extends Widget['type']> = Extract<Widget, { type: T }>;

/** `W`'s numeric fields that sit at a type-specific offset (the 16-byte record head is shared). */
type FieldName<W> = Exclude<
  { [K in keyof W]-?: W[K] extends number ? K : never }[keyof W],
  'type' | 'source' | 'globalIndex'
> &
  string;

type Field<W> = readonly [name: FieldName<W>, offset: number, kind: Kind];

interface Layout<W> {
  /** Exact size, or the size before the pointer table. */
  size: number;
  fields: readonly Field<W>[];
  /** Frame-pointer table: u8 count at `count`, u32 pointers from `size`. */
  tableCount?: number;
  /**
   * [primary, copy] pairs the firmware keeps equal (copy unread). The copy follows the primary only
   * where the original record had them equal: some vendor copies differ.
   */
  copies?: readonly (readonly [number, number, Kind])[];
}

const XY: readonly Field<{ x: number; y: number }>[] = [
  ['x', 0x18, 'i16'],
  ['y', 0x1a, 'i16'],
];
const BOX: readonly Field<{ x: number; y: number; width: number; height: number }>[] = [
  ...XY,
  ['width', 0x1c, 'i16'],
  ['height', 0x1e, 'i16'],
];
const INERT = { size: 0x10, fields: [] };

/** Each widget type's record layout, its field names checked against the model. */
export const LAYOUTS: { [T in Widget['type']]: Layout<WidgetOf<T>> } = {
  1: {
    size: 40,
    fields: [
      ...XY,
      ['alignCode', 0x1c, 'u16'],
      ['alignTarget', 0x1e, 'u16'],
      ['image', 0x20, 'ptr'],
      ['interaction', 0x24, 'u32'],
    ],
  },
  2: {
    size: 44,
    fields: [
      ...XY,
      ['alignCode', 0x1c, 'u16'],
      ['alignTarget', 0x1e, 'u16'],
      ['pivotX', 0x20, 'i16'],
      ['pivotY', 0x22, 'i16'],
      ['startAngle', 0x24, 'i16'],
      ['endAngle', 0x26, 'i16'],
      ['image', 0x28, 'ptr'],
    ],
  },
  3: { size: 0x24, fields: XY, tableCount: 0x20 },
  4: {
    size: 0x28,
    fields: [...XY, ['mode', 0x20, 'u32'], ['repeat', 0x25, 'u8'], ['periodMs', 0x26, 'u16']],
    tableCount: 0x24,
  },
  5: {
    size: 56,
    fields: [
      ...BOX,
      ['alignCode', 0x20, 'u16'],
      ['alignTarget', 0x22, 'u16'],
      ['color', 0x24, 'u32'],
      ['font', 0x28, 'u8'],
      ['numberFormat', 0x2a, 'u8'],
      ['dictionaryBase', 0x2c, 'u16'],
    ],
  },
  6: {
    size: 76,
    fields: [
      ...BOX,
      ['startAngle', 0x28, 'i16'],
      ['endAngle', 0x2a, 'i16'],
      ['color', 0x34, 'u32'],
      ['thickness', 0x40, 'u16'],
      ['rounded', 0x44, 'u16'],
    ],
    copies: [
      [0x34, 0x38, 'u32'],
      [0x40, 0x46, 'u16'],
    ],
  },
  7: {
    size: 52,
    fields: [
      ['x1', 0x18, 'i16'],
      ['y1', 0x1a, 'i16'],
      ['x2', 0x1c, 'i16'],
      ['y2', 0x1e, 'i16'],
      ['color', 0x28, 'u32'],
      ['thickness', 0x30, 'u8'],
      ['rounded', 0x32, 'u8'],
    ],
    copies: [[0x28, 0x2c, 'u32']],
  },
  8: INERT,
  9: { size: 0x1c, fields: XY },
  10: INERT,
  11: INERT,
  12: INERT,
  13: {
    size: 100,
    fields: [
      ...BOX,
      ['alignCode', 0x20, 'u16'],
      ['alignTarget', 0x22, 'u16'],
      ['color', 0x58, 'u32'],
      ['rotation', 0x5c, 'u16'],
      ['font', 0x5e, 'u8'],
      ['letterSpacing', 0x60, 'i8'],
      ['order', 0x62, 'u16'],
    ],
  },
  14: INERT,
  15: INERT,
  16: {
    size: 60,
    fields: [
      ...BOX,
      ['thickness', 0x24, 'u16'],
      ['orientation', 0x26, 'u16'],
      ['startAngle', 0x28, 'i16'],
      ['endAngle', 0x2a, 'i16'],
      ['rounded', 0x2c, 'u16'],
      ['image', 0x34, 'ptr'],
    ],
  },
  17: {
    size: 50,
    fields: [
      ...BOX,
      ['min', 0x24, 'i16'],
      ['max', 0x26, 'i16'],
      ['image', 0x2c, 'ptr'],
      ['thickness', 0x30, 'u8'],
      ['rounded', 0x31, 'u8'],
    ],
  },
};

/** A DataView over exactly `b`'s bytes, not the whole buffer it may share. */
export const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

const COMP_PARTS = [0x24, 0x30, 0x3c, 0x48] as const;

function get(v: DataView, off: number, kind: Kind): number {
  switch (kind) {
    case 'u8':
      return v.getUint8(off);
    case 'i8':
      return v.getInt8(off);
    case 'u16':
      return v.getUint16(off, true);
    case 'i16':
      return v.getInt16(off, true);
    default:
      return v.getUint32(off, true);
  }
}

function set(v: DataView, off: number, kind: Kind, value: number): void {
  if (kind === 'u8' || kind === 'i8') v.setUint8(off, value & 0xff);
  else if (kind === 'u16' || kind === 'i16') v.setUint16(off, value & 0xffff, true);
  else v.setUint32(off, value >>> 0, true);
}

type AnyLayout = (typeof LAYOUTS)[Widget['type']];
const LAYOUT_BY_TYPE = new Map<number, AnyLayout>(
  Object.entries(LAYOUTS).map(([type, layout]) => [Number(type), layout])
);

/** True when `w` holds every field its type's layout names, as readWidget builds it. */
const isWidget = (w: Record<string, unknown>): w is Record<string, unknown> & Widget =>
  typeof w.type === 'number' &&
  !!LAYOUT_BY_TYPE.get(w.type)?.fields.every(([name]) => typeof w[name] === 'number');

/** Parse one record. `toIndex` maps an image-section byte offset to an image index. */
export function readWidget(rec: Uint8Array, toIndex: (ptr: number) => number): Widget {
  const v = view(rec);
  const type = v.getUint32(0, true);
  const layout = LAYOUT_BY_TYPE.get(type);
  if (!layout) throw new FormatError(`unknown widget type ${type}`);
  if (rec.length < layout.size) throw new FormatError(`type ${type} record is ${rec.length} bytes`);
  const w: Record<string, unknown> = {
    type,
    source: v.getUint32(4, true),
    globalIndex: v.getUint16(0x0e, true),
    raw: rec.slice(),
  };
  for (const [name, off, kind] of layout.fields) {
    w[name] = kind === 'ptr' ? toIndex(v.getUint32(off, true)) : get(v, off, kind);
  }
  if (layout.tableCount !== undefined) {
    const n = v.getUint8(layout.tableCount);
    if (rec.length !== layout.size + 4 * n) {
      throw new FormatError(`type ${type} record is ${rec.length} bytes for ${n} frames`);
    }
    w.frames = Array.from({ length: n }, (_, i) => toIndex(v.getUint32(layout.size + 4 * i, true)));
  }
  if (type === 13) {
    w.parts = COMP_PARTS.map((b) => ({
      source: v.getUint16(b, true),
      prefix: v.getUint16(b + 2, true),
      suffix: v.getUint16(b + 4, true),
      base: v.getUint16(b + 6, true),
      numeric: v.getUint8(b + 8),
      numberFormat: v.getUint8(b + 9),
    }));
  }
  if (!isWidget(w)) throw new FormatError(`type ${type} record is missing fields`);
  return w;
}

/** Image references a widget holds, in pointer-map order (§8.4). */
export function widgetImages(w: Widget): number[] {
  if ('frames' in w) return w.frames;
  if ('image' in w) return [w.image];
  return [];
}

/** Encode one record. `toPtr` maps an image index to its image-section byte offset. */
export function writeWidget(w: Widget, toPtr: (index: number) => number): Uint8Array {
  const layout = LAYOUT_BY_TYPE.get(w.type);
  if (!layout) throw new FormatError(`unknown widget type ${w.type}`);
  const frames = 'frames' in w ? w.frames : undefined;
  const size = frames ? layout.size + 4 * frames.length : (w.raw?.length ?? layout.size);
  const out = new Uint8Array(size);
  if (w.raw) out.set(w.raw.subarray(0, frames ? layout.size : size));
  const v = view(out);
  v.setUint32(0, w.type, true);
  v.setUint32(4, w.source >>> 0, true);
  v.setUint16(0x0c, size, true);
  v.setUint16(0x0e, w.globalIndex, true);
  for (const [name, off, kind] of layout.fields) {
    const field: unknown = Reflect.get(w, name);
    const value = typeof field === 'number' ? field : 0;
    if (kind === 'ptr') v.setUint32(off, toPtr(value), true);
    else set(v, off, kind, value);
  }
  for (const [primary, copy, kind] of layout.copies ?? []) {
    const old = w.raw ? view(w.raw) : undefined;
    const wasInStep = !old || get(old, primary, kind) === get(old, copy, kind);
    if (wasInStep) set(v, copy, kind, get(v, primary, kind));
  }
  if (frames && layout.tableCount !== undefined) {
    if (frames.length > 255) throw new FormatError(`${frames.length} frames; the table holds 255`);
    v.setUint8(layout.tableCount, frames.length);
    frames.forEach((f, i) => v.setUint32(layout.size + 4 * i, toPtr(f), true));
  }
  if (w.type === WidgetType.Comp) {
    w.parts.forEach((p: CompPart, i) => {
      const b = COMP_PARTS[i]!;
      v.setUint16(b, p.source, true);
      v.setUint16(b + 2, p.prefix, true);
      v.setUint16(b + 4, p.suffix, true);
      v.setUint16(b + 6, p.base, true);
      v.setUint8(b + 8, p.numeric);
      v.setUint8(b + 9, p.numberFormat);
    });
  }
  return out;
}
