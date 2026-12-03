import { describe, expect, it } from "vitest";
import { USERNAME_PATTERN, accountDisplayName, authErrorMessage, loginEmail, profileForUser } from "./auth";

// `handle_new_user`: lower(coalesce(nullif(meta.username, ''), split_part(email, '@', 1))).
function triggerUsername(email, metaUsername) {
  return (metaUsername || email.split("@")[0]).toLowerCase();
}

describe("sign-up username", () => {
  const valid = new RegExp(`^(?:${USERNAME_PATTERN})$`);

  it("stores the same lower-case username the form sends, and signs in with it", () => {
    for (const typed of ["Estee_W", "  bob123 ", "abc"]) {
      const email = loginEmail(typed);
      const meta = typed.trim().toLowerCase(); // what SignInForm passes as metadata
      expect(email).toBe(`${meta}@users.skywalker.app`);
      expect(triggerUsername(email, meta)).toBe(meta);
      expect(loginEmail(meta.toUpperCase())).toBe(email); // sign-in is case-insensitive
    }
  });

  it("only lets the form submit 3–24 letters, numbers or underscores", () => {
    expect(valid.test("ab")).toBe(false);
    expect(valid.test("a".repeat(25))).toBe(false);
    expect(valid.test("bob@x.com")).toBe(false);
    expect(valid.test("bob smith")).toBe(false);
    expect(valid.test("Bob_123")).toBe(true);
  });
});

describe("authErrorMessage", () => {
  it("reports a taken username from either GoTrue or the profile trigger", () => {
    expect(authErrorMessage({ message: "User already registered" }, "signup")).toBe("That username is taken.");
    expect(authErrorMessage({ message: "Database error saving new user" }, "signup")).toMatch(/username is taken/);
  });

  it("keeps wrong-password and other errors as they were", () => {
    expect(authErrorMessage({ message: "Invalid login credentials" }, "signin")).toBe("Wrong username or password.");
    expect(authErrorMessage({ message: "Database error saving new user" }, "signin")).not.toMatch(/taken/);
    expect(authErrorMessage(new Error("Failed to fetch"), "signup")).not.toMatch(/taken/);
  });
});

// Replays the auth events AuthProvider sees, applying the same update to the
// cached profile that its onAuthStateChange callback does.
function replay(profile, ...sessionUserIds) {
  return sessionUserIds.reduce((p, id) => profileForUser(p, id), profile);
}

describe("profileForUser", () => {
  const admin = { userId: "u1", role: "admin", username: "estee_w" };

  it("keeps the profile across events for the same account (token refresh, user update)", () => {
    expect(replay(admin, "u1", "u1")).toBe(admin);
  });

  it("drops the profile on sign-out, so signing back in waits for a fresh role", () => {
    expect(replay(admin, undefined)).toBeNull();
    expect(replay(admin, undefined, "u1")).toBeNull();
  });

  it("never hands one account's profile to another", () => {
    expect(replay(admin, "u2")).toBeNull();
    expect(profileForUser(admin, null)).toBeNull();
    expect(profileForUser(null, "u1")).toBeNull();
  });
});

// Must match `stamp_blog_author`: coalesce(nullif(btrim(display_name), ''), username).
describe("accountDisplayName", () => {
  it("prefers the trimmed display name", () => {
    expect(accountDisplayName({ user_metadata: { display_name: "  Estee  " } }, "estee_w")).toBe("Estee");
  });

  it("falls back to the username when the display name is blank or missing", () => {
    expect(accountDisplayName({ user_metadata: { display_name: "   " } }, "estee_w")).toBe("estee_w");
    expect(accountDisplayName({ user_metadata: {} }, "estee_w")).toBe("estee_w");
    expect(accountDisplayName({}, "estee_w")).toBe("estee_w");
  });

  it("is null with no account (mock mode, signed out)", () => {
    expect(accountDisplayName(null, null)).toBeNull();
    expect(accountDisplayName({ user_metadata: { display_name: "" } }, null)).toBeNull();
  });
});
