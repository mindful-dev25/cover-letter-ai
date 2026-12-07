import { describe, expect, it } from "vitest";
import {
  paperForLocale,
  splitWord,
  toDrawable,
  wordsOf,
  wrapWords,
  type Segment,
} from "@/lib/pdf/layout";

// One unit per character keeps widths easy to reason about.
const measure = (s: Segment) => s.text.length;
const text = (lines: Segment[][]) => lines.map((l) => l.map((s) => s.text).join(""));

describe("toDrawable", () => {
  const latin1 = (c: string) => c.charCodeAt(0) < 256 || "–—’“”…".includes(c);
  it("keeps drawable text, replaces lookalikes, strips accents, then uses ?", () => {
    expect(toDrawable("Café – “ok”…", latin1)).toBe("Café – “ok”…");
    // Narrow no-break space, non-breaking hyphen, zero-width space.
    expect(toDrawable("a\u202fb\u2011c\u200bd", latin1)).toBe("a b-cd");
    expect(toDrawable("Đ ő Ł 😀", latin1)).toBe("? o ? ?");
  });
});

describe("splitWord", () => {
  it("finds links and keeps punctuation outside them", () => {
    expect(splitWord("https://x.dev.")).toEqual([
      { text: "https://x.dev", url: "https://x.dev", bold: false },
      { text: ".", url: null, bold: false },
    ]);
    expect(splitWord("(www.x.dev)")).toEqual([
      { text: "(", url: null, bold: false },
      { text: "www.x.dev", url: "https://www.x.dev", bold: false },
      { text: ")", url: null, bold: false },
    ]);
    expect(splitWord("x.dev")).toEqual([{ text: "x.dev", url: null, bold: false }]);
  });
});

describe("wrapWords", () => {
  it("wraps at spaces", () => {
    expect(text(wrapWords(wordsOf("one two three four"), 9, measure))).toEqual([
      "one two",
      "three",
      "four",
    ]);
  });

  it("gives one empty line for a blank line", () => {
    expect(text(wrapWords([], 10, measure))).toEqual([""]);
  });

  it("breaks a word longer than the line and keeps the link on every part", () => {
    const lines = wrapWords(wordsOf("see https://example.com/abc."), 10, measure);
    expect(text(lines)).toEqual(["see", "https://ex", "ample.com/", "abc."]);
    expect(lines[1]).toEqual([{ text: "https://ex", url: "https://example.com/abc", bold: false }]);
    expect(lines[3]).toEqual([
      { text: "abc", url: "https://example.com/abc", bold: false },
      { text: ".", url: null, bold: false },
    ]);
  });
});

describe("paperForLocale", () => {
  it("uses Letter in the US and nearby, A4 elsewhere", () => {
    expect(paperForLocale("en-US")).toBe("letter");
    expect(paperForLocale("en")).toBe("letter");
    expect(paperForLocale("es-MX")).toBe("letter");
    expect(paperForLocale("en-GB")).toBe("a4");
    expect(paperForLocale("de")).toBe("a4");
    expect(paperForLocale(undefined)).toBe("letter");
    expect(paperForLocale("not a locale!")).toBe("letter");
  });
});
