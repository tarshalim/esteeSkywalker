#!/usr/bin/env node
// READ ONLY: checks every image/video ever committed (all branches, deleted
// files included) for GPS and camera metadata. Prints paths and yes/no
// flags, never coordinates. Changes nothing.
//
//   node scripts/photo-privacy/audit-git.mjs

import { execFileSync } from "node:child_process";
import { detectImageMetadata, detectVideoLocation } from "./lib/detect.mjs";

const MEDIA = /\.(jpe?g|png|webp|heic|heif|tiff?|avif|mov|mp4|m4v)$/i;
const VIDEO = /\.(mov|mp4|m4v)$/i;

const git = (args, opts = {}) => execFileSync("git", args, { maxBuffer: 1024 * 1024 * 512, ...opts });

const objects = git(["rev-list", "--objects", "--all"], { encoding: "utf8" })
  .split("\n")
  .map((line) => {
    const space = line.indexOf(" ");
    return space > 0 ? { sha: line.slice(0, space), path: line.slice(space + 1) } : null;
  })
  .filter((o) => o && MEDIA.test(o.path));

// The same file content committed under several paths is checked once.
const bySha = new Map();
for (const o of objects) {
  if (!bySha.has(o.sha)) bySha.set(o.sha, []);
  bySha.get(o.sha).push(o.path);
}

const tracked = new Set(git(["ls-files"], { encoding: "utf8" }).split("\n").map((p) => p.trim()));
const flagged = [];
let checked = 0;
for (const [sha, paths] of bySha) {
  const bytes = git(["cat-file", "-p", sha]);
  checked += 1;
  const isVideo = VIDEO.test(paths[0]);
  const found = isVideo ? { gps: detectVideoLocation(bytes), camera: false } : await detectImageMetadata(bytes.subarray(0, 512 * 1024));
  if (found.gps || found.camera) flagged.push({ sha, paths, ...found });
}

console.log(`Checked ${checked} distinct media files (${objects.length} paths across history).`);
if (!flagged.length) console.log("None carry GPS or camera metadata.");
for (const f of flagged) {
  const inTree = f.paths.some((p) => tracked.has(p.replace(/^skywalker\//, "")) || tracked.has(p));
  console.log(`${f.gps ? "GPS" : "   "} ${f.camera ? "camera" : "      "} ${inTree ? "current " : "history "} ${f.paths.join(", ")}`);
}
