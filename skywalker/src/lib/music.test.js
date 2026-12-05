import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ uploaded: [] }));
vi.mock(import("./supabase"), async (importOriginal) => ({
  ...(await importOriginal()),
  supabase: {
    storage: {
      from: () => ({
        upload: async (path, body, options) => (fake.uploaded.push({ path, options }), { error: null }),
        getPublicUrl: (path) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/blog-audio/${path}` } }),
      }),
    },
  },
}));

const { uploadBlogAudio, validateAudioFile } = await import("./music");

// The blog-audio bucket's allowed_mime_types, as set in the live project.
const BUCKET_MIME = ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"];

const audio = (name, type, size = 1) => {
  const file = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

describe("validateAudioFile", () => {
  it("takes MP3, M4A and WAV by extension or type", () => {
    expect(validateAudioFile(audio("a.mp3", "audio/mpeg"))).toBeNull();
    expect(validateAudioFile(audio("a.M4A", ""))).toBeNull();
    expect(validateAudioFile(audio("track", "audio/wav"))).toBeNull();
  });

  it("refuses other formats and files over the bucket's 25 MB limit", () => {
    expect(validateAudioFile(audio("a.ogg", "audio/ogg"))).toMatch(/only \.mp3, \.m4a and \.wav/i);
    expect(validateAudioFile(audio("a.mp3", "audio/mpeg", 26 * 1024 * 1024))).toBe("That file is over 25 MB.");
  });
});

describe("uploadBlogAudio", () => {
  beforeEach(() => {
    fake.uploaded = [];
  });

  it.each([
    ["a.mp3", "audio/mpeg", "audio/mpeg"],
    ["a.m4a", "", "audio/mp4"],
    ["a.wav", "", "audio/wav"],
    // Passes validateAudioFile on its extension, but the bucket would refuse this type.
    ["a.mp3", "audio/mpeg3", "audio/mpeg"],
    ["a.wav", "audio/x-pn-wav", "audio/wav"],
  ])("sends %s (type %j) as %s, which the bucket allows", async (name, type, expected) => {
    const file = audio(name, type);
    expect(validateAudioFile(file)).toBeNull();
    await uploadBlogAudio(file);
    const { contentType } = fake.uploaded[0].options;
    expect(contentType).toBe(expected);
    expect(BUCKET_MIME).toContain(contentType);
  });
});
