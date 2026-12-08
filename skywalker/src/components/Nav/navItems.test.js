import { describe, expect, it } from "vitest";
import {
  CREATE_ITEMS,
  PHOTOS_PATH,
  TABS,
  activeTabId,
  galleryRedirect,
  hidesTabBar,
  isEditorRoute,
  tabsFor,
  youLinksFor,
} from "./navItems";

const ids = (list) => list.map((item) => item.id);

describe("tabs", () => {
  it("signed in: Home, Trips, Create, Globe, You", () => {
    expect(ids(tabsFor({ signedIn: true, canEdit: true }))).toEqual(["home", "trips", "create", "globe", "you"]);
  });

  it("read-only accounts get no Create", () => {
    expect(ids(tabsFor({ signedIn: true, canEdit: false }))).toEqual(["home", "trips", "globe", "you"]);
  });

  it("signed out: Home, Trips, Globe, Sign in", () => {
    expect(ids(tabsFor({ signedIn: false, canEdit: false }))).toEqual(["home", "trips", "globe", "signIn"]);
  });

  it("names the Globe tab Globe, and no tab Gallery", () => {
    expect(TABS.globe.label).toBe("Globe");
    const labels = [...Object.values(TABS), ...CREATE_ITEMS, ...youLinksFor({ canEdit: true, isAdmin: true })].map((i) => i.label);
    expect(labels.some((l) => /gallery|blog/i.test(l))).toBe(false);
  });
});

describe("You links", () => {
  it("owners get Stories, Saved drafts, My photos and Account", () => {
    expect(ids(youLinksFor({ canEdit: true, isAdmin: false }))).toEqual(["stories", "drafts", "photos", "account"]);
  });

  it("My photos opens the globe's Grid", () => {
    expect(youLinksFor({ canEdit: true }).find((l) => l.id === "photos").to).toBe("/globe?view=grid");
  });

  it("read-only accounts see no drafts or My photos; admins get Settings", () => {
    expect(ids(youLinksFor({ canEdit: false, isAdmin: false }))).toEqual(["stories", "account"]);
    expect(ids(youLinksFor({ canEdit: true, isAdmin: true })).at(-1)).toBe("settings");
  });
});

describe("activeTabId", () => {
  const signedIn = { signedIn: true };
  const signedOut = { signedIn: false };

  it("matches each tab's pages", () => {
    expect(activeTabId({ pathname: "/" }, signedIn)).toBe("home");
    expect(activeTabId({ pathname: "/", hash: "#globe" }, signedIn)).toBe("globe");
    expect(activeTabId({ pathname: "/trips" }, signedIn)).toBe("trips");
    expect(activeTabId({ pathname: "/trips/kyoto" }, signedIn)).toBe("trips");
    expect(activeTabId({ pathname: "/globe" }, signedIn)).toBe("globe");
    expect(activeTabId({ pathname: "/you" }, signedIn)).toBe("you");
    expect(activeTabId({ pathname: "/blogs/drafts" }, signedIn)).toBe("you");
    expect(activeTabId({ pathname: "/account" }, signedIn)).toBe("you");
  });

  it("signed out, the account page is Sign in", () => {
    expect(activeTabId({ pathname: "/account" }, signedOut)).toBe("signIn");
    expect(activeTabId({ pathname: "/blogs" }, signedOut)).toBeNull();
  });

  it("a story belongs to no tab", () => {
    expect(activeTabId({ pathname: "/blogs/kyoto-in-autumn" }, signedIn)).toBeNull();
  });
});

describe("hiding the tab bar", () => {
  it("hides in the editor, not on a story whose slug starts with new", () => {
    expect(isEditorRoute("/blogs/new")).toBe(true);
    expect(isEditorRoute("/blogs/edit/abc")).toBe(true);
    expect(isEditorRoute("/blogs/new-zealand-trip")).toBe(false);
    expect(hidesTabBar({ pathname: "/blogs/edit/abc" })).toBe(true);
  });

  it("hides on a trip's playthrough only", () => {
    expect(hidesTabBar({ pathname: "/trips/t1", search: "?view=journey" })).toBe(true);
    expect(hidesTabBar({ pathname: "/trips/t1" })).toBe(false);
    expect(hidesTabBar({ pathname: "/globe", search: "?view=grid" })).toBe(false);
  });
});

describe("galleryRedirect", () => {
  it("sends /gallery to the globe's Grid", () => {
    expect(galleryRedirect("")).toBe(PHOTOS_PATH);
  });

  it("keeps the query: search, trip filter, upload and photo", () => {
    expect(galleryRedirect("?upload=1&trip=t1&pin=p1")).toBe("/globe?view=grid&upload=1&trip=t1&pin=p1");
    expect(galleryRedirect("?q=kyoto")).toBe("/globe?view=grid&q=kyoto");
    expect(galleryRedirect("?photo=abc&view=places")).toBe("/globe?view=grid&photo=abc");
  });
});
