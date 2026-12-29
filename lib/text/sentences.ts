// Abbreviations whose dot doesn't end a sentence.
const ENDS_WITH_ABBREVIATION =
  /\b(?:e\.g|i\.e|etc|vs|approx|Mr|Mrs|Ms|Dr|Prof|Inc|Ltd|Co|Corp|Jr|Sr|St|No|U\.S|U\.K)\.$/i;
const SENTENCE_END = /[.!?]["'”’)\]]*\s+/g;

/**
 * The sentences of a text: runs ending in . ! or ? (or the end of the text), with their
 * punctuation. A run without any letter or digit, such as a stray dash, stays with the sentence
 * before it, so nothing of the text is lost.
 */
export function splitSentences(text: string): string[] {
  const source = text.trim();
  const sentences: string[] = [];
  const add = (part: string) => {
    if (!part) return;
    if (/\w/.test(part) || sentences.length === 0) sentences.push(part);
    else sentences[sentences.length - 1] += ` ${part}`;
  };
  let from = 0;
  for (const match of source.matchAll(SENTENCE_END)) {
    if (ENDS_WITH_ABBREVIATION.test(source.slice(from, match.index + 1))) continue;
    const next = match.index + match[0].length;
    add(source.slice(from, next).trim());
    from = next;
  }
  add(source.slice(from).trim());
  return sentences.filter((s) => /\w/.test(s));
}
