// Stored (uncompressed) ZIP writer: sizes and CRC in every local header, so Java's ZipInputStream reads it.
import { crc32 } from 'node:zlib';

export function zip(files: [name: string, data: Uint8Array][]): Uint8Array {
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
    local.v.setUint16(4, 10, true); // version needed 1.0
    local.v.setUint16(8, 0, true); // stored
    local.v.setUint16(12, 0x21, true); // DOS date 1980-01-01, fixed for reproducible output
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
  return Buffer.concat([...parts, ...central, end]);
}
