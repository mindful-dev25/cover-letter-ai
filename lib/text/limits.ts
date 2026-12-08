/** Word counts and stated length limits, shared by the server checks and the browser. */

export const countWords = (text: string) => text.split(/\s+/).filter((w) => /\w/.test(w)).length;

export type LengthLimit = { words: number } | { chars: number };

/** The length a question asks for: "(max 200 words)", "in 500 characters or less". */
export function statedLimit(question: string): LengthLimit | null {
  const match = /(\d[\d,]*)\s*(words?|characters?|chars?)\b/i.exec(question);
  const value = match ? Number(match[1]!.replace(/,/g, "")) : 0;
  if (!match || !Number.isFinite(value) || value <= 0) return null;
  return /^w/i.test(match[2]!) ? { words: value } : { chars: value };
}
