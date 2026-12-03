import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AVATARS, DEFAULT_AVATAR, avatarFor, commentAvatarFor } from "./avatars";

const publicDir = fileURLToPath(new URL("../../public", import.meta.url));

describe("AVATARS", () => {
  it("lists only files that exist in public/avatars, with unique ids", () => {
    expect(AVATARS.length).toBeGreaterThan(0);
    for (const a of AVATARS) expect(existsSync(`${publicDir}${a.src}`), a.src).toBe(true);
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(AVATARS.length);
  });

  it("uses unknown-user as the default", () => {
    expect(DEFAULT_AVATAR.id).toBe("unknown-user");
  });
});

describe("avatarFor", () => {
  it("returns the saved pick", () => {
    expect(avatarFor({ id: "u1", user_metadata: { avatar: "male-user" } }).id).toBe("male-user");
  });

  it("gives the default to signed-out or unknown users", () => {
    expect(avatarFor(null)).toBe(DEFAULT_AVATAR);
    expect(avatarFor({})).toBe(DEFAULT_AVATAR);
  });

  it("falls back to a stable id-seeded pick when nothing (or a removed id) is saved", () => {
    const first = avatarFor({ id: "abc-123" });
    expect(AVATARS).toContain(first);
    expect(avatarFor({ id: "abc-123" })).toBe(first);
    expect(avatarFor({ id: "abc-123", user_metadata: { avatar: "deleted-file" } })).toBe(first);
  });
});

describe("commentAvatarFor", () => {
  const viewer = { id: "me", user_metadata: { avatar: "female-user" } };

  it("shows the viewer's current pick on their own old comments", () => {
    const comment = { userId: "me", authorAvatar: "male-user" };
    expect(commentAvatarFor(comment, viewer).id).toBe("female-user");
  });

  it("shows another member's stamped avatar", () => {
    expect(commentAvatarFor({ userId: "them", authorAvatar: "male-user" }, viewer).id).toBe("male-user");
  });

  it("matches avatarFor's fallback when the stamp is empty", () => {
    expect(commentAvatarFor({ userId: "them", authorAvatar: null }, viewer)).toBe(avatarFor({ id: "them" }));
    expect(commentAvatarFor({ userId: "them", authorAvatar: null }, null)).toBe(avatarFor({ id: "them" }));
  });

  it("gives the default to a comment whose account is gone", () => {
    expect(commentAvatarFor({ userId: null, authorAvatar: null }, viewer)).toBe(DEFAULT_AVATAR);
  });
});
