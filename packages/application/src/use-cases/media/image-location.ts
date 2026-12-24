/**
 * Where a photo was taken, removed from the file before it is stored. The
 * original is served publicly, so its coordinates would be too. Bytes are
 * blanked in place: the length, pixels, orientation and other metadata stay.
 * The one exception is packed PNG metadata, which is dropped whole.
 */
const GPS_POINTER = 0x8825;
const LAST_GPS_TAG = 0x1f;
/** Bytes per value of TIFF types 1 to 12. */
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

const XMP_START = "<rdf:RDF";
const XMP_END = "</rdf:RDF>";
const XMP_GPS =
  /<([\w.-]+:GPS\w+)(?:\s[^<>]*)?(?:\/>|>[\s\S]*?<\/\1\s*>)|[\w.-]+:GPS\w+\s*=\s*(?:"[^"]*"|'[^']*')/g;

interface Range {
  readonly from: number;
  readonly to: number;
}

export function stripLocation(body: ArrayBuffer): ArrayBuffer {
  const source = withoutPackedPngMetadata(new Uint8Array(body));
  const gps = exifRanges(source);
  const xmp = xmpRanges(source);
  if (gps.length + xmp.length === 0)
    return source.byteLength === body.byteLength ? body : source.slice().buffer;
  const bytes = source.slice();
  for (const { from, to } of gps) bytes.fill(0, from, to);
  for (const { from, to } of xmp) bytes.fill(0x20, from, to);
  repairPngChecksums(bytes, [...gps, ...xmp]);
  return bytes.buffer;
}

/** JPEG, PNG, WebP and AVIF all carry Exif as one TIFF block, wherever it sits. */
function exifRanges(b: Uint8Array): Range[] {
  const ranges: Range[] = [];
  for (let at = 0; at + 8 <= b.length; at++) {
    const little = b[at] === 0x49 && b[at + 1] === 0x49 && b[at + 2] === 42 && b[at + 3] === 0;
    const big = b[at] === 0x4d && b[at + 1] === 0x4d && b[at + 2] === 0 && b[at + 3] === 42;
    if (little || big) ranges.push(...gpsRanges(b, at, little));
  }
  return ranges;
}

function gpsRanges(b: Uint8Array, base: number, little: boolean): Range[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const entries = (offset: number) => {
    const at = base + offset;
    if (at + 2 > b.length) return null;
    const count = v.getUint16(at, little);
    const end = at + 2 + count * 12;
    if (count === 0 || end > b.length) return null;
    const list = Array.from({ length: count }, (_, i) => {
      const entry = at + 2 + i * 12;
      return {
        tag: v.getUint16(entry, little),
        type: v.getUint16(entry + 2, little),
        count: v.getUint32(entry + 4, little),
        value: v.getUint32(entry + 8, little),
      };
    });
    return { from: at, to: end, list };
  };
  const pointer = entries(v.getUint32(base + 4, little))?.list.find(
    ({ tag, count }) => tag === GPS_POINTER && count === 1,
  );
  const gps = pointer && entries(pointer.value);
  // Pixel data can look like a header by chance, so only a real GPS table counts.
  if (!gps || !gps.list.every(({ tag, type }) => tag <= LAST_GPS_TAG && TYPE_SIZE[type])) return [];
  const values = gps.list.flatMap(({ type, count, value }) => {
    const size = TYPE_SIZE[type]! * count;
    const from = base + value;
    return size > 4 && from + size <= b.length ? [{ from, to: from + size }] : [];
  });
  return [{ from: gps.from, to: gps.to }, ...values];
}

function xmpRanges(b: Uint8Array): Range[] {
  const ranges: Range[] = [];
  // One character per byte, so positions in the text are positions in the file.
  const decoder = new TextDecoder("latin1");
  for (let at = indexOf(b, XMP_START, 0); at >= 0; at = indexOf(b, XMP_START, at)) {
    const end = indexOf(b, XMP_END, at);
    if (end < 0) break;
    for (const match of decoder.decode(b.subarray(at, end)).matchAll(XMP_GPS))
      ranges.push({ from: at + match.index, to: at + match.index + match[0].length });
    at = end;
  }
  return ranges;
}

function indexOf(b: Uint8Array, text: string, start: number): number {
  const first = text.charCodeAt(0);
  for (let at = b.indexOf(first, start); at >= 0; at = b.indexOf(first, at + 1)) {
    let i = 1;
    while (i < text.length && b[at + i] === text.charCodeAt(i)) i++;
    if (i === text.length) return at;
  }
  return -1;
}

function isPng(b: Uint8Array): boolean {
  return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
}

/** Start and end of each PNG chunk, from its length field to its checksum. */
function pngChunks(b: Uint8Array): Range[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const chunks: Range[] = [];
  for (let at = 8; at + 12 <= b.length;) {
    const to = at + 12 + v.getUint32(at);
    if (to > b.length) break;
    chunks.push({ from: at, to });
    at = to;
  }
  return chunks;
}

/**
 * PNG tools may deflate XMP, or write Exif as hex text ("Raw profile type
 * exif"). Neither can be read here, so whether it holds a location is unknown.
 */
function withoutPackedPngMetadata(b: Uint8Array): Uint8Array {
  if (!isPng(b)) return b;
  const chunks = pngChunks(b);
  const kept = chunks.filter(({ from, to }) => {
    const kind = String.fromCharCode(...b.subarray(from + 4, from + 8));
    if (!["tEXt", "zTXt", "iTXt"].includes(kind)) return true;
    const keyword = String.fromCharCode(...b.subarray(from + 8, Math.min(from + 88, to - 4)));
    if (keyword.startsWith("Raw profile type ")) return false;
    const xmp = "XML:com.adobe.xmp\0";
    // In iTXt the byte after the keyword says whether the text is deflated.
    return !(keyword.startsWith(xmp) && (kind === "zTXt" || b[from + 8 + xmp.length] === 1));
  });
  if (kept.length === chunks.length) return b;
  const out = new Uint8Array(8 + kept.reduce((sum, { from, to }) => sum + to - from, 0));
  out.set(b.subarray(0, 8));
  let at = 8;
  for (const { from, to } of kept) {
    out.set(b.subarray(from, to), at);
    at += to - from;
  }
  return out;
}

function repairPngChecksums(b: Uint8Array, changed: readonly Range[]): void {
  if (!isPng(b)) return;
  const v = new DataView(b.buffer);
  for (const chunk of pngChunks(b))
    if (changed.some(({ from, to }) => from < chunk.to && to > chunk.from))
      v.setUint32(chunk.to - 4, crc32(b, chunk.from + 4, chunk.to - 4));
}

export function crc32(b: Uint8Array, from: number, to: number): number {
  let crc = 0xffffffff;
  for (let i = from; i < to; i++) {
    crc ^= b[i]!;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
