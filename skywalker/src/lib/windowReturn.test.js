import { describe, expect, it } from "vitest";
import { onWindowReturn } from "./windowReturn";

function setup() {
  const win = new EventTarget();
  const doc = new EventTarget();
  doc.visibilityState = "visible";
  let t = 0;
  const calls = [];
  const off = onWindowReturn(() => calls.push(t), { win, doc, minGapMs: 1000, now: () => t });
  return {
    win,
    doc,
    calls,
    off,
    at: (ms) => {
      t = ms;
    },
  };
}

describe("onWindowReturn", () => {
  it("fires on focus and when the page becomes visible", () => {
    const s = setup();
    s.win.dispatchEvent(new Event("focus"));
    s.at(5000);
    s.doc.dispatchEvent(new Event("visibilitychange"));
    expect(s.calls).toEqual([0, 5000]);
  });

  it("ignores the page becoming hidden", () => {
    const s = setup();
    s.doc.visibilityState = "hidden";
    s.doc.dispatchEvent(new Event("visibilitychange"));
    expect(s.calls).toEqual([]);
  });

  it("merges focus + visibilitychange from one tab switch", () => {
    const s = setup();
    s.doc.dispatchEvent(new Event("visibilitychange"));
    s.at(50);
    s.win.dispatchEvent(new Event("focus"));
    s.at(1200);
    s.win.dispatchEvent(new Event("focus"));
    expect(s.calls).toEqual([0, 1200]);
  });

  it("stops after unsubscribing", () => {
    const s = setup();
    s.off();
    s.win.dispatchEvent(new Event("focus"));
    s.doc.dispatchEvent(new Event("visibilitychange"));
    expect(s.calls).toEqual([]);
  });

  it("is a no-op without a window (SSR / node)", () => {
    const off = onWindowReturn(() => {}, { win: null, doc: null });
    expect(off).toBeTypeOf("function");
    off();
  });
});
