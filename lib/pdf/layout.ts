/**
 * Pure layout helpers for the letter PDF (FR-35): text clean-up for the standard PDF fonts,
 * link detection, word wrapping and the paper size. No pdf-lib here, so they're easy to test.
 */

/** A run of text drawn in one style. `url` makes it a clickable link. */
export type Segment = { text: string; url: string | null; bold: boolean };
/** A word: usually one segment, more when punctuation sits next to a link ("site.com."). */
export type Word = Segment[];
export type Measure = (segment: Segment) => number;

// Characters that have a plain equivalent the standard fonts can draw.
const REPLACEMENTS: Record<string, string> = {
  " ": " ",
  " ": " ",
  " ": " ",
  "\t": " ",
  "‐": "-",
  "‑": "-",
  "−": "-",
  "→": "->",
  "​": "",
  "‍": "",
  "﻿": "",
};

/**
 * Keeps what the font can draw. Otherwise tries a plain replacement, then the letter without
 * its accent ("ł" can't be drawn, "ő" becomes "o"), and only then "?".
 */
export function toDrawable(text: string, canDraw: (char: string) => boolean): string {
  let out = "";
  for (const char of text) {
    if (canDraw(char)) out += char;
    else if (char in REPLACEMENTS) out += REPLACEMENTS[char];
    else {
      const base = char.normalize("NFD").replace(/\p{M}/gu, "");
      out += base && base !== char && [...base].every(canDraw) ? base : "?";
    }
  }
  return out;
}

const URL_CORE = /^(?:https?:\/\/|www\.)\S+$/i;

/** Splits one word into text and link parts: `(https://x.dev).` → "(", link, ")." */
export function splitWord(word: string, bold = false): Word {
  const match = /^([(["'“‘]*)(.*?)([.,;:!?)\]"'”’]*)$/.exec(word);
  const [lead, core, trail] = match ? [match[1]!, match[2]!, match[3]!] : ["", word, ""];
  if (!URL_CORE.test(core)) return [{ text: word, url: null, bold }];
  const url = /^www\./i.test(core) ? `https://${core}` : core;
  return [
    ...(lead ? [{ text: lead, url: null, bold }] : []),
    { text: core, url, bold },
    ...(trail ? [{ text: trail, url: null, bold }] : []),
  ];
}

export const wordsOf = (text: string, bold = false): Word[] =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => splitWord(w, bold));

const widthOf = (segments: Segment[], measure: Measure) =>
  segments.reduce((sum, s) => sum + measure(s), 0);

/** Joins neighbouring segments that share a style and link. */
function merge(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    const last = out.at(-1);
    if (last && last.url === s.url && last.bold === s.bold) last.text += s.text;
    else if (s.text) out.push({ ...s });
  }
  return out;
}

/** Breaks a word wider than the line, character by character, keeping each part's link. */
function breakWord(word: Word, maxWidth: number, measure: Measure): Segment[][] {
  const lines: Segment[][] = [];
  let line: Segment[] = [];
  for (const segment of word) {
    for (const char of segment.text) {
      const piece = { ...segment, text: char };
      if (line.length > 0 && widthOf([...line, piece], measure) > maxWidth) {
        lines.push(merge(line));
        line = [];
      }
      line.push(piece);
    }
  }
  if (line.length > 0) lines.push(merge(line));
  return lines;
}

/** Wraps words into lines no wider than `maxWidth`. An empty input gives one empty line. */
export function wrapWords(words: Word[], maxWidth: number, measure: Measure): Segment[][] {
  const lines: Segment[][] = [];
  let line: Segment[] = [];
  for (const word of words) {
    const space: Segment = { text: " ", url: null, bold: word[0]?.bold ?? false };
    const candidate = line.length > 0 ? [...line, space, ...word] : word;
    if (widthOf(candidate, measure) <= maxWidth) {
      line = merge(candidate);
      continue;
    }
    if (line.length > 0) lines.push(line);
    if (widthOf(word, measure) <= maxWidth) {
      line = merge(word);
    } else {
      const parts = breakWord(word, maxWidth, measure);
      lines.push(...parts.slice(0, -1));
      line = parts.at(-1) ?? [];
    }
  }
  lines.push(line);
  return lines;
}

// Regions that use US Letter; everyone else uses A4.
const LETTER_REGIONS = new Set([
  "US",
  "CA",
  "MX",
  "PH",
  "CL",
  "CO",
  "VE",
  "GT",
  "PR",
  "CR",
  "SV",
  "DO",
  "PA",
  "NI",
  "HN",
  "BZ",
]);

/** Letter for the US and nearby countries, A4 elsewhere (plan.md Phase 6). */
export function paperForLocale(locale: string | undefined): "letter" | "a4" {
  if (!locale) return "letter";
  try {
    const region = new Intl.Locale(locale).maximize().region;
    return region && !LETTER_REGIONS.has(region) ? "a4" : "letter";
  } catch {
    return "letter";
  }
}
