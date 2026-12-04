/**
 * Finds the body inside a full letter, which may have been edited by hand (plan.md Phase 5):
 * everything between the greeting paragraph and the last "You can see my work at" paragraph.
 * The greeting may be reworded ("Hello Jane,") but must start the letter.
 */
export type LetterParts = { head: string; body: string; tail: string };

const GREETING = /^\s*(?:hi|hello|hey|dear|greetings)\b[^\n]*\n[ \t]*\n\s*/i;
const PORTFOLIO = /\s*\n[ \t]*\n[ \t]*you can see my work at\b/gi;

/** Returns null when the structure was changed so much that the body can't be found. */
export function splitLetter(fullText: string): LetterParts | null {
  const text = fullText.replace(/\r\n?/g, "\n");
  const greeting = GREETING.exec(text);
  if (!greeting) return null;
  const headEnd = greeting[0].length;
  const portfolio = [...text.matchAll(PORTFOLIO)].at(-1);
  if (!portfolio || portfolio.index < headEnd) return null;
  const body = text.slice(headEnd, portfolio.index).trim();
  if (!body) return null;
  return { head: text.slice(0, headEnd), body, tail: text.slice(portfolio.index) };
}

/** The body of a letter, or "" when it can't be found. */
export const extractBody = (fullText: string) => splitLetter(fullText)?.body ?? "";

/** Puts a new body in place of the old one, keeping everything around it. */
export function replaceBody(fullText: string, body: string): string | null {
  const parts = splitLetter(fullText);
  return parts ? `${parts.head}${body}${parts.tail}` : null;
}
