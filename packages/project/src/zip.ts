// Stored (uncompressed) ZIP writer: sizes and CRC in every local header, so Java's ZipInputStream
// (FitFace) reads it. Pure TS so it also runs in the browser.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const VERSION_NEEDED_1_0 = 10;
const METHOD_STORED = 0;
const DOS_DATE_1980_01_01 = 0x21;

/** CRC-32 (IEEE), as ZIP stores it. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A stored ZIP of `files`, with a fixed 1980-01-01 date so the output is reproducible. */
export function zip(files: [name: string, data: Uint8Array][]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = new TextEncoder().encode(name);
    const crc = crc32(data);
    const head = (sig: number, size: number) => {
      const h = new Uint8Array(size + n.length);
      const v = new DataView(h.buffer);
      v.setUint32(0, sig, true);
      return { h, v };
    };
    const local = head(0x04034b50, 30);
    local.v.setUint16(4, VERSION_NEEDED_1_0, true);
    local.v.setUint16(8, METHOD_STORED, true);
    local.v.setUint16(12, DOS_DATE_1980_01_01, true);
    local.v.setUint32(14, crc, true);
    local.v.setUint32(18, data.length, true);
    local.v.setUint32(22, data.length, true);
    local.v.setUint16(26, n.length, true);
    local.h.set(n, 30);
    const dir = head(0x02014b50, 46);
    dir.v.setUint16(4, 20, true);
    dir.v.setUint16(6, 10, true);
    dir.v.setUint16(14, 0x21, true);
    dir.v.setUint32(16, crc, true);
    dir.v.setUint32(20, data.length, true);
    dir.v.setUint32(24, data.length, true);
    dir.v.setUint16(28, n.length, true);
    dir.v.setUint32(42, offset, true);
    dir.h.set(n, 46);
    parts.push(local.h, data);
    central.push(dir.h);
    offset += local.h.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, files.length, true);
  v.setUint16(10, files.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The file name Samsung gives stock face `faceId`'s container, such as `SM-R390_00069_256x402.bin`. */
export const containerName = (faceId: number): string =>
  `SM-R390_${String(faceId).padStart(5, '0')}_256x402.bin`;

/**
 * The FitFace import package: `assets/SM-R390_<id>_256x402.bin` plus `fitface/project.json`.
 * `tool` names the producer in `exportedByVersion`.
 */
export function fitfaceZip(
  bytes: Uint8Array,
  faceId: number,
  name: string,
  tool: string
): Uint8Array<ArrayBuffer> {
  const five = String(faceId).padStart(5, '0');
  const project = {
    schema: 1,
    projectName: name,
    faceId: five,
    displayName: name,
    faceName: name,
    styleId: 0,
    selectedStyle: 'style0.bin',
    exportedAtEpochMillis: 0,
    exportedByVersion: `fit3-studio ${tool}`,
  };
  return zip([
    [`assets/${containerName(faceId)}`, bytes],
    ['fitface/project.json', new TextEncoder().encode(JSON.stringify(project, null, 2))],
  ]);
}
