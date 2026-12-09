// parse() and serialize() for the whole container (§2–§7).
import { crc16 } from './crc16.ts';
import { FormatError, errorMessage } from './errors.ts';
import type {
  Entry,
  Face,
  FontBindingEntry,
  LocaleTableEntry,
  Raster,
  SettingEntry,
  StyleEntry,
} from './model.ts';
import { readWidget, view, writeWidget } from './widgets.ts';

/** Container header bytes (§2.1). */
export const HEADER = 32;
/** Bytes per directory record: 64-byte path, offset, size, CRC-16 (§2.2). */
export const DIR_RECORD = 74;
const STRUCT_MAGIC = 0x12345678;

export { view };

/** NUL-terminated string from a fixed-size slot. */
function cString(b: Uint8Array): string {
  const end = b.indexOf(0);
  return new TextDecoder().decode(end < 0 ? b : b.subarray(0, end));
}

function putCString(out: Uint8Array, off: number, size: number, s: string): void {
  const bytes = new TextEncoder().encode(s);
  if (bytes.length >= size) throw new FormatError(`"${s}" does not fit in ${size} bytes`);
  out.fill(0, off, off + size);
  out.set(bytes, off);
}

/** Bytes of palette + pixels for a raster header. */
export function pixelBytes(width: number, height: number, format: number): number {
  switch (format) {
    case 0x82:
      return width * height * 2;
    case 0x80:
      return width * height * 3;
    case 0x88:
      return 1024 + width * height;
    default:
      throw new FormatError(`unknown image format 0x${format.toString(16)}`);
  }
}

/** Byte length of a raster record: 12-byte header + data_size. */
export const rasterSize = (r: Raster) => 12 + r.data.length + r.trailer.length;

function readRasters(b: Uint8Array): Raster[] {
  const v = view(b);
  const out: Raster[] = [];
  for (let off = 0; off < b.length;) {
    if (off + 12 > b.length) throw new FormatError(`truncated image header at ${off}`);
    const width = v.getUint16(off, true);
    const height = v.getUint16(off + 2, true);
    const format = v.getUint16(off + 4, true);
    const dataSize = v.getUint32(off + 8, true);
    const px = pixelBytes(width, height, format);
    const end = off + 12 + dataSize;
    if (dataSize < px || end > b.length) throw new FormatError(`bad image record at ${off}`);
    out.push({
      width,
      height,
      format,
      reserved: v.getUint16(off + 6, true),
      data: b.slice(off + 12, off + 12 + px),
      trailer: b.slice(off + 12 + px, end),
    });
    off = end;
  }
  return out;
}

function writeRasters(rasters: Raster[]): Uint8Array {
  const out = new Uint8Array(rasters.reduce((s, r) => s + rasterSize(r), 0));
  const v = view(out);
  let off = 0;
  for (const r of rasters) {
    if (r.data.length !== pixelBytes(r.width, r.height, r.format)) {
      throw new FormatError(`${r.width}x${r.height} image holds ${r.data.length} data bytes`);
    }
    v.setUint16(off, r.width, true);
    v.setUint16(off + 2, r.height, true);
    v.setUint16(off + 4, r.format, true);
    v.setUint16(off + 6, r.reserved, true);
    v.setUint32(off + 8, r.data.length + r.trailer.length, true);
    out.set(r.data, off + 12);
    out.set(r.trailer, off + 12 + r.data.length);
    off += rasterSize(r);
  }
  return out;
}

function readStyle(path: string, b: Uint8Array): StyleEntry {
  const v = view(b);
  if (b.length < 24 || v.getUint32(0, true) !== STRUCT_MAGIC) {
    throw new FormatError('bad style magic');
  }
  const count = v.getUint32(4, true);
  const widgetBytes = v.getUint32(8, true);
  const imageBytes = v.getUint32(12, true);
  const fontWord = v.getUint32(16, true);
  const imgOff = v.getUint32(20, true);
  if (imgOff !== 24 + widgetBytes || imgOff + imageBytes !== b.length) {
    throw new FormatError('style section sizes disagree with the entry size');
  }
  const images = readRasters(b.subarray(imgOff));
  const starts = new Map<number, number>();
  images.reduce((off, r, i) => (starts.set(off, i), off + rasterSize(r)), 0);
  const toIndex = (ptr: number) => {
    const i = starts.get(ptr);
    if (i === undefined) throw new FormatError(`pointer ${ptr} names no image`);
    return i;
  };
  const widgets = [];
  for (let off = 24; off < imgOff;) {
    const size = v.getUint16(off + 0x0c, true);
    if (size < 0x0e || off + size > imgOff) throw new FormatError(`bad record size at ${off}`);
    try {
      widgets.push(readWidget(b.subarray(off, off + size), toIndex));
    } catch (e) {
      throw new FormatError(`widget ${widgets.length}: ${errorMessage(e)}`);
    }
    off += size;
  }
  if (widgets.length !== count) {
    throw new FormatError(`header says ${count} widgets, table holds ${widgets.length}`);
  }
  return {
    kind: 'style',
    path,
    fontCount: (fontWord >>> 8) & 0xff,
    fontWordRest: fontWord & 0xffff00ff,
    widgets,
    images,
  };
}

function writeStyle(s: StyleEntry): Uint8Array {
  const offsets: number[] = [];
  s.images.reduce((off, r) => (offsets.push(off), off + rasterSize(r)), 0);
  const toPtr = (i: number) => {
    const off = offsets[i];
    if (off === undefined) throw new FormatError(`${s.path}: image ${i} does not exist`);
    return off;
  };
  const records = s.widgets.map((w) => writeWidget(w, toPtr));
  const widgetBytes = records.reduce((n, r) => n + r.length, 0);
  const images = writeRasters(s.images);
  const out = new Uint8Array(24 + widgetBytes + images.length);
  const v = view(out);
  v.setUint32(0, STRUCT_MAGIC, true);
  v.setUint32(4, records.length, true);
  v.setUint32(8, widgetBytes, true);
  v.setUint32(12, images.length, true);
  v.setUint32(16, (s.fontWordRest | ((s.fontCount & 0xff) << 8)) >>> 0, true);
  v.setUint32(20, 24 + widgetBytes, true);
  let off = 24;
  for (const r of records) {
    out.set(r, off);
    off += r.length;
  }
  out.set(images, off);
  return out;
}

function readSetting(path: string, b: Uint8Array): SettingEntry {
  if (b.length !== 256) throw new FormatError(`setting.bin is ${b.length} bytes, not 256`);
  const v = view(b);
  return {
    kind: 'setting',
    path,
    faceId: cString(b.subarray(0x10, 0x20)),
    faceVersion: v.getInt32(0x30, true),
    styleCount: b[0x34]!,
    defaultStyle: b[0x35]!,
    raw: b.slice(),
  };
}

function writeSetting(s: SettingEntry): Uint8Array {
  const out = s.raw.slice();
  putCString(out, 0x10, 16, s.faceId);
  view(out).setInt32(0x30, s.faceVersion, true);
  out[0x34] = s.styleCount;
  out[0x35] = s.defaultStyle;
  return out;
}

function readFontBinding(path: string, b: Uint8Array): FontBindingEntry {
  return {
    kind: 'fontBinding',
    path,
    selector: b[1]!,
    role: cString(b.subarray(0x48, 0x58)),
    pixelSize: view(b).getUint32(0x58, true),
    raw: b.slice(),
  };
}

function writeFontBinding(f: FontBindingEntry): Uint8Array {
  const out = f.raw.slice();
  out[1] = f.selector;
  putCString(out, 0x48, 16, f.role);
  view(out).setUint32(0x58, f.pixelSize, true);
  return out;
}

function readLocaleTable(path: string, b: Uint8Array): LocaleTableEntry {
  const v = view(b);
  const n = v.getUint32(8, true);
  const items: string[] = [];
  let expected = 0x18 + 8 * n;
  for (let i = 0; i < n; i++) {
    const len = v.getUint32(0x18 + 8 * i, true);
    const off = v.getUint32(0x1c + 8 * i, true);
    if (off !== expected) throw new FormatError(`dictionary item ${i} is not contiguous`);
    items.push(new TextDecoder().decode(b.subarray(off, off + len)));
    expected = off + len;
  }
  if (expected !== b.length) throw new FormatError('dictionary does not end at the entry end');
  return { kind: 'localeTable', path, header: b.slice(0, 0x18), items };
}

function writeLocaleTable(t: LocaleTableEntry): Uint8Array {
  const strings = t.items.map((s) => new TextEncoder().encode(s));
  const head = 0x18 + 8 * strings.length;
  const out = new Uint8Array(head + strings.reduce((n, s) => n + s.length, 0));
  const v = view(out);
  out.set(t.header.subarray(0, 0x18));
  v.setUint32(8, strings.length, true);
  let off = head;
  strings.forEach((s, i) => {
    v.setUint32(0x18 + 8 * i, s.length, true);
    v.setUint32(0x1c + 8 * i, off, true);
    out.set(s, off);
    off += s.length;
  });
  return out;
}

/** The part of a path after the last "/". */
export const entryName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

function readEntry(path: string, b: Uint8Array): Entry {
  const name = entryName(path);
  if (name === 'setting.bin') return readSetting(path, b);
  if (name === 'preview.bin') return { kind: 'preview', path, frames: readRasters(b) };
  if (name === 'aod.bin' || /^style\d+\.bin$/.test(name)) return readStyle(path, b);
  if (/^font_\d+\.bin$/.test(name) && b.length === 92) return readFontBinding(path, b);
  if (/^font_.+\.bin$/.test(name)) return readLocaleTable(path, b);
  return { kind: 'raw', path, bytes: b.slice() };
}

export function serializeEntry(e: Entry): Uint8Array {
  switch (e.kind) {
    case 'style':
      return writeStyle(e);
    case 'setting':
      return writeSetting(e);
    case 'preview':
      return writeRasters(e.frames);
    case 'fontBinding':
      return writeFontBinding(e);
    case 'localeTable':
      return writeLocaleTable(e);
    default:
      return e.bytes;
  }
}

/** Parse a container. Throws FormatError on anything it cannot model. CRCs are not checked here; see validate(). */
export function parse(bytes: Uint8Array): Face {
  const v = view(bytes);
  if (bytes.length < HEADER || new TextDecoder().decode(bytes.subarray(0, 4)) !== 'oppo') {
    throw new FormatError('not a Fit3 container (magic "oppo" missing)');
  }
  const count = v.getUint32(0x0c, true);
  if (HEADER + DIR_RECORD * count > bytes.length) throw new FormatError('directory runs past EOF');
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    const d = HEADER + DIR_RECORD * i;
    const path = cString(bytes.subarray(d, d + 64));
    const off = v.getUint32(d + 64, true);
    const size = v.getUint32(d + 68, true);
    if (off + size > bytes.length) throw new FormatError(`${path}: payload runs past EOF`);
    try {
      entries.push(readEntry(path, bytes.subarray(off, off + size)));
    } catch (e) {
      throw new FormatError(`${path}: ${errorMessage(e)}`);
    }
  }
  return { version: v.getUint32(4, true), headerReserved: bytes.slice(0x12, 0x20), entries };
}

/** Encode a face: canonical packing in directory order, entry CRCs, then the header CRC. */
export function serialize(face: Face): Uint8Array {
  const payloads = face.entries.map(serializeEntry);
  const dirEnd = HEADER + DIR_RECORD * payloads.length;
  const out = new Uint8Array(dirEnd + payloads.reduce((n, p) => n + p.length, 0));
  const v = view(out);
  out.set(new TextEncoder().encode('oppo'));
  v.setUint32(4, face.version, true);
  v.setUint32(8, out.length - HEADER, true);
  v.setUint32(0x0c, payloads.length, true);
  out.set(face.headerReserved.subarray(0, 14), 0x12);
  let off = dirEnd;
  payloads.forEach((p, i) => {
    const d = HEADER + DIR_RECORD * i;
    putCString(out, d, 64, face.entries[i]!.path);
    v.setUint32(d + 64, off, true);
    v.setUint32(d + 68, p.length, true);
    v.setUint16(d + 72, crc16(p), true);
    out.set(p, off);
    off += p.length;
  });
  v.setUint16(0x10, crc16(out, HEADER), true);
  return out;
}
