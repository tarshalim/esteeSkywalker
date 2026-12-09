// The rich text stored in classic canvas text boxes (contentEditable HTML:
// mostly <div> lines and <br>) as story lines with inline marks. Pure string
// parsing, so it runs the same in the browser, in tests and in Node scripts.
//
// Kept: line structure, headings, quotes, lists, bold, italic, underline and
// http(s)/mailto links. Anything else is dropped from the formatting (never
// from the words) and named in `dropped`, for the conversion report.

const ENTITIES = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] !== "#") return ENTITIES[body.toLowerCase()] ?? match;
    const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

const MARK_TAGS = { b: "bold", strong: "bold", i: "italic", em: "italic", u: "underline" };
const LINE_TAGS = new Set(["div", "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "li", "ul", "ol"]);
const SKIP_CONTENT = new Set(["script", "style"]);
const SAFE_HREF = /^(https?:|mailto:)/i;

function attr(attrs, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs ?? "");
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? "") : null;
}

const sameMarks = (a = [], b = []) => a.length === b.length && a.every((m, i) => m.type === b[i].type && m.attrs?.href === b[i].attrs?.href);

/**
 * @param {string} html
 * @returns {{ lines: { tag: "p"|"h1"|"h2"|"h3"|"quote"|"ul"|"ol", content: object[] }[], dropped: string[] }}
 *   `content` is ProseMirror inline JSON (text nodes with marks, hardBreak).
 */
export function htmlToLines(html) {
  const lines = [];
  const dropped = new Set();
  const marks = []; // open inline marks, outermost first: { tag, mark }
  const blocks = []; // open line-level tags, outermost first
  let content = [];
  let skipping = null;

  const lineTag = () => {
    for (let i = blocks.length - 1; i >= 0; i--) {
      const tag = blocks[i];
      if (tag === "li") return blocks.slice(0, i).reverse().find((t) => t === "ul" || t === "ol") ?? "ul";
      if (/^h[1-6]$/.test(tag)) return `h${Math.min(3, Number(tag[1]))}`;
      if (tag === "blockquote") return "quote";
    }
    return "p";
  };

  const flush = () => {
    // Hard breaks at either end of a line are just the editor's spacing.
    while (content[0]?.type === "hardBreak") content.shift();
    while (content.at(-1)?.type === "hardBreak") content.pop();
    if (content[0]?.type === "text") content[0] = { ...content[0], text: content[0].text.replace(/^\s+/, "") };
    const last = content.at(-1);
    if (last?.type === "text") content[content.length - 1] = { ...last, text: last.text.replace(/\s+$/, "") };
    content = content.filter((n) => n.type !== "text" || n.text.length > 0);
    if (content.some((n) => n.type === "text" && n.text.trim())) lines.push({ tag: lineTag(), content });
    content = [];
  };

  const pushText = (raw) => {
    const text = decode(raw).replace(/[\s\u200b\ufeff]+/g, " ");
    if (!text) return;
    // `mark: null` entries only keep an open/close pair matched (a repeated <b>, an unsafe link).
    const nodeMarks = marks.map((m) => m.mark).filter(Boolean);
    const prev = content.at(-1);
    if (prev?.type === "text" && sameMarks(prev.marks, nodeMarks)) {
      content[content.length - 1] = { ...prev, text: prev.text + text };
    } else {
      content.push(nodeMarks.length ? { type: "text", text, marks: nodeMarks } : { type: "text", text });
    }
  };

  const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)|</g;
  for (const m of (html ?? "").matchAll(TOKEN)) {
    const [whole, closing, rawTag, attrs, text] = m;
    if (whole.startsWith("<!--")) continue;
    if (text !== undefined || whole === "<") {
      if (!skipping) pushText(text ?? "<");
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (skipping) {
      if (closing && tag === skipping) skipping = null;
      continue;
    }
    if (SKIP_CONTENT.has(tag)) {
      if (!closing) skipping = tag;
      continue;
    }
    if (tag === "br") {
      content.push({ type: "hardBreak" });
      continue;
    }
    if (LINE_TAGS.has(tag)) {
      flush();
      if (closing) {
        const at = blocks.lastIndexOf(tag);
        if (at >= 0) blocks.splice(at);
      } else {
        blocks.push(tag);
      }
      continue;
    }
    if (MARK_TAGS[tag] || tag === "a") {
      if (closing) {
        const at = marks.map((x) => x.tag).lastIndexOf(tag);
        if (at >= 0) marks.splice(at, 1);
      } else if (tag === "a") {
        const href = attr(attrs, "href");
        if (href && SAFE_HREF.test(href.trim())) marks.push({ tag, mark: { type: "link", attrs: { href: href.trim() } } });
        else {
          marks.push({ tag, mark: null });
          if (href) dropped.add("a link that isn't a web or email address");
        }
      } else if (!marks.some((x) => x.mark?.type === MARK_TAGS[tag])) {
        marks.push({ tag, mark: { type: MARK_TAGS[tag] } });
      } else {
        marks.push({ tag, mark: null });
      }
      continue;
    }
    // span/font carry inline colour or size; other tags have no story equivalent.
    if (!closing) {
      if ((tag === "span" || tag === "font") && /\b(style|color|size|face)\s*=/i.test(attrs)) dropped.add("colour or size inside a text box");
      else if (tag === "img") dropped.add("an image inside a text box");
      else if (tag !== "span" && tag !== "font") dropped.add(`<${tag}> formatting`);
    }
  }
  flush();
  return { lines, dropped: [...dropped] };
}

/** Plain text of classic rich text, whitespace collapsed (for the "no words lost" check). */
export function htmlPlainText(html) {
  return htmlToLines(html)
    .lines.map((line) => line.content.map((n) => (n.type === "text" ? n.text : " ")).join(""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
