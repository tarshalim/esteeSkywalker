import { describe, expect, it } from "vitest";
import { chooseEditor } from "./editorChoice";

const p = (q = "") => new URLSearchParams(q);

describe("chooseEditor", () => {
  it("opens the story editor for a plain new story", () => {
    expect(chooseEditor({ isNew: true, params: p() })).toBe("new");
  });

  it("honours ?editor= either way", () => {
    expect(chooseEditor({ isNew: true, params: p("editor=classic") })).toBe("classic");
    expect(chooseEditor({ isNew: false, params: p("editor=new") })).toBe("new");
    expect(chooseEditor({ isNew: true, params: p("editor=new&template=t1"), tourActive: true })).toBe("new");
  });

  it("keeps the classic editor for existing stories", () => {
    expect(chooseEditor({ isNew: false, params: p() })).toBe("classic");
  });

  it("keeps the classic editor for pre-fills the story editor doesn't read", () => {
    for (const q of ["template=t1", "pin=p1", "trip=t1", "stop=s1", "pin=p1&trip=t1&stop=s2"]) {
      expect(chooseEditor({ isNew: true, params: p(q) }), q).toBe("classic");
    }
  });

  it("keeps the classic editor during the guided tour", () => {
    expect(chooseEditor({ isNew: true, params: p(), tourActive: true })).toBe("classic");
  });
});
