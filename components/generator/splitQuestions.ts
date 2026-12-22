/** "- ", "• ", "2. " or "3) " in front of a listed question. */
const LIST_MARKER = /^(?:[-*•–]|\d{1,2}[.)])\s+/;

/**
 * The questions typed or pasted into the "Add a question" box, one per line (FR-52). List
 * markers are dropped, and a line that only continues the one before stays with it: a limit such
 * as "(max 100 words)", or the rest of a question that was wrapped when it was copied.
 */
export function splitQuestions(text: string): string[] {
  const questions: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    const previous = questions.at(-1);
    const continues =
      line.startsWith("(") || (/^\p{Ll}/u.test(line) && !/[.?!:)]$/.test(previous ?? ""));
    if (previous !== undefined && continues) {
      questions[questions.length - 1] = `${previous} ${line}`;
    } else {
      questions.push(line.replace(LIST_MARKER, ""));
    }
  }
  return questions;
}
