/**
 * Facts a program can compare without understanding the text: numbers, and names written with
 * inner capitals (MCP, RAG, GraphQL). Used around Claude's review of a humanized text (FR-59).
 */

const NUMBER_WORDS: Record<string, string> = {
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  fifteen: "15",
  twenty: "20",
  thirty: "30",
  forty: "40",
  fifty: "50",
  hundred: "100",
};
// A number, with a "K", "M" or "million" after it if there is one.
const NUMBER = /(\d[\d,]*(?:\.\d+)?)(?:\s?(thousand|million|billion)\b|([KkMB])(?![A-Za-z]))?/g;
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 };
const WORD = /[a-z]+/g;

/** The numbers written in digits, each as written and in full: "8K" is "8" and "8000". */
const digitsIn = (text: string): Array<{ written: string; forms: string[] }> =>
  [...text.matchAll(NUMBER)].map(([written, digits, word, letter]) => {
    const value = Number(digits!.replace(/,/g, ""));
    const unit = (word ?? letter)?.toLowerCase();
    const full = unit ? value * (SCALE[unit] ?? 1e9) : value;
    return { written, forms: [...new Set([String(value), String(Math.round(full * 100) / 100)])] };
  });

/** All numbers of a text, also those written as words, so "four" and "4" are the same. */
function numbersIn(text: string): Set<string> {
  const words = [...text.toLowerCase().matchAll(WORD)].flatMap((m) => NUMBER_WORDS[m[0]] ?? []);
  return new Set([...digitsIn(text).flatMap((n) => n.forms), ...words]);
}

// Two capitals in a row (MCP, PII, GCP), or a capital after a small letter (GraphQL, LangChain).
const TERM = /\b(?=\w*(?:[A-Z]{2}|[a-z][A-Z]))[A-Za-z][A-Za-z0-9]*\b/g;
/** Capitals anyone may write without claiming something the resume doesn't say. */
const COMMON = new Set(
  "AI AM API CEO CV FAQ HR ID IT KPI OK PDF PM TV UI UK URL US USA UX".split(" "),
);
const singular = (term: string) => term.replace(/^([A-Z0-9]{2,})s$/, "$1");

/** Acronyms and names with inner capitals, without a plural s: "MCPs" is "MCP". */
const termsIn = (text: string) => new Set([...text.matchAll(TERM)].map((m) => singular(m[0])));
/** Every word of a text in capitals, to find a term however it is written there. */
const wordsIn = (text: string) =>
  new Set([...text.matchAll(/[A-Za-z][A-Za-z0-9]*/g)].map((m) => singular(m[0]).toUpperCase()));

/** Numbers and terms of `text` that `source` doesn't have. */
function missingFrom(text: string, source: string): string[] {
  const numbers = numbersIn(source);
  const words = wordsIn(source);
  return [
    ...new Set([
      ...digitsIn(text)
        .filter((n) => !n.forms.some((form) => numbers.has(form)))
        .map((n) => n.written),
      ...[...termsIn(text)].filter((t) => !words.has(t.toUpperCase())),
    ]),
  ];
}

/** Numbers and terms a text has that none of its sources do. */
export const unknownFacts = (text: string, sources: readonly string[]): string[] =>
  missingFrom(text, sources.join("\n")).filter((fact) => !COMMON.has(fact));

/** Numbers and terms of the original that a rewritten text no longer has. */
export const lostFacts = (original: string, text: string): string[] => missingFrom(original, text);
