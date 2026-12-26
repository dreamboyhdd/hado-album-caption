import { ImageAdjustments, ImageTransform, TextLayer } from '../types';

/**
 * Self-contained editable trailer appended to standard JPG / PNG / WEBP files.
 * Standard viewers stop at the image format's EOF/EOI/IEND/RIFF length, so the
 * file displays normally everywhere WITH rendered text, while Album Caption Studio
 * can reopen the exact same file anywhere (even renamed/moved/copied) to edit or
 * delete every text layer using the untouched original image bytes inside!
 *
 * Binary layout:
 *   [flattened rendered image bytes]
 *   [UTF-8 JSON metadata]
 *   [untouched original image bytes]
 *   [uint32LE metadata byte length]
 *   [uint32LE original bytes length]
 *   [8-byte ASCII magic: "ACSLAYR1"]
 */

const MAGIC = 'ACSLAYR1';
const FOOTER_SIZE = 16; // 4 (metaLen) + 4 (origLen) + 8 (magic)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface EmbeddedEditMeta {
  v: 1;
  mimeType: string;
  savedAtMs: number;
  layers: TextLayer[];
  adjustments?: ImageAdjustments;
  transform?: ImageTransform;
}

export interface ParsedEmbeddedImage {
  hasEmbeddedEdit: boolean;
  originalBytes: Uint8Array;
  meta: EmbeddedEditMeta | null;
}

function matchesMagic(bytes: Uint8Array, offset: number): boolean {
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[offset + i] !== MAGIC.charCodeAt(i)) return false;
  }
  return true;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]) |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

function writeUint32LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

export function extractEmbeddedEdit(fileBytes: Uint8Array): ParsedEmbeddedImage {
  if (fileBytes.byteLength <= FOOTER_SIZE + 16) {
    return { hasEmbeddedEdit: false, originalBytes: fileBytes, meta: null };
  }

  const magicOffset = fileBytes.byteLength - MAGIC.length;
  if (!matchesMagic(fileBytes, magicOffset)) {
    return { hasEmbeddedEdit: false, originalBytes: fileBytes, meta: null };
  }

  const metaLen = readUint32LE(fileBytes, fileBytes.byteLength - FOOTER_SIZE);
  const origLen = readUint32LE(fileBytes, fileBytes.byteLength - FOOTER_SIZE + 4);

  if (
    metaLen === 0 ||
    origLen === 0 ||
    metaLen > 10 * 1024 * 1024 ||
    metaLen + origLen + FOOTER_SIZE >= fileBytes.byteLength
  ) {
    return { hasEmbeddedEdit: false, originalBytes: fileBytes, meta: null };
  }

  const origStart = fileBytes.byteLength - FOOTER_SIZE - origLen;
  const metaStart = origStart - metaLen;

  try {
    const metaStr = decoder.decode(fileBytes.subarray(metaStart, origStart));
    const parsed = JSON.parse(metaStr) as EmbeddedEditMeta;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.layers)) {
      return { hasEmbeddedEdit: false, originalBytes: fileBytes, meta: null };
    }
    // Always return a clean standalone copy so callers can safely transfer/reuse it
    const originalBytes = fileBytes.slice(origStart, origStart + origLen);
    return {
      hasEmbeddedEdit: true,
      originalBytes,
      meta: parsed,
    };
  } catch {
    return { hasEmbeddedEdit: false, originalBytes: fileBytes, meta: null };
  }
}

export function packEmbeddedEdit(
  flattenedBytes: Uint8Array,
  cleanOriginalBytes: Uint8Array,
  mimeType: string,
  layers: TextLayer[],
  adjustments?: ImageAdjustments,
  transform?: ImageTransform
): Uint8Array {
  const meta: EmbeddedEditMeta = {
    v: 1,
    mimeType,
    savedAtMs: Date.now(),
    layers,
    adjustments,
    transform,
  };
  const metaBytes = encoder.encode(JSON.stringify(meta));
  const totalLen =
    flattenedBytes.byteLength + metaBytes.byteLength + cleanOriginalBytes.byteLength + FOOTER_SIZE;

  const out = new Uint8Array(totalLen);
  let pos = 0;
  out.set(flattenedBytes, pos);
  pos += flattenedBytes.byteLength;
  out.set(metaBytes, pos);
  pos += metaBytes.byteLength;
  out.set(cleanOriginalBytes, pos);
  pos += cleanOriginalBytes.byteLength;
  writeUint32LE(out, pos, metaBytes.byteLength);
  writeUint32LE(out, pos + 4, cleanOriginalBytes.byteLength);
  for (let i = 0; i < MAGIC.length; i++) {
    out[pos + 8 + i] = MAGIC.charCodeAt(i);
  }
  return out;
}

/**
 * Strip any previously embedded editable trailer from image bytes so we never nest
 * trailers inside trailers across repeated saves.
 */
export function getCleanOriginalBytes(existingFileBytes: Uint8Array): Uint8Array {
  const parsed = extractEmbeddedEdit(existingFileBytes);
  return parsed.hasEmbeddedEdit ? parsed.originalBytes : existingFileBytes;
}
