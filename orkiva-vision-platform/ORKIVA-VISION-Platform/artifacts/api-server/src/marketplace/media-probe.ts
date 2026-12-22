/**
 * Reads a video's own bytes for what the screens need to know: how long it
 * is, its size in pixels, how it was encoded and its frame rate. Pure Node,
 * no outside tools. MP4 and MOV (ISO boxes) and WebM / Matroska (EBML).
 *
 * The file comes from a brand or a screen owner, so it is treated as hostile:
 * every loop is bounded, every read is checked against the end of the file,
 * and nothing here throws. What can't be read comes back as null.
 */

export type VideoCodec = "h264" | "hevc" | "vp8" | "vp9" | "av1" | "prores" | "mpeg4" | "other";

export type VideoProbe = {
  container: "mp4" | "webm" | null;
  /** Length in seconds, to one decimal place. Null when the file doesn't say. */
  seconds: number | null;
  /** Size as shown on screen: a phone video recorded on its side and marked as turned is reported turned. */
  width: number | null;
  height: number | null;
  codec: VideoCodec | null;
  /** The codec's own tag in the file, like avc1 or V_VP9, for messages and logs. */
  codecTag: string | null;
  framesPerSecond: number | null;
  /**
   * True when frames last different times (variable frame rate, as phones and
   * screen recorders make), so framesPerSecond is only an average.
   */
  frameRateVaries: boolean;
  /** Turn asked for by the file (MP4 only), in degrees. */
  rotation: 0 | 90 | 180 | 270;
};

/** What the screens' Chromium player plays everywhere. HEVC and ProRes are left out on purpose. */
export const PLAYABLE_CODECS: ReadonlySet<VideoCodec> = new Set<VideoCodec>(["h264", "vp8", "vp9", "av1"]);

const CODEC_NAMES: Record<VideoCodec, string> = {
  h264: "H.264", hevc: "HEVC (H.265)", vp8: "VP8", vp9: "VP9", av1: "AV1", prores: "ProRes", mpeg4: "MPEG-4 Part 2", other: "an unusual format",
};
export const codecName = (codec: VideoCodec) => CODEC_NAMES[codec];

const emptyProbe = (): VideoProbe => ({ container: null, seconds: null, width: null, height: null, codec: null, codecTag: null, framesPerSecond: null, frameRateVaries: false, rotation: 0 });

/** Probes an MP4, MOV or WebM file. Never throws. */
export function probeVideo(bytes: Buffer): VideoProbe {
  try {
    if (bytes.length >= 12 && bytes.toString("latin1", 4, 8) === "ftyp") return finish(probeMp4(bytes));
    if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) return finish(probeMatroska(bytes));
    // A QuickTime file may start with another box (wide, free, moov...) instead of ftyp.
    if (bytes.length >= 8 && /^(moov|wide|free|mdat|skip)$/.test(bytes.toString("latin1", 4, 8))) return finish(probeMp4(bytes));
  } catch { /* fall through: unreadable */ }
  return emptyProbe();
}

function finish(probe: VideoProbe): VideoProbe {
  const sane = (n: number | null, max: number) => (n !== null && Number.isFinite(n) && n > 0 && n <= max ? n : null);
  probe.seconds = sane(probe.seconds, 86_400);
  if (probe.seconds !== null) probe.seconds = Math.round(probe.seconds * 10) / 10;
  probe.width = sane(probe.width, 20_000);
  probe.height = sane(probe.height, 20_000);
  if (probe.width === null || probe.height === null) probe.width = probe.height = null;
  else { probe.width = Math.round(probe.width); probe.height = Math.round(probe.height); }
  probe.framesPerSecond = sane(probe.framesPerSecond, 1_000);
  if (probe.framesPerSecond !== null) probe.framesPerSecond = Math.round(probe.framesPerSecond * 100) / 100;
  return probe;
}

// ------------------------------------------------------------------ MP4 / MOV

const MAX_BOXES = 20_000;
const MAX_DEPTH = 10;
const MP4_CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl", "mvex", "edts"]);

const MP4_CODECS: Record<string, VideoCodec> = {
  avc1: "h264", avc2: "h264", avc3: "h264", avc4: "h264",
  hvc1: "hevc", hev1: "hevc", dvh1: "hevc", dvhe: "hevc",
  vp08: "vp8", vp09: "vp9", av01: "av1",
  apcn: "prores", apch: "prores", apcs: "prores", apco: "prores", ap4h: "prores", ap4x: "prores",
  mp4v: "mpeg4",
};

type Mp4Track = {
  handler: string | null;
  tkhdWidth: number | null; tkhdHeight: number | null; rotation: 0 | 90 | 180 | 270;
  timescale: number | null; duration: number | null;
  codecTag: string | null; entryWidth: number | null; entryHeight: number | null;
  samples: number; sampleTime: number;
  /** Each row of the frame timing table: how many frames, and how long each lasts. */
  timing: Array<{ samples: number; delta: number }>;
};

const newTrack = (): Mp4Track => ({ handler: null, tkhdWidth: null, tkhdHeight: null, rotation: 0, timescale: null, duration: null, codecTag: null, entryWidth: null, entryHeight: null, samples: 0, sampleTime: 0, timing: [] });

function probeMp4(bytes: Buffer): VideoProbe {
  const probe = emptyProbe();
  probe.container = "mp4";
  let movieScale: number | null = null;
  let movieDuration: number | null = null;
  let fragmentDuration: number | null = null;
  const tracks: Mp4Track[] = [];
  let track: Mp4Track | null = null;
  let boxes = 0;

  // Walks the boxes with an explicit stack, so a deep or looping file can't blow the call stack.
  const stack: Array<{ at: number; end: number; depth: number; trackOwner: boolean }> = [{ at: 0, end: bytes.length, depth: 0, trackOwner: false }];
  while (stack.length) {
    const frame = stack[stack.length - 1]!;
    if (frame.at + 8 > frame.end || boxes++ > MAX_BOXES) {
      stack.pop();
      if (frame.trackOwner) track = null;
      continue;
    }
    const at = frame.at;
    let size = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    let header = 8;
    if (size === 1) {
      if (at + 16 > frame.end) { frame.at = frame.end; continue; }
      const big = bytes.readBigUInt64BE(at + 8);
      size = big > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(big);
      header = 16;
    } else if (size === 0) size = frame.end - at;
    if (size < header) { frame.at = frame.end; continue; }
    // A box that runs past its parent: a container is read up to the end we have (a cut file); anything else stops here.
    const end = Math.min(at + size, frame.end);
    const truncated = at + size > frame.end;
    frame.at = truncated ? frame.end : at + size;
    const body = at + header;

    if (MP4_CONTAINERS.has(type)) {
      if (frame.depth + 1 > MAX_DEPTH) continue;
      const owner = type === "trak";
      if (owner) { track = newTrack(); tracks.push(track); }
      stack.push({ at: body, end, depth: frame.depth + 1, trackOwner: owner });
      continue;
    }
    if (truncated) continue;
    const has = (n: number) => body + n <= end;
    if (type === "mvhd" && has(20)) {
      const v1 = bytes[body] === 1;
      if (v1 && has(32)) { movieScale = bytes.readUInt32BE(body + 20); movieDuration = Number(bytes.readBigUInt64BE(body + 24)); }
      else if (!v1) { movieScale = bytes.readUInt32BE(body + 12); movieDuration = bytes.readUInt32BE(body + 16); }
      if (movieDuration === 0xffffffff) movieDuration = null;
    } else if (type === "mehd" && has(8)) {
      fragmentDuration = bytes[body] === 1 && has(12) ? Number(bytes.readBigUInt64BE(body + 4)) : bytes.readUInt32BE(body + 4);
    } else if (!track) {
      continue;
    } else if (type === "tkhd") {
      const v1 = bytes[body] === 1;
      const matrix = body + (v1 ? 52 : 40);
      const dims = body + (v1 ? 88 : 76);
      if (dims + 8 <= end) {
        track.tkhdWidth = bytes.readUInt32BE(dims) / 65536;
        track.tkhdHeight = bytes.readUInt32BE(dims + 4) / 65536;
        track.rotation = rotationOf(bytes.readInt32BE(matrix), bytes.readInt32BE(matrix + 4), bytes.readInt32BE(matrix + 12), bytes.readInt32BE(matrix + 16));
      }
    } else if (type === "hdlr" && has(12)) {
      track.handler = bytes.toString("latin1", body + 8, body + 12);
    } else if (type === "mdhd" && has(20)) {
      const v1 = bytes[body] === 1;
      if (v1 && has(32)) { track.timescale = bytes.readUInt32BE(body + 20); track.duration = Number(bytes.readBigUInt64BE(body + 24)); }
      else if (!v1) { track.timescale = bytes.readUInt32BE(body + 12); track.duration = bytes.readUInt32BE(body + 16); }
      if (track.duration === 0xffffffff) track.duration = null;
    } else if (type === "stsd" && has(16)) {
      // The first sample entry: its size, its codec tag and, for pictures, its width and height.
      const entry = body + 8;
      track.codecTag = bytes.toString("latin1", entry + 4, entry + 8);
      if (entry + 36 <= end) { track.entryWidth = bytes.readUInt16BE(entry + 32); track.entryHeight = bytes.readUInt16BE(entry + 34); }
    } else if (type === "stts" && has(8)) {
      const count = Math.min(bytes.readUInt32BE(body + 4), Math.floor((end - body - 8) / 8), 100_000);
      for (let i = 0; i < count; i++) {
        const row = body + 8 + i * 8;
        const samples = bytes.readUInt32BE(row);
        const delta = bytes.readUInt32BE(row + 4);
        track.samples += samples;
        track.sampleTime += samples * delta;
        if (track.timing.length < 1_000) track.timing.push({ samples, delta });
      }
    }
  }

  const video = tracks.find((t) => t.handler === "vide") ?? tracks.find((t) => t.codecTag !== null && t.codecTag in MP4_CODECS) ?? tracks.find((t) => (t.tkhdWidth ?? 0) > 0);
  if (movieScale && movieDuration) probe.seconds = movieDuration / movieScale;
  else if (movieScale && fragmentDuration) probe.seconds = fragmentDuration / movieScale;
  else if (video?.timescale && video.duration) probe.seconds = video.duration / video.timescale;
  if (!video) return probe;
  probe.codecTag = video.codecTag;
  probe.codec = video.codecTag ? MP4_CODECS[video.codecTag] ?? "other" : null;
  const width = video.tkhdWidth || video.entryWidth;
  const height = video.tkhdHeight || video.entryHeight;
  probe.rotation = video.rotation;
  if (width && height) {
    const turned = video.rotation === 90 || video.rotation === 270;
    probe.width = turned ? height : width;
    probe.height = turned ? width : height;
  }
  if (video.timescale && video.samples > 0 && video.sampleTime > 0) probe.framesPerSecond = (video.samples * video.timescale) / video.sampleTime;
  probe.frameRateVaries = timingVaries(video.timing);
  return probe;
}

/**
 * Whether frames last different times. The last frame often has its own
 * length, so a last row of one frame is left out.
 */
function timingVaries(timing: Mp4Track["timing"]): boolean {
  const rows = timing.filter((row) => row.samples > 0);
  const body = rows.length > 1 && rows[rows.length - 1]!.samples === 1 ? rows.slice(0, -1) : rows;
  return new Set(body.map((row) => row.delta)).size > 1;
}

/** The turn in a track's matrix: a, b, c, d in 16.16 fixed point. */
function rotationOf(a: number, b: number, c: number, d: number): 0 | 90 | 180 | 270 {
  const one = 0x10000;
  const near = (x: number, y: number) => Math.abs(x - y) < one / 64;
  if (near(a, 0) && near(d, 0)) {
    if (b > 0 && c < 0) return 90;
    if (b < 0 && c > 0) return 270;
  }
  if (a < 0 && d < 0 && near(b, 0) && near(c, 0)) return 180;
  return 0;
}

// ------------------------------------------------------------------ WebM / Matroska

const MAX_ELEMENTS = 20_000;
const ID = {
  segment: 0x18538067, info: 0x1549a966, tracks: 0x1654ae6b, cluster: 0x1f43b675,
  timecodeScale: 0x2ad7b1, duration: 0x4489,
  trackEntry: 0xae, trackType: 0x83, codecId: 0x86, defaultDuration: 0x23e383,
  video: 0xe0, pixelWidth: 0xb0, pixelHeight: 0xba,
};
const MKV_CODECS: Record<string, VideoCodec> = {
  V_VP8: "vp8", V_VP9: "vp9", V_AV1: "av1", "V_MPEG4/ISO/AVC": "h264", "V_MPEGH/ISO/HEVC": "hevc", "V_MPEG4/ISO/SP": "mpeg4", "V_MPEG4/ISO/ASP": "mpeg4", V_PRORES: "prores",
};

/** A variable-length number: the element's ID (marker kept) or its size (marker dropped). */
function readVint(bytes: Buffer, at: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } | null {
  if (at >= bytes.length) return null;
  const first = bytes[at]!;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || at + length > bytes.length || (keepMarker && length > 4)) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === (0xff >> length);
  for (let i = 1; i < length; i++) {
    const byte = bytes[at + i]!;
    if (byte !== 0xff) allOnes = false;
    value = value * 256 + byte;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

type Element = { id: number; body: number; end: number; next: number; unknownSize: boolean };

function readElement(bytes: Buffer, at: number, limit: number): Element | null {
  const id = readVint(bytes, at, true);
  if (!id) return null;
  const size = readVint(bytes, at + id.length, false);
  if (!size) return null;
  const body = at + id.length + size.length;
  if (body > limit) return null;
  const end = size.unknown ? limit : Math.min(body + size.value, limit);
  return { id: id.value, body, end, next: size.unknown ? limit : body + size.value, unknownSize: size.unknown };
}

const readUint = (bytes: Buffer, el: Element) => {
  const length = el.end - el.body;
  if (length < 1 || length > 8) return null;
  let value = 0;
  for (let i = el.body; i < el.end; i++) value = value * 256 + bytes[i]!;
  return value;
};
const readFloat = (bytes: Buffer, el: Element) => (el.end - el.body === 4 ? bytes.readFloatBE(el.body) : el.end - el.body === 8 ? bytes.readDoubleBE(el.body) : null);

function probeMatroska(bytes: Buffer): VideoProbe {
  const probe = emptyProbe();
  probe.container = "webm";
  let seen = 0;
  let timecodeScale = 1_000_000;
  let duration: number | null = null;
  const children = function* (start: number, end: number): Generator<Element> {
    let at = start;
    while (at < end && seen++ < MAX_ELEMENTS) {
      const el = readElement(bytes, at, end);
      if (!el || el.next <= at) return;
      yield el;
      at = el.next;
    }
  };

  const header = readElement(bytes, 0, bytes.length);
  if (!header) return probe;
  let segment: Element | null = null;
  for (const el of children(header.next, bytes.length)) if (el.id === ID.segment) { segment = el; break; }
  if (!segment) return probe;

  let video: { codecId: string | null; width: number | null; height: number | null; frameNs: number | null } | null = null;
  for (const el of children(segment.body, segment.end)) {
    if (el.id === ID.info) {
      for (const item of children(el.body, el.end)) {
        if (item.id === ID.timecodeScale) timecodeScale = readUint(bytes, item) || timecodeScale;
        else if (item.id === ID.duration) duration = readFloat(bytes, item);
      }
    } else if (el.id === ID.tracks && !video) {
      for (const entry of children(el.body, el.end)) {
        if (entry.id !== ID.trackEntry) continue;
        const found = { type: null as number | null, codecId: null as string | null, width: null as number | null, height: null as number | null, frameNs: null as number | null };
        for (const item of children(entry.body, entry.end)) {
          if (item.id === ID.trackType) found.type = readUint(bytes, item);
          else if (item.id === ID.codecId) found.codecId = bytes.toString("latin1", item.body, Math.min(item.end, item.body + 64)).replace(/\0+$/, "");
          else if (item.id === ID.defaultDuration) found.frameNs = readUint(bytes, item);
          else if (item.id === ID.video) {
            for (const v of children(item.body, item.end)) {
              if (v.id === ID.pixelWidth) found.width = readUint(bytes, v);
              else if (v.id === ID.pixelHeight) found.height = readUint(bytes, v);
            }
          }
        }
        if (found.type === 1 || (found.type === null && found.codecId?.startsWith("V_"))) { video = found; break; }
      }
    } else if (el.id === ID.cluster) {
      // The pictures themselves: the header elements come before them.
      if (el.unknownSize || (duration !== null && video)) break;
    }
  }
  if (duration !== null && duration > 0) probe.seconds = (duration * timecodeScale) / 1e9;
  if (video) {
    probe.codecTag = video.codecId;
    probe.codec = video.codecId ? MKV_CODECS[video.codecId] ?? "other" : null;
    probe.width = video.width;
    probe.height = video.height;
    if (video.frameNs) probe.framesPerSecond = 1e9 / video.frameNs;
  }
  return probe;
}
