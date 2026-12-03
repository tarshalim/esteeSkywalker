// Only photos you list are published. Entries are paths relative to the
// source folder, with simple wildcards: `*` (within a folder), `**` (any
// folders) and `?` (one character). Matching ignores case and treats \ as /.

const toPosix = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/** A RegExp for one allowlist entry. */
export function globToRegExp(pattern) {
  const glob = toPosix(pattern.trim());
  let re = "";
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      // "**/" matches zero or more folders; a bare "**" anything at all.
      if (glob[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

/** A matcher for a list of entries: (relativePath) => boolean. */
export function allowlistMatcher(entries) {
  const regexes = entries.filter((e) => e.trim()).map(globToRegExp);
  return (relativePath) => {
    const p = toPosix(relativePath);
    return regexes.some((re) => re.test(p));
  };
}
