import { describe, expect, it } from "vitest";
import { returnPathOf, safeReturnPath } from "./routes";

describe("returnPathOf", () => {
  it("keeps the query and hash, which carry the editor pre-fill and the globe anchor", () => {
    expect(returnPathOf({ pathname: "/blogs/new", search: "?pin=p1&trip=t1", hash: "" })).toBe("/blogs/new?pin=p1&trip=t1");
    expect(returnPathOf({ pathname: "/blogs/new", search: "?template=tpl_1", hash: "" })).toBe("/blogs/new?template=tpl_1");
    expect(returnPathOf({ pathname: "/", search: "", hash: "#globe" })).toBe("/#globe");
    expect(returnPathOf({ pathname: "/blogs/edit/kyoto" })).toBe("/blogs/edit/kyoto");
  });

  it("falls back to the homepage without a location", () => {
    expect(returnPathOf(null)).toBe("/");
    expect(returnPathOf({})).toBe("/");
  });
});

describe("safeReturnPath", () => {
  it("returns in-app paths unchanged", () => {
    for (const p of ["/blogs/drafts", "/blogs/new?pin=p1&trip=t1", "/blogs/edit/kyoto", "/#globe", "/globe", "/accounts-list"]) {
      expect(safeReturnPath(p)).toBe(p);
    }
  });

  it("round-trips what RequireAuth stores", () => {
    const loc = { pathname: "/blogs/new", search: "?pin=p1&stop=s2", hash: "" };
    expect(safeReturnPath(returnPathOf(loc))).toBe("/blogs/new?pin=p1&stop=s2");
  });

  it("falls back to the homepage for anything else", () => {
    for (const bad of [undefined, null, "", 42, { pathname: "/blogs/new" }, "blogs/new", "https://evil.example", "//evil.example/x", "/\\evil.example"]) {
      expect(safeReturnPath(bad)).toBe("/");
    }
  });

  it("never sends you back to the sign-in page itself", () => {
    for (const p of ["/account", "/account/", "/account?x=1", "/account#top"]) {
      expect(safeReturnPath(p)).toBe("/");
    }
  });
});
