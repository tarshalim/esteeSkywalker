import { describe, expect, it } from "vitest";
import { VideoLocationError, clearVideoLocationBytes, isIsoBmffVideo, planVideoLocationPatches, stripVideoLocation } from "./stripVideoLocation";
import { parseVideoContainer } from "./videoMeta";
import {
  MEBX_SAMPLE_RANGE,
  androidMp4,
  everyLocationMp4,
  fakeMdat,
  iphoneMov,
  mebxMov,
  noLocationMp4,
  samsungMp4,
  topLevelLayout,
} from "../test/videoFixtures";

const readerOf = (bytes, log = []) => async (offset, length) => {
  log.push([offset, length]);
  return bytes.subarray(offset, offset + length);
};
const metaOf = (bytes) => parseVideoContainer(async (o, l) => new DataView(bytes.buffer, bytes.byteOffset + o, Math.min(l, bytes.length - o)), bytes.length);
const latin1 = (bytes) => String.fromCharCode(...bytes);
// Any ISO 6709 pair, as phones write it.
const ISO6709 = /[+-]\d{2}\.\d+[+-]\d{3}\.\d+/;
const mdatOf = (bytes) => {
  const [, off, size] = topLevelLayout(bytes).find(([t]) => t === "mdat");
  const header = size - fakeMdat().length;
  return bytes.subarray(off + header, off + size);
};

describe("clearVideoLocationBytes", () => {
  it.each([
    ["iPhone .MOV (moov/meta keys, moov at the end)", iphoneMov],
    ["Android .mp4 (udta/©xyz, 64-bit mdat)", androidMp4],
  ])("removes the location from an %s and keeps date and camera", async (_label, make) => {
    const original = make();
    const before = await metaOf(original);
    expect(before.lat).not.toBeNull();

    const { bytes, cleared } = await clearVideoLocationBytes(original);
    const after = await metaOf(bytes);

    expect(cleared).toBeGreaterThan(0);
    expect(after.lat).toBeNull();
    expect(after.lng).toBeNull();
    expect(after.dateTaken).toBe(before.dateTaken);
    expect(after.camera).toBe(before.camera);
    expect(ISO6709.test(latin1(original))).toBe(true);
    expect(ISO6709.test(latin1(bytes))).toBe(false);
  });

  it("keeps the exact length, the box layout and the clip data", async () => {
    for (const make of [iphoneMov, androidMp4, everyLocationMp4]) {
      const original = make();
      const { bytes } = await clearVideoLocationBytes(original);
      expect(bytes.length).toBe(original.length);
      // Same boxes at the same offsets (a removed top-level XMP becomes "free").
      expect(topLevelLayout(bytes).map(([t, o, s]) => [t === "free" ? "uuid" : t, o, s])).toEqual(topLevelLayout(original));
      expect(mdatOf(bytes)).toEqual(mdatOf(original));
    }
  });

  it("clears loci, ISO meta ©xyz, XMP_ and a top-level XMP uuid, and nothing else", async () => {
    const original = everyLocationMp4();
    const { bytes, cleared } = await clearVideoLocationBytes(original);
    expect(cleared).toBe(4);
    const text = latin1(bytes);
    expect(text).not.toMatch(/GPSLatitude|GPSLongitude/);
    expect(text).not.toContain("Paris");
    expect(ISO6709.test(text)).toBe(false);
    expect(text).not.toMatch(/loci|XMP_/);
    // Camera model in udta is kept.
    expect((await metaOf(bytes)).camera).toBe("Camera X");
  });

  it("leaves a clip without a location byte-for-byte alone", async () => {
    const original = noLocationMp4();
    const { bytes, cleared, hasMoov } = await clearVideoLocationBytes(original);
    expect(hasMoov).toBe(true);
    expect(cleared).toBe(0);
    expect(bytes).toEqual(original);
  });

  it("is idempotent", async () => {
    const once = (await clearVideoLocationBytes(iphoneMov())).bytes;
    const twice = await clearVideoLocationBytes(once);
    expect(twice.cleared).toBe(0);
    expect(twice.bytes).toEqual(once);
  });

  it("doesn't throw on truncated or non-MP4 input", async () => {
    const mov = iphoneMov();
    await expect(clearVideoLocationBytes(mov.subarray(0, mov.length - 30))).resolves.toBeDefined();
    await expect(clearVideoLocationBytes(new TextEncoder().encode("not a video at all"))).resolves.toMatchObject({ cleared: 0 });
  });
});

describe("vendor atoms and timed metadata tracks", () => {
  const box = (type, ...parts) => {
    const body = parts.reduce((acc, p) => new Uint8Array([...acc, ...p]), new Uint8Array());
    const out = new Uint8Array(body.length + 8);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set(Uint8Array.from(type, (c) => c.charCodeAt(0)), 4);
    out.set(body, 8);
    return out;
  };

  it("clears Samsung smta and a top-level sefd, keeping the model", async () => {
    const original = samsungMp4();
    expect(ISO6709.test(latin1(original))).toBe(true);
    const { bytes, cleared } = await clearVideoLocationBytes(original);
    expect(cleared).toBe(3); // smta, ©xyz, sefd
    expect(ISO6709.test(latin1(bytes))).toBe(false);
    expect(latin1(bytes)).not.toMatch(/smta|sefd|SEFH/);
    expect((await metaOf(bytes)).camera).toBe("SM-S918B");
    expect(bytes.length).toBe(original.length);
  });

  it("zeroes the samples of a mebx location track and removes the track, nothing else in mdat", async () => {
    const original = mebxMov();
    const { bytes, cleared } = await clearVideoLocationBytes(original);
    expect(cleared).toBe(1);
    const [at, len] = MEBX_SAMPLE_RANGE;
    expect(bytes.subarray(at, at + len).every((v) => v === 0)).toBe(true);
    // The rest of mdat (the clip) is untouched.
    expect(bytes.subarray(at + len, at + len + fakeMdat().length)).toEqual(original.subarray(at + len, at + len + fakeMdat().length));
    expect(ISO6709.test(latin1(bytes))).toBe(false);
    expect(latin1(bytes)).not.toContain("com.apple.quicktime.location");
    expect(bytes.length).toBe(original.length);
  });

  it("handles co64 chunk offsets too", async () => {
    const { bytes } = await clearVideoLocationBytes(mebxMov({ trakOptions: { wideOffsets: true } }));
    expect(ISO6709.test(latin1(bytes))).toBe(false);
  });

  it("keeps a mebx track whose keys name no location (orientation, faces)", async () => {
    const original = mebxMov({ keys: ["com.apple.quicktime.video-orientation"] });
    const { bytes, cleared } = await clearVideoLocationBytes(original);
    expect(cleared).toBe(0);
    expect(bytes).toEqual(original);
  });

  it("removes any other metadata format (GoPro gpmd, camm…)", async () => {
    const { bytes, cleared } = await clearVideoLocationBytes(mebxMov({ format: "gpmd", keys: [] }));
    expect(cleared).toBe(1);
    expect(ISO6709.test(latin1(bytes))).toBe(false);
  });

  it("refuses a location track it can't clear safely", async () => {
    // Fragmented: samples may live in moof fragments that stbl doesn't list.
    await expect(clearVideoLocationBytes(mebxMov({ tail: [box("moof", box("mfhd", new Uint8Array(8)))] }))).rejects.toBeInstanceOf(VideoLocationError);
    // Chunk offset pointing outside mdat (into ftyp).
    await expect(clearVideoLocationBytes(mebxMov({ trakOptions: { chunkOffset: 4 } }))).rejects.toThrow(VideoLocationError);
    // Chunk offset past the end of the file.
    await expect(clearVideoLocationBytes(mebxMov({ trakOptions: { chunkOffset: 10_000_000 } }))).rejects.toThrow(/can't be removed safely/);
  });

  it("refusals carry a message the uploader can act on", async () => {
    const err = await clearVideoLocationBytes(mebxMov({ trakOptions: { chunkOffset: 4 } })).catch((e) => e);
    expect(err.message).toMatch(/wasn't uploaded/);
    expect(err.detail).toBe("metadata samples outside mdat");
  });

  it("is idempotent for every fixture", async () => {
    for (const make of [samsungMp4, () => mebxMov(), everyLocationMp4, androidMp4]) {
      const once = (await clearVideoLocationBytes(make())).bytes;
      expect((await clearVideoLocationBytes(once)).cleared).toBe(0);
    }
  });
});

describe("planVideoLocationPatches", () => {
  it("never reads the clip data: only box headers outside moov", async () => {
    const original = iphoneMov();
    const log = [];
    await planVideoLocationPatches(readerOf(original, log), original.length);
    const [, mdatOff, mdatSize] = topLevelLayout(original).find(([t]) => t === "mdat");
    const readsIntoMdat = log.filter(([o, l]) => o < mdatOff + mdatSize && o + l > mdatOff + 16);
    expect(readsIntoMdat).toEqual([]);
  });
});

describe("stripVideoLocation (File)", () => {
  it("returns a location-free File of the same size, type and name", async () => {
    const original = iphoneMov();
    const file = new File([original], "IMG_0001.MOV", { type: "video/quicktime" });
    const out = await stripVideoLocation(file);
    expect(out).not.toBe(file);
    expect(out.name).toBe("IMG_0001.MOV");
    expect(out.type).toBe("video/quicktime");
    expect(out.size).toBe(file.size);
    const bytes = new Uint8Array(await out.arrayBuffer());
    expect((await metaOf(bytes)).lat).toBeNull();
    expect(bytes).toEqual((await clearVideoLocationBytes(original)).bytes);
  });

  it("returns the same File when there is nothing to clear, or it isn't MP4/MOV", async () => {
    const clean = new File([noLocationMp4()], "clip.mp4", { type: "video/mp4" });
    expect(await stripVideoLocation(clean)).toBe(clean);
    const webm = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "clip.webm", { type: "video/webm" });
    expect(await stripVideoLocation(webm)).toBe(webm);
  });

  it("recognises MP4-family clips by type or extension", () => {
    expect(isIsoBmffVideo({ type: "", name: "IMG_1.MOV" })).toBe(true);
    expect(isIsoBmffVideo({ type: "video/mp4", name: "x" })).toBe(true);
    expect(isIsoBmffVideo({ type: "video/webm", name: "x.webm" })).toBe(false);
  });
});
