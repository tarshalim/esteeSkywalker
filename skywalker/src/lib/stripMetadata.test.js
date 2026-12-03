import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import exifr from "exifr";
import { jpegWithMetadata } from "../test/exifFixtures";
import {
  orientationSegment,
  readJpegOrientation,
  stripImageBytes,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
} from "./stripMetadata";

describe("stripJpegMetadata", () => {
  it("removes GPS, IPTC and comments but keeps the orientation", async () => {
    const input = await jpegWithMetadata({ orientation: 6 });
    const before = await exifr.parse(Buffer.from(input), { gps: true });
    expect(before.latitude).toBeCloseTo(1.35, 2);

    const output = stripJpegMetadata(input);
    const after = await exifr.parse(Buffer.from(output), { gps: true, translateValues: false });
    expect(after?.latitude).toBeUndefined();
    expect(after?.GPSLatitude).toBeUndefined();
    expect(after?.Orientation).toBe(6);
    const text = Buffer.from(output).toString("latin1");
    expect(text).not.toContain("home sweet home");
    expect(text).not.toContain("IPTC");
    // Still a decodable image of the same size.
    const meta = await sharp(Buffer.from(output)).metadata();
    expect([meta.width, meta.height]).toEqual([16, 8]);
  });

  it("reads little-endian EXIF too, and adds nothing for upright photos", async () => {
    const tilted = await jpegWithMetadata({ little: true, orientation: 8 });
    expect(readJpegOrientation(tilted)).toBe(8);
    expect(readJpegOrientation(stripJpegMetadata(tilted))).toBe(8);

    const upright = await jpegWithMetadata({ orientation: 1 });
    const out = stripJpegMetadata(upright);
    expect(await exifr.parse(Buffer.from(out))).toBeUndefined();
  });

  it("leaves the image data byte-for-byte unchanged", async () => {
    const input = await jpegWithMetadata({ orientation: 1 });
    const output = stripJpegMetadata(input);
    const sos = (b) => b.findIndex((v, i) => v === 0xff && b[i + 1] === 0xda);
    expect(Buffer.from(output.subarray(sos(output))).equals(Buffer.from(input.subarray(sos(input))))).toBe(true);
  });

  it("writes a valid orientation-only segment", () => {
    const seg = orientationSegment(3);
    expect([seg[0], seg[1]]).toEqual([0xff, 0xe1]);
    expect((seg[2] << 8) | seg[3]).toBe(seg.length - 2);
  });

  it("rejects something that isn't a JPEG", () => {
    expect(() => stripJpegMetadata(Uint8Array.from([0xff, 0xd8, 0x00, 0x01, 0x02]))).toThrow(/JPEG/);
  });
});

describe("stripPngMetadata / stripWebpMetadata", () => {
  it("drops PNG text chunks and keeps the image", async () => {
    const png = new Uint8Array(
      await sharp({ create: { width: 4, height: 4, channels: 4, background: "#ff0000" } })
        .png()
        .withMetadata({ exif: { IFD0: { Copyright: "secret place" } } })
        .toBuffer()
    );
    const out = stripPngMetadata(png);
    expect(Buffer.from(out).toString("latin1")).not.toContain("secret place");
    expect((await sharp(Buffer.from(out)).metadata()).width).toBe(4);
  });

  it("drops WebP EXIF and fixes the RIFF size", async () => {
    const webp = new Uint8Array(
      await sharp({ create: { width: 4, height: 4, channels: 3, background: "#00ff00" } })
        .webp()
        .withMetadata({ exif: { IFD0: { Copyright: "secret place" } } })
        .toBuffer()
    );
    expect(Buffer.from(webp).toString("latin1")).toContain("secret place");
    const out = stripWebpMetadata(webp);
    expect(Buffer.from(out).toString("latin1")).not.toContain("secret place");
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
    expect((await sharp(Buffer.from(out)).metadata()).width).toBe(4);
  });
});

describe("stripImageBytes", () => {
  it("picks the format by content, and declines formats it can't clean losslessly", async () => {
    const jpeg = await jpegWithMetadata();
    expect(stripImageBytes(jpeg)).not.toBeNull();
    expect(stripImageBytes(new TextEncoder().encode("....ftypheic"))).toBeNull();
  });
});
