// Deleting unused uploads, safely. Storage access is injected so this is
// tested against an in-memory fake. For each file, in order:
//   1. re-check it's unused (any table row mentioning its path counts);
//   2. download it and record its SHA-256;
//   3. (apply only) write the backup, re-read it and compare the hash;
//   4. (apply only) delete it from storage.
// The manifest entry has what restore-originals.mjs needs to put it back.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Which tables still mention a storage path.
 * @param {string} name - path inside the bucket
 * @param {Record<string, object[]>} tables - table name -> rows
 */
export function referencesTo(name, tables) {
  return Object.entries(tables)
    .filter(([, rows]) => rows.some((row) => JSON.stringify(row).includes(name)))
    .map(([table]) => table);
}

/**
 * @param {{ name: string, type?: string }} object
 * @param {object} io
 * @param {Record<string, object[]>} io.tables - fresh rows of every table that can reference uploads
 * @param {(name: string) => Promise<Buffer>} io.download
 * @param {(name: string) => Promise<void>} io.remove
 * @param {string} io.backupDir
 * @param {boolean} io.apply
 */
export async function backupAndDelete(object, { tables, download, remove, backupDir, apply }) {
  const entry = { name: object.name, type: object.type ?? "" };
  const usedBy = referencesTo(object.name, tables);
  if (usedBy.length) return { ...entry, status: "in-use", usedBy };

  const original = Buffer.from(await download(object.name));
  entry.sizeBefore = original.length;
  entry.sha256Original = sha256(original);
  if (!apply) return { ...entry, status: "would-delete" };

  const backupPath = path.join(backupDir, "originals", ...object.name.split("/"));
  await mkdir(path.dirname(backupPath), { recursive: true });
  await writeFile(backupPath, original);
  if (sha256(await readFile(backupPath)) !== entry.sha256Original) {
    throw new Error(`${object.name}: backup doesn't match; not deleted.`);
  }
  entry.backup = path.relative(backupDir, backupPath).split(path.sep).join("/");
  await remove(object.name);
  return { ...entry, status: "deleted" };
}
