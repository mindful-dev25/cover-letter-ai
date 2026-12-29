import type { DraftQuestion } from "@/lib/schemas/draft";

/**
 * The questions as the browser sent them, with the reviews saved for answers that still show the
 * same humanized document (FR-60). The browser doesn't send reviews back.
 */
export function withReviews(
  incoming: readonly DraftQuestion[],
  saved: readonly DraftQuestion[],
): DraftQuestion[] {
  return incoming.map((q) => {
    const review = saved.find((s) => s.id === q.id && s.humanizeDocId === q.humanizeDocId)?.review;
    return q.humanizeDocId && review ? { ...q, review } : q;
  });
}
