import { describe, expect, it } from "vitest";
import { shouldBlockLeave, weatherForDirtyCheck } from "./unsavedChanges";

const nav = (from, to) => ({ currentLocation: { pathname: from }, nextLocation: { pathname: to } });
const dirty = () => true;
const clean = () => false;

describe("shouldBlockLeave", () => {
  it("holds a navigation to another page while there are unsaved edits", () => {
    expect(shouldBlockLeave(nav("/blogs/new", "/blogs"), { leaving: false, isDirty: dirty })).toBe(true);
    // Browser Back from an existing post's editor goes wherever history says.
    expect(shouldBlockLeave(nav("/blogs/edit/kyoto", "/gallery"), { leaving: false, isDirty: dirty })).toBe(true);
  });

  it("lets a clean editor go", () => {
    expect(shouldBlockLeave(nav("/blogs/new", "/blogs"), { leaving: false, isDirty: clean })).toBe(false);
  });

  it("lets the editor's own exits (after a save, discard or delete) go", () => {
    expect(shouldBlockLeave(nav("/blogs/edit/kyoto", "/blogs/kyoto"), { leaving: true, isDirty: dirty })).toBe(false);
  });

  it("ignores a query or hash change on the same page", () => {
    let asked = false;
    const isDirty = () => {
      asked = true;
      return true;
    };
    expect(shouldBlockLeave(nav("/blogs/new", "/blogs/new"), { leaving: false, isDirty })).toBe(false);
    expect(asked).toBe(false);
  });
});

describe("weatherForDirtyCheck", () => {
  it("keeps hand-set weather", () => {
    const manual = { condition: "rainy", tempC: 12, label: "Rainy", source: "manual" };
    expect(weatherForDirtyCheck(manual)).toBe(manual);
  });

  it("treats auto-filled weather like none, so its arrival isn't an edit", () => {
    expect(weatherForDirtyCheck({ condition: "sunny", tempC: 24, source: "auto" })).toBeNull();
    expect(weatherForDirtyCheck(null)).toBeNull();
    expect(weatherForDirtyCheck(undefined)).toBeNull();
  });
});
