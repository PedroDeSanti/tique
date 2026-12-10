// CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, xorout 0 (§2.4).
const TABLE = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i << 8;
  for (let b = 0; b < 8; b++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
  TABLE[i] = c & 0xffff;
}

/** CRC contribution of a high byte followed by one more byte of input, so two bytes fold per step. */
const TABLE_SHIFTED = TABLE.map((t) => ((t << 8) & 0xffff) ^ TABLE[t >> 8]!);

const crcByte = (crc: number, byte: number) => ((crc << 8) & 0xffff) ^ TABLE[(crc >> 8) ^ byte]!;

export function crc16(data: Uint8Array, start = 0, end = data.length): number {
  let crc = 0xffff;
  let i = start;
  for (; i + 1 < end; i += 2) {
    const folded = crc ^ ((data[i]! << 8) | data[i + 1]!);
    crc = TABLE_SHIFTED[folded >> 8]! ^ TABLE[folded & 0xff]!;
  }
  return i < end ? crcByte(crc, data[i]!) : crc;
}
