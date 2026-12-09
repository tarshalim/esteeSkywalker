// The steps of scripts/web-copies/web-copies.mjs for one stored photo.
// Storage and the backup folder are injected (io), so this is tested
// against an in-memory fake. Nothing here reads keys or the network.
//
// apply, in order; each step must succeed before the next:
//   1. download the photo from its public address; record its SHA-256
//   2. back it up on this machine, re-read the backup, compare the hash
//   3. put it in the private bucket (media-originals, same path), read it
//      back, compare the hash
//   4. make the 480/960/1600 WebP copies in memory and check them
//   5. upload <path>.w480 and <path>.w960
//   6. replace the public <path> with the 1600 copy (stories keep their
//      address; it now serves the copy, never the original)
//   7. read all three back from their public addresses (bypassing caches):
//      image/webp, the right size, no metadata
// rollback puts the backed-up original back at <path> (hash checked) and
// deletes the .w480/.w960 copies; the private original is kept unless asked.

import { createHash } from "node:crypto";
import { copyPath, WEB_WIDTHS, FULL_WIDTH, COPY_CACHE_SECONDS } from "../../../src/lib/webCopies.js";
import { inspectCopy, makeCopies } from "./copies.mjs";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The replaced public address keeps a short cache, so a rollback reaches
// visitors within the hour; the new .w480/.w960 files never change.
export const REPLACED_CACHE_SECONDS = "3600";

const COPY_SUFFIX = /\.w(480|960)$/;
const IMAGE_TYPE = /^image\/(jpeg|png|webp|heic|heif|avif|bmp)$/i;
const IMAGE_NAME = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;

/** Whether a storage object is a photo that gets web copies (not a GIF, SVG, video or audio, nor a copy). */
export function isCopyable(object) {
  if (COPY_SUFFIX.test(object.name)) return false;
  return object.type ? IMAGE_TYPE.test(object.type) : IMAGE_NAME.test(object.name);
}

/**
 * Which listed objects to work on.
 * @param {{ name: string, type?: string, size?: number }[]} listing - every object in `media`
 * @param {{ sample?: number, limit?: number, only?: string[] }} [options]
 * @returns {{ todo: object[], hasCopies: string[], notPhotos: string[], copies: string[] }}
 */
export function selectImages(listing, { sample, limit, only } = {}) {
  const names = new Set(listing.map((o) => o.name));
  const copies = listing.filter((o) => COPY_SUFFIX.test(o.name)).map((o) => o.name);
  const notPhotos = listing.filter((o) => !COPY_SUFFIX.test(o.name) && !isCopyable(o)).map((o) => o.name);
  const photos = listing.filter(isCopyable);
  const hasCopies = photos.filter((o) => names.has(copyPath(o.name, 480)) && names.has(copyPath(o.name, 960))).map((o) => o.name);
  const done = new Set(hasCopies);
  let todo = photos.filter((o) => !done.has(o.name));
  if (only?.length) todo = todo.filter((o) => only.includes(o.name));
  if (Number.isFinite(sample) && sample > 0 && sample < todo.length) {
    // Spread over the whole listing (it's sorted by name, so by upload day).
    const step = todo.length / sample;
    todo = Array.from({ length: sample }, (_, i) => todo[Math.floor(i * step)]);
  }
  if (Number.isFinite(limit)) todo = todo.slice(0, Math.max(0, limit));
  return { todo, hasCopies, notPhotos, copies };
}

/** Checks the copies made in memory before anything is written. */
async function checkCopies(made) {
  for (const width of WEB_WIDTHS) {
    const facts = await inspectCopy(made.copies[width]);
    const expected = Math.min(width, made.width);
    if (!facts.isWebp || facts.hasMetadata || facts.width !== expected) {
      throw new Error(`The ${width}px copy came out wrong (WebP ${facts.isWebp}, metadata ${facts.hasMetadata}, width ${facts.width}).`);
    }
  }
}

/**
 * Preview: download, make the copies in memory, report their sizes.
 * Nothing is written anywhere.
 */
export async function previewImage(object, { downloadPublic }) {
  const { bytes } = await downloadPublic(object.name);
  const made = await makeCopies(bytes, object);
  await checkCopies(made);
  return {
    name: object.name,
    type: object.type ?? "",
    status: "would-copy",
    sizeBefore: bytes.length,
    shown: `${made.width}x${made.height}`,
    copyBytes: Object.fromEntries(WEB_WIDTHS.map((w) => [w, made.copies[w].length])),
  };
}

/**
 * Apply to one photo (see the steps at the top).
 * @param {{ name: string, type?: string }} object
 * @param {object} io
 * @param {(name: string, opts?: { cacheBust?: boolean }) => Promise<{ bytes: Buffer, contentType: string }>} io.downloadPublic
 * @param {(name: string, bytes: Buffer, opts: { contentType: string, cacheControl: string }) => Promise<void>} io.uploadPublic - replaces
 * @param {(name: string) => Promise<?Buffer>} io.downloadPrivate - null when it isn't there
 * @param {(name: string, bytes: Buffer, contentType: string) => Promise<void>} io.uploadPrivate - never replaces
 * @param {(name: string, bytes: Buffer) => Promise<string>} io.writeBackup - returns where it went
 * @param {(name: string) => Promise<Buffer>} io.readBackup
 * @returns {Promise<object>} the manifest entry
 */
export async function applyImage(object, io) {
  const entry = { name: object.name, type: object.type ?? "" };
  const { bytes: current } = await io.downloadPublic(object.name, { cacheBust: true });
  const kept = await io.downloadPrivate(object.name);
  let original = current;

  if (kept) {
    // An earlier run got this far. Same bytes: it stopped before replacing
    // the public file, so carry on. Different: it's already done.
    if (sha256(kept) !== sha256(current)) return { ...entry, status: "already-done" };
    original = kept;
  }
  entry.sizeBefore = original.length;
  entry.sha256Original = sha256(original);

  // 2. Backup on this machine.
  entry.backup = await io.writeBackup(object.name, original);
  if (sha256(await io.readBackup(object.name)) !== entry.sha256Original) {
    throw new Error("The backup on this machine doesn't match the original; nothing was changed.");
  }

  // 3. Private original.
  if (!kept) {
    await io.uploadPrivate(object.name, original, entry.type || "application/octet-stream");
    const stored = await io.downloadPrivate(object.name);
    if (!stored || sha256(stored) !== entry.sha256Original) {
      throw new Error("The private copy of the original doesn't match; the public file was not changed.");
    }
  }
  entry.privateOriginal = true;

  // 4. Copies in memory, checked before anything public changes.
  const made = await makeCopies(original, object);
  await checkCopies(made);
  entry.shown = `${made.width}x${made.height}`;

  // 5-6. Smaller copies first, then the photo's own address.
  for (const width of WEB_WIDTHS.filter((w) => w !== FULL_WIDTH)) {
    await io.uploadPublic(copyPath(object.name, width), made.copies[width], { contentType: "image/webp", cacheControl: COPY_CACHE_SECONDS });
  }
  entry.replacedAt = new Date().toISOString();
  await io.uploadPublic(object.name, made.copies[FULL_WIDTH], { contentType: "image/webp", cacheControl: REPLACED_CACHE_SECONDS });

  // 7. What visitors now get.
  entry.copies = {};
  for (const width of WEB_WIDTHS) {
    const { bytes, contentType } = await io.downloadPublic(copyPath(object.name, width), { cacheBust: true });
    const facts = await inspectCopy(bytes);
    const ok = contentType === "image/webp" && facts.isWebp && !facts.hasMetadata && facts.width === Math.min(width, made.width);
    entry.copies[width] = { bytes: bytes.length, contentType, width: facts.width, height: facts.height, ok };
  }
  entry.status = Object.values(entry.copies).every((c) => c.ok) ? "done" : "check-failed";
  return entry;
}

/**
 * Rollback of one manifest entry: the original goes back to its public
 * address (hash checked before and after) and the smaller copies are
 * deleted. The private original stays unless `dropPrivate`.
 */
export async function rollbackImage(entry, io, { apply = false, dropPrivate = false } = {}) {
  if (!["done", "check-failed"].includes(entry.status)) return { name: entry.name, status: `skipped (${entry.status})` };
  const original = await io.readBackup(entry.name);
  if (sha256(original) !== entry.sha256Original) return { name: entry.name, status: "backup-mismatch" };
  if (!apply) return { name: entry.name, status: "would-restore" };

  await io.uploadPublic(entry.name, original, { contentType: entry.type || "application/octet-stream", cacheControl: REPLACED_CACHE_SECONDS });
  const { bytes } = await io.downloadPublic(entry.name, { cacheBust: true });
  if (sha256(bytes) !== entry.sha256Original) return { name: entry.name, status: "restore-mismatch" };
  await io.removePublic(WEB_WIDTHS.filter((w) => w !== FULL_WIDTH).map((w) => copyPath(entry.name, w)));
  if (dropPrivate) await io.removePrivate([entry.name]);
  return { name: entry.name, status: "restored", privateOriginal: dropPrivate ? "deleted" : "kept" };
}
