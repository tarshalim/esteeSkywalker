// Backs up and cleans one stored photo (cleanStoredPhoto) or MP4/MOV clip
// (cleanStoredVideo). Storage access is injected (download/upload), so
// this is tested against an in-memory fake.
//
// Order of operations, each step must succeed before the next:
//   1. download the original;
//   2. skip it unless it has GPS;
//   3. strip it IN MEMORY (lossless; orientation kept) and verify the copy:
//      no GPS, same orientation, same pixel size;
//   4. (apply only) write the original to the backup folder, then re-read
//      it and compare its SHA-256: the backup must be byte-identical;
//   5. (apply only) upload the clean copy to the SAME path, so every URL in
//      posts keeps working.
// Nothing is ever deleted.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { readJpegOrientation, stripImageBytes } from "../../../src/lib/stripMetadata.js";
import { clearVideoLocationBytes } from "../../../src/lib/stripVideoLocation.js";
import { parseVideoContainer } from "../../../src/lib/videoMeta.js";
import { detectImageMetadata, detectVideoLocation } from "./detect.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Throws unless `dir` is outside the repository and outside public/ — the
 * backups hold the very GPS data being removed.
 */
export function assertPrivateBackupDir(dir, repoRoot) {
  const rel = path.relative(path.resolve(repoRoot), path.resolve(dir));
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    throw new Error(`The backup folder must be outside the repository (got ${dir}).`);
  }
}

/**
 * @param {{ name: string, type?: string }} object - storage path + MIME type
 * @param {object} io
 * @param {(name: string) => Promise<Buffer>} io.download
 * @param {(name: string, bytes: Buffer, contentType: string) => Promise<void>} io.upload
 * @param {string} io.backupDir - this run's folder (private, outside the repo)
 * @param {boolean} io.apply - false: check and report only
 * @returns {Promise<object>} one manifest entry
 */
export async function cleanStoredPhoto(object, { download, upload, backupDir, apply }) {
  const entry = { name: object.name, type: object.type ?? "" };
  const original = Buffer.from(await download(object.name));
  entry.sizeBefore = original.length;
  entry.sha256Original = sha256(original);

  const before = await detectImageMetadata(original.subarray(0, 512 * 1024));
  if (!before.gps) return { ...entry, status: "no-gps" };

  const stripped = stripImageBytes(new Uint8Array(original));
  if (!stripped) return { ...entry, status: "unsupported-format" };
  const cleaned = Buffer.from(stripped);

  // Verify the clean copy before anything is written anywhere.
  const after = await detectImageMetadata(cleaned.subarray(0, 512 * 1024));
  if (after.gps) throw new Error(`${object.name}: GPS still present after stripping; nothing changed.`);
  if (readJpegOrientation(original) !== readJpegOrientation(cleaned)) throw new Error(`${object.name}: orientation changed; nothing changed.`);
  const [m1, m2] = await Promise.all([sharp(original).metadata(), sharp(cleaned).metadata()]);
  if (m1.width !== m2.width || m1.height !== m2.height) throw new Error(`${object.name}: pixel size changed; nothing changed.`);
  entry.sizeAfter = cleaned.length;
  entry.sha256Cleaned = sha256(cleaned);

  if (!apply) return { ...entry, status: "would-clean" };
  return backupThenUpload(object, original, cleaned, entry, { upload, backupDir, contentType: object.type || "image/jpeg" });
}

/** Steps 4 and 5: verified backup of the original, then the clean copy to the same path. */
async function backupThenUpload(object, original, cleaned, entry, { upload, backupDir, contentType }) {
  const backupPath = path.join(backupDir, "originals", ...object.name.split("/"));
  await mkdir(path.dirname(backupPath), { recursive: true });
  await writeFile(backupPath, original);
  if (sha256(await readFile(backupPath)) !== entry.sha256Original) {
    throw new Error(`${object.name}: backup doesn't match the original; upload skipped.`);
  }
  entry.backup = path.relative(backupDir, backupPath).split(path.sep).join("/");

  await upload(object.name, cleaned, contentType);
  return { ...entry, status: "cleaned" };
}

/** Whether a whole video buffer still carries a readable location (byte scan or parsed). */
export async function videoHasLocation(buffer) {
  if (detectVideoLocation(buffer)) return true;
  const view = (o, l) => new DataView(buffer.buffer, buffer.byteOffset + o, Math.max(0, Math.min(l, buffer.length - o)));
  const meta = await parseVideoContainer(async (o, l) => view(o, l), buffer.length);
  return meta.lat != null || meta.lng != null;
}

/** Top-level boxes other than moov / uuid / free, as [type, offset, size]: these must not change. */
function untouchedBoxes(bytes) {
  const out = [];
  let off = 0;
  while (off + 8 <= bytes.length) {
    let size = bytes.readUInt32BE(off);
    if (size === 1) size = Number(bytes.readBigUInt64BE(off + 8));
    else if (size === 0) size = bytes.length - off;
    if (size < 8) break;
    const type = bytes.toString("latin1", off + 4, off + 8);
    if (!["moov", "uuid", "free"].includes(type)) out.push([type, off, size]);
    off += size;
  }
  return out;
}

/**
 * Same as cleanStoredPhoto, for an MP4/MOV clip: its location atoms are
 * blanked in place (src/lib/stripVideoLocation), so the copy has the same
 * length and the same clip data; only moov / XMP bytes differ.
 */
export async function cleanStoredVideo(object, { download, upload, backupDir, apply }) {
  const entry = { name: object.name, type: object.type ?? "" };
  const original = Buffer.from(await download(object.name));
  entry.sizeBefore = original.length;
  entry.sha256Original = sha256(original);

  if (!(await videoHasLocation(original))) return { ...entry, status: "no-gps" };

  const { bytes, cleared, hasMoov } = await clearVideoLocationBytes(new Uint8Array(original));
  if (!hasMoov || cleared === 0) return { ...entry, status: "unsupported-format" };
  const cleaned = Buffer.from(bytes);

  // Verify the clean copy before anything is written anywhere.
  if (await videoHasLocation(cleaned)) throw new Error(`${object.name}: location still present after clearing; nothing changed.`);
  if (cleaned.length !== original.length) throw new Error(`${object.name}: size changed; nothing changed.`);
  const before = untouchedBoxes(original);
  const after = untouchedBoxes(cleaned);
  if (JSON.stringify(before) !== JSON.stringify(after) || before.some(([, o, s]) => !original.subarray(o, o + s).equals(cleaned.subarray(o, o + s)))) {
    throw new Error(`${object.name}: clip data changed; nothing changed.`);
  }
  entry.cleared = cleared;
  entry.sizeAfter = cleaned.length;
  entry.sha256Cleaned = sha256(cleaned);

  if (!apply) return { ...entry, status: "would-clean" };
  return backupThenUpload(object, original, cleaned, entry, { upload, backupDir, contentType: object.type || "video/mp4" });
}
