// Which editor a /blogs/new or /blogs/edit/:id visit opens.
//
// A new story opens the story editor (new layout) by default. The classic
// editor stays for:
// - ?editor=classic, asked for by name;
// - editing an existing story (the classic editor itself sends a story saved in
//   the new layout on to the story editor);
// - pre-fills the story editor doesn't read yet: ?template=, ?pin=, ?trip=, ?stop=;
// - the guided tour, whose editor steps point at the classic editor's controls.
const CLASSIC_PREFILLS = ["template", "pin", "trip", "stop"];

/** @returns {"new" | "classic"} */
export function chooseEditor({ isNew, params, tourActive = false }) {
  const asked = params.get("editor");
  if (asked === "new") return "new";
  if (asked === "classic") return "classic";
  if (!isNew) return "classic";
  if (tourActive) return "classic";
  if (CLASSIC_PREFILLS.some((key) => params.has(key))) return "classic";
  return "new";
}
