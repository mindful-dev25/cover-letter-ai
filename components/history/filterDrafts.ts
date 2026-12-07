import type { DraftSummary } from "@/lib/schemas/draft";

/** Keeps drafts whose company or role contain every word of the query, any case (FR-40). */
export function filterDrafts(drafts: DraftSummary[], query: string): DraftSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return drafts;
  return drafts.filter((d) => {
    const haystack = `${d.company ?? ""} ${d.role ?? ""}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}
