import { beforeEach, describe, expect, it, vi } from "vitest";

// A fake Storage client. `remove` answers like Supabase does under RLS: a
// refused delete is not an error, it just removes nothing (`data: []`).
const fake = vi.hoisted(() => ({ calls: [], allowed: new Set(), error: null }));
vi.mock(import("./supabase"), async (importOriginal) => ({
  ...(await importOriginal()),
  supabase: {
    storage: {
      from: (bucket) => ({
        remove: async (names) => {
          fake.calls.push({ bucket, names });
          if (fake.error) return { data: null, error: fake.error };
          return { data: fake.allowed.has(bucket) ? names.map((name) => ({ bucket_id: bucket, name })) : [], error: null };
        },
      }),
    },
  },
}));

const { deleteStorageFiles, fileKind, formatBytes, normalizeFiles, normalizeUsage, quota, summarizeFiles } = await import(
  "./storageUsage"
);

describe("deleteStorageFiles", () => {
  beforeEach(() => {
    fake.calls = [];
    fake.allowed = new Set(["media", "blog-audio"]);
    fake.error = null;
  });

  it("removes files with one call per bucket", async () => {
    await deleteStorageFiles([
      { bucket: "media", name: "a.jpg" },
      { bucket: "blog-audio", name: "song.mp3" },
      { bucket: "media", name: "b.mp4" },
    ]);
    expect(fake.calls).toEqual([
      { bucket: "media", names: ["a.jpg", "b.mp4"] },
      { bucket: "blog-audio", names: ["song.mp3"] },
    ]);
  });

  it("does nothing for an empty list", async () => {
    await deleteStorageFiles([]);
    expect(fake.calls).toEqual([]);
  });

  it("throws when RLS refuses the delete (a non-admin gets an empty success)", async () => {
    fake.allowed = new Set();
    await expect(deleteStorageFiles([{ bucket: "media", name: "a.jpg" }])).rejects.toThrow(/permission/);
  });

  it("passes on a Storage error", async () => {
    fake.error = new Error("Storage is down");
    await expect(deleteStorageFiles([{ bucket: "media", name: "a.jpg" }])).rejects.toThrow("Storage is down");
  });
});

describe("formatBytes", () => {
  it("formats across units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1.5 * 1024 ** 2)).toBe("1.5 MB");
    expect(formatBytes(1024 ** 3)).toBe("1 GB");
    expect(formatBytes(250 * 1024 ** 2)).toBe("250 MB");
  });

  it("treats junk as zero", () => {
    expect(formatBytes(undefined)).toBe("0 B");
    expect(formatBytes(-5)).toBe("0 B");
  });
});

describe("quota", () => {
  it("reports remaining and percent, going negative when over", () => {
    expect(quota(250, 1000)).toEqual({ used: 250, limit: 1000, remaining: 750, pct: 25 });
    expect(quota(1200, 1000).remaining).toBe(-200);
    expect(quota(1200, 1000).pct).toBe(120);
  });
});

describe("normalizeUsage", () => {
  it("maps the RPC payload to camelCase with numeric sizes", () => {
    const usage = normalizeUsage({
      computed_at: "2026-11-25T00:00:00Z",
      database_bytes: "1000",
      storage_bytes: 500,
      buckets: [{ bucket: "media", files: 2, bytes: 500 }],
      blogs: [{ id: "a", title: "", status: "draft", files: 1, media_bytes: 300, row_bytes: "20" }],
    });
    expect(usage.databaseBytes).toBe(1000);
    expect(usage.blogs[0]).toMatchObject({ title: "Untitled Blog Post", mediaBytes: 300, rowBytes: 20, totalBytes: 320 });
    expect(normalizeUsage(null).blogs).toEqual([]);
  });
});

describe("fileKind", () => {
  it("classifies by bucket, MIME type, then extension", () => {
    expect(fileKind("blog-drawings", "image/png", "a.png")).toBe("drawing");
    expect(fileKind("media", "image/png", "drawings/2026-12-04/a.png")).toBe("drawing");
    expect(fileKind("media", "image/png", "2026-12-04/drawings.png")).toBe("photo");
    expect(fileKind("media", "image/jpeg", "a.jpg")).toBe("photo");
    expect(fileKind("media", "video/quicktime", "a.mov")).toBe("video");
    expect(fileKind("media", "", "clip.MP4")).toBe("video");
    expect(fileKind("blog-audio", "", "song")).toBe("audio");
    expect(fileKind("media", "application/pdf", "a.pdf")).toBe("other");
  });
});

describe("normalizeFiles / summarizeFiles", () => {
  it("maps the RPC payload and totals per kind", () => {
    const files = normalizeFiles([
      { bucket: "media", name: "d/a.jpg", bytes: "100", mimetype: "image/jpeg", refs: [{ kind: "blog", id: "b1", title: "Post" }] },
      { bucket: "media", name: "d/b.mp4", bytes: 300, mimetype: "video/mp4" },
      { bucket: "media", name: "d/c.png", bytes: 50, mimetype: "image/png", refs: [] },
    ]);
    expect(files[0]).toMatchObject({ key: "media/d/a.jpg", kind: "photo", bytes: 100, refs: [{ kind: "blog", id: "b1", title: "Post" }] });
    expect(files[1].refs).toEqual([]);
    const sums = summarizeFiles(files);
    expect(sums.all).toEqual({ count: 3, bytes: 450 });
    expect(sums.photo).toEqual({ count: 2, bytes: 150 });
    expect(sums.video).toEqual({ count: 1, bytes: 300 });
    expect(sums.audio).toBeUndefined();
  });

  it("treats a null payload as no files", () => {
    expect(normalizeFiles(null)).toEqual([]);
  });
});
