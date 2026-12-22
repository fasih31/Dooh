/**
 * Tiny MP4 and WebM files built byte by byte for the tests: only the headers
 * the probe reads, no pictures. Nothing binary is kept in the repository.
 */

const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
};

export type Mp4Options = {
  seconds?: number | null;
  width?: number;
  height?: number;
  /** The sample entry's codec tag: avc1, hvc1, vp09, av01, apcn... */
  codec?: string | null;
  rotation?: 0 | 90 | 180 | 270;
  fps?: number;
  /**
   * Frame timing rows in milliseconds, as [frames, each frame's length], for a
   * variable frame rate. Replaces fps when given.
   */
  timing?: Array<[number, number]>;
  /** Bytes of fake picture data after the headers. */
  mdat?: number;
  /** Put the movie header after the pictures, as phones often do. */
  moovLast?: boolean;
};

export function mp4Bytes(options: Mp4Options = {}): Buffer {
  const { seconds = 8, width = 1920, height = 1080, codec = "avc1", rotation = 0, fps = 25, timing, mdat = 64, moovLast = false } = options;
  const scale = 1000;
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(scale, 12);
  mvhd.writeUInt32BE(seconds === null ? 0 : Math.round(seconds * scale), 16);

  const tkhd = Buffer.alloc(84);
  const one = 0x10000;
  const [a, b, c, d] = rotation === 90 ? [0, one, -one, 0] : rotation === 270 ? [0, -one, one, 0] : rotation === 180 ? [-one, 0, 0, -one] : [one, 0, 0, one];
  tkhd.writeInt32BE(a, 40); tkhd.writeInt32BE(b, 44); tkhd.writeInt32BE(c, 52); tkhd.writeInt32BE(d, 56); tkhd.writeInt32BE(0x40000000, 72);
  tkhd.writeUInt32BE(width * 65536, 76); tkhd.writeUInt32BE(height * 65536, 80);

  const mediaScale = timing ? 1000 : Math.round(fps * 100);
  const frames = seconds === null ? 0 : Math.round(seconds * fps);
  const rows: Array<[number, number]> = timing ?? [[frames, 100]];
  const mdhd = Buffer.alloc(24);
  mdhd.writeUInt32BE(mediaScale, 12);
  mdhd.writeUInt32BE(rows.reduce((sum, [count, delta]) => sum + count * delta, 0), 16);
  const hdlr = Buffer.concat([Buffer.alloc(8), Buffer.from("vide", "latin1"), Buffer.alloc(13)]);

  const stbl: Buffer[] = [];
  if (codec !== null) {
    const entry = Buffer.alloc(86);
    entry.writeUInt32BE(86, 0); entry.write(codec, 4, "latin1"); entry.writeUInt16BE(1, 14);
    entry.writeUInt16BE(width, 32); entry.writeUInt16BE(height, 34);
    const stsdHead = Buffer.alloc(8); stsdHead.writeUInt32BE(1, 4);
    stbl.push(box("stsd", stsdHead, entry));
  }
  const stts = Buffer.alloc(8 + rows.length * 8); stts.writeUInt32BE(rows.length, 4);
  rows.forEach(([count, delta], i) => { stts.writeUInt32BE(count, 8 + i * 8); stts.writeUInt32BE(delta, 12 + i * 8); });
  stbl.push(box("stts", stts));

  const trak = box("trak", box("tkhd", tkhd), box("mdia", box("mdhd", mdhd), box("hdlr", hdlr), box("minf", box("stbl", ...stbl))));
  const moov = box("moov", box("mvhd", mvhd), trak);
  const ftyp = box("ftyp", Buffer.from("isom\0\0\x02\0isomiso2avc1mp41", "latin1"));
  const data = box("mdat", Buffer.alloc(mdat, 7));
  return Buffer.concat(moovLast ? [ftyp, data, moov] : [ftyp, moov, data]);
}

// ------------------------------------------------------------------ WebM

/** An EBML element with an 8-byte size, or an unknown size. */
const el = (id: number, body: Buffer, unknownSize = false) => {
  const idBytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v & 0xff);
  const size = Buffer.alloc(8);
  if (unknownSize) size.fill(0xff, 1); else size.writeBigUInt64BE(BigInt(body.length));
  size[0] = 0x01;
  return Buffer.concat([Buffer.from(idBytes), size, body]);
};
const uint = (value: number, length = 4) => { const b = Buffer.alloc(length); b.writeUIntBE(value, 0, length); return b; };
const float64 = (value: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(value); return b; };

export type WebmOptions = { seconds?: number | null; width?: number; height?: number; codec?: string; fps?: number; unknownSegment?: boolean };

export function webmBytes(options: WebmOptions = {}): Buffer {
  const { seconds = 8, width = 1920, height = 1080, codec = "V_VP9", fps = 25, unknownSegment = false } = options;
  const header = el(0x1a45dfa3, Buffer.concat([el(0x4286, uint(1, 1)), el(0x4282, Buffer.from("webm"))]));
  const info = el(0x1549a966, Buffer.concat([
    el(0x2ad7b1, uint(1_000_000, 3)),
    ...(seconds === null ? [] : [el(0x4489, float64(seconds * 1000))]),
    el(0x4d80, Buffer.from("test")),
  ]));
  const audio = el(0xae, Buffer.concat([el(0xd7, uint(2, 1)), el(0x83, uint(2, 1)), el(0x86, Buffer.from("A_OPUS"))]));
  const video = el(0xae, Buffer.concat([
    el(0xd7, uint(1, 1)), el(0x83, uint(1, 1)), el(0x86, Buffer.from(codec)),
    el(0x23e383, uint(Math.round(1e9 / fps))),
    el(0xe0, Buffer.concat([el(0xb0, uint(width, 2)), el(0xba, uint(height, 2))])),
  ]));
  const tracks = el(0x1654ae6b, Buffer.concat([audio, video]));
  const cluster = el(0x1f43b675, Buffer.concat([el(0xe7, uint(0, 1)), el(0xa3, Buffer.alloc(32, 3))]));
  return Buffer.concat([header, el(0x18538067, Buffer.concat([info, tracks, cluster]), unknownSegment)]);
}

export const dataUrlOf = (bytes: Buffer, mime: string) => `data:${mime};base64,${bytes.toString("base64")}`;

/** A PNG header of the given size: enough for the size check. */
export function pngBytes(width: number, height: number, tag = "picture"): Buffer {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(width, 16); head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.from(tag)]);
}
