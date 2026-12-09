import { describe, expect, it } from "vitest";
import { htmlPlainText, htmlToLines } from "./htmlToBlocks";

const texts = (lines) => lines.map((l) => l.content.map((n) => (n.type === "text" ? n.text : "⏎")).join(""));

describe("htmlToLines", () => {
  it("turns contentEditable <div> lines into lines and skips blank ones", () => {
    const { lines, dropped } = htmlToLines("First line<div>Second&nbsp;line</div><div><br></div><div>Third &amp; last</div>");
    expect(texts(lines)).toEqual(["First line", "Second line", "Third & last"]);
    expect(lines.every((l) => l.tag === "p")).toBe(true);
    expect(dropped).toEqual([]);
  });

  it("keeps <br> inside a line as a hard break", () => {
    const { lines } = htmlToLines("Must-dos:<br>☐ Sunrise<br>☐ Market");
    expect(texts(lines)).toEqual(["Must-dos:⏎☐ Sunrise⏎☐ Market"]);
  });

  it("keeps bold, italic, underline and safe links as marks", () => {
    const { lines } = htmlToLines('A <b>bold <i>mix</i></b> and <a href="https://example.com">a link</a>');
    const nodes = lines[0].content;
    expect(nodes.find((n) => n.text === "mix").marks.map((m) => m.type)).toEqual(["bold", "italic"]);
    expect(nodes.find((n) => n.text === "a link").marks).toEqual([{ type: "link", attrs: { href: "https://example.com" } }]);
  });

  it("drops unsafe links and inline colours from the formatting, never the words", () => {
    const { lines, dropped } = htmlToLines('<span style="color:red">red</span> <a href="javascript:alert(1)">click</a>');
    expect(texts(lines)).toEqual(["red click"]);
    expect(lines[0].content.every((n) => !n.marks)).toBe(true);
    expect(dropped).toEqual(expect.arrayContaining(["colour or size inside a text box", "a link that isn't a web or email address"]));
  });

  it("reads headings, quotes and lists", () => {
    const { lines } = htmlToLines("<h1>Title</h1><blockquote>Said</blockquote><ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>");
    expect(lines.map((l) => l.tag)).toEqual(["h1", "quote", "ul", "ul", "ol"]);
  });

  it("ignores script and style contents", () => {
    expect(htmlPlainText("ok<script>bad()</script><style>.x{}</style> fine")).toBe("ok fine");
  });

  it("treats a stray < as text", () => {
    expect(htmlPlainText("a < b")).toBe("a < b");
  });
});
