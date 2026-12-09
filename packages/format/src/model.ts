// Typed model of a Fit3 container. Spec: research/01-bin-format-spec.md (section numbers below).
// Records that carry fields the spec calls "unread" keep their original bytes in `raw`;
// serialize() writes the typed fields over a copy of `raw`, so unknown bytes survive.

export enum ImageFormat {
  /** 0x0082: u16 LE RGB565, opaque. */
  RGB565 = 0x82,
  /** 0x0080: u16 LE RGB565 then u8 alpha, interleaved (3 B/px). */
  RGB565A = 0x80,
  /** 0x0088: 1024-byte BGRA palette, then one index byte per pixel. */
  Indexed8 = 0x88,
}

/** A raster record (§7). `data` is palette (Indexed8 only) + pixels; `trailer` is normally 4 zero bytes. */
export interface Raster {
  width: number;
  height: number;
  format: ImageFormat;
  /** u16 at +0x06, written 0. */
  reserved: number;
  data: Uint8Array;
  trailer: Uint8Array;
}

/** Index into the owning style's `images`. Widgets store indices; serialize() turns them into byte offsets. */
export type ImageRef = number;

export enum WidgetType {
  Static = 1,
  Hand = 2,
  Sprite = 3,
  Animation = 4,
  Pair = 5,
  Arc = 6,
  Rule = 7,
  Inert8 = 8,
  Complication = 9,
  Inert10 = 10,
  Inert11 = 11,
  Inert12 = 12,
  Comp = 13,
  Inert14 = 14,
  Inert15 = 15,
  ImageArc = 16,
  LineBar = 17,
}

interface Base {
  /** Live-data source (§9); see DataSource. */
  source: number;
  /** u16 at +0x0E; normally the record's position in the table. */
  globalIndex: number;
  /** Original record bytes. Optional for new widgets (zeros are used). */
  raw?: Uint8Array;
}

interface Aligned {
  x: number;
  y: number;
  /** 0/1 top-left, 2 centred, 3 right of the target record; 0xFFFF = panel coordinates. */
  alignCode: number;
  alignTarget: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StaticWidget extends Base, Aligned {
  type: WidgetType.Static;
  image: ImageRef;
  /** 1 = tappable on a fixed firmware route, 0 = passive. */
  interaction: number;
}

export interface HandWidget extends Base, Aligned {
  type: WidgetType.Hand;
  pivotX: number;
  pivotY: number;
  startAngle: number;
  endAngle: number;
  image: ImageRef;
}

export interface SpriteWidget extends Base {
  type: WidgetType.Sprite;
  x: number;
  y: number;
  frames: ImageRef[];
}

export interface AnimationWidget extends Base {
  type: WidgetType.Animation;
  x: number;
  y: number;
  /** Read but overwritten by firmware; write 0. */
  mode: number;
  repeat: number;
  /** Milliseconds per table entry. */
  periodMs: number;
  frames: ImageRef[];
}

export interface PairWidget extends Base, Box {
  type: WidgetType.Pair;
  alignCode: number;
  alignTarget: number;
  /** 0xAARRGGBB */
  color: number;
  font: number;
  /** 0/1 %d, 2..8 %02d..%08d */
  numberFormat: number;
  /** 0xFFFF = numeric; else dictionary item base + value. */
  dictionaryBase: number;
}

export interface ArcWidget extends Base, Box {
  type: WidgetType.Arc;
  startAngle: number;
  endAngle: number;
  color: number;
  thickness: number;
  rounded: number;
}

export interface RuleWidget extends Base {
  type: WidgetType.Rule;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: number;
  thickness: number;
  rounded: number;
}

export interface CompPart {
  /** 0xFFFF disables the dynamic fragment. */
  source: number;
  prefix: number;
  suffix: number;
  base: number;
  /** 0 = dictionary item base + value, nonzero = numeric. */
  numeric: number;
  numberFormat: number;
}

export interface CompWidget extends Base, Box {
  type: WidgetType.Comp;
  alignCode: number;
  alignTarget: number;
  parts: [CompPart, CompPart, CompPart, CompPart];
  color: number;
  /** Tenths of a degree; 0 = plain label. */
  rotation: number;
  font: number;
  letterSpacing: number;
  /** Dictionary index of a part-order permutation ("3214"); 0 or 0xFFFF = identity. */
  order: number;
}

export interface ImageArcWidget extends Base, Box {
  type: WidgetType.ImageArc;
  thickness: number;
  orientation: number;
  startAngle: number;
  endAngle: number;
  rounded: number;
  image: ImageRef;
}

export interface LineBarWidget extends Base, Box {
  type: WidgetType.LineBar;
  min: number;
  max: number;
  image: ImageRef;
  thickness: number;
  rounded: number;
}

export interface ComplicationWidget extends Base {
  type: WidgetType.Complication;
  x: number;
  y: number;
}

/** Types 8, 10, 11, 12, 14, 15: the firmware builds nothing for them. */
export interface InertWidget extends Base {
  type: 8 | 10 | 11 | 12 | 14 | 15;
}

export type Widget =
  | StaticWidget
  | HandWidget
  | SpriteWidget
  | AnimationWidget
  | PairWidget
  | ArcWidget
  | RuleWidget
  | ComplicationWidget
  | CompWidget
  | ImageArcWidget
  | LineBarWidget
  | InertWidget;

/** styleN.bin or aod.bin (§6). */
export interface StyleEntry {
  kind: 'style';
  path: string;
  /** Header byte +0x11: how many font_N.bin bindings to load. */
  fontCount: number;
  /** The other bytes of the +0x10 word (unread, normally 0). */
  fontWordRest: number;
  widgets: Widget[];
  images: Raster[];
}

/** setting.bin (§4.1). Fields are written over `raw` (256 bytes). */
export interface SettingEntry {
  kind: 'setting';
  path: string;
  /** Five ASCII digits, e.g. "00046". */
  faceId: string;
  faceVersion: number;
  styleCount: number;
  defaultStyle: number;
  raw: Uint8Array;
}

/** preview.bin (§5): one 178×280 RGB565 raster per selectable style. */
export interface PreviewEntry {
  kind: 'preview';
  path: string;
  frames: Raster[];
}

/** font_N.bin (§4.2): a 92-byte binding to a ROM typeface, not a font. */
export interface FontBindingEntry {
  kind: 'fontBinding';
  path: string;
  /** Byte 1 of the 72 selector bytes; the writer rule puts the family there. */
  selector: number;
  role: string;
  pixelSize: number;
  raw: Uint8Array;
}

/** font_<locale>.bin (§4.3): string dictionary. */
export interface LocaleTableEntry {
  kind: 'localeTable';
  path: string;
  /** Header bytes 0x00..0x18 except the item count (magic, producer locale id, reserved). */
  header: Uint8Array;
  items: string[];
}

export interface RawEntry {
  kind: 'raw';
  path: string;
  bytes: Uint8Array;
}

export type Entry =
  | StyleEntry
  | SettingEntry
  | PreviewEntry
  | FontBindingEntry
  | LocaleTableEntry
  | RawEntry;

export interface Face {
  /** Header u32 at +0x04; must be 4. */
  version: number;
  /** Header bytes 0x12..0x20 (normally zero). */
  headerReserved: Uint8Array;
  /** Directory order is preserved. */
  entries: Entry[];
}

export const PANEL_WIDTH = 256;
export const PANEL_HEIGHT = 402;
/**
 * The radius of the panel's visible rounded corners, measured on a photo of a Fit3 showing a bright
 * full-screen face: three corners fit 35 to 35.5 px. Stock full-bleed backgrounds blank a smaller
 * corner (about 25 px), so the watch hides some pixels they light.
 */
export const CORNER_RADIUS = 35;

const cornerCut = (row: number) =>
  Math.round(CORNER_RADIUS - Math.sqrt(CORNER_RADIUS ** 2 - (CORNER_RADIUS - row - 0.5) ** 2));

/** How many px the rounded corners hide at each end of a row, from the top or bottom edge on. */
export const CORNER: readonly number[] = Array.from({ length: CORNER_RADIUS }, (_, row) =>
  cornerCut(row)
).filter((cut) => cut > 0);
export const PREVIEW_WIDTH = 178;
export const PREVIEW_HEIGHT = 280;
export const MAX_CONTAINER_BYTES = 4 * 1024 * 1024;
export const MIN_CONTAINER_BYTES = 99_681;
export const PICTURE_MEMORY_WARN_BYTES = 819_200;
