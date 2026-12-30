/**
 * Finds the parts of a full letter, which may have been edited by hand (plan.md Phase 5). The
 * greeting may be reworded ("Hello Jane,") but must start the letter. The link paragraph is the
 * last one with the portfolio address, or with any other address if that one was changed. The
 * body is everything between the two.
 */
export type LetterParts = {
  /** The greeting, up to the body. */
  head: string;
  body: string;
  /** The empty line between the body and the link paragraph. */
  gap: string;
  /** The paragraph with the portfolio link. */
  link: string;
  /** Everything after it. */
  tail: string;
};

const GREETING = /^\s*(?:hi|hello|hey|dear|greetings)\b[^\n]*\n[ \t]*\n\s*/i;
const PARAGRAPH = /\S[\s\S]*?(?=\s*\n[ \t]*\n|\s*$)/g;
const ANY_ADDRESS = /https?:\/\//i;

/** Returns null when the structure was changed so much that the body can't be found. */
export function splitLetter(fullText: string, portfolioUrl: string): LetterParts | null {
  const text = fullText.replace(/\r\n?/g, "\n");
  const greeting = GREETING.exec(text);
  if (!greeting) return null;
  const headEnd = greeting[0].length;
  const rest = text.slice(headEnd);
  const paragraphs = [...rest.matchAll(PARAGRAPH)];
  const link =
    paragraphs.findLast((p) => p[0].includes(portfolioUrl.trim())) ??
    paragraphs.findLast((p) => ANY_ADDRESS.test(p[0]));
  if (!link) return null;
  const body = rest.slice(0, link.index).trim();
  if (!body) return null;
  return {
    head: text.slice(0, headEnd),
    body,
    gap: rest.slice(body.length, link.index),
    link: link[0],
    tail: rest.slice(link.index + link[0].length),
  };
}

/** The body of a letter, or "" when it can't be found. */
export const extractBody = (fullText: string, portfolioUrl: string) =>
  splitLetter(fullText, portfolioUrl)?.body ?? "";

export const joinLetter = ({ head, body, gap, link, tail }: LetterParts) =>
  `${head}${body}${gap}${link}${tail}`;
