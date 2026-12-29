import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { withReviews } from "@/lib/letter/questions";
import { draftRepoFor } from "@/lib/repos/drafts";
import { SaveQuestionsRequestSchema } from "@/lib/schemas/draft";

/**
 * PUT /api/drafts/:id/questions — saves the draft's application questions and answers as the
 * applicant edited them: added, removed, reworded or with a changed answer (FR-52, FR-54).
 * No Claude call, so it doesn't count toward the daily limit.
 */
export const PUT = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/questions">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, SaveQuestionsRequestSchema);
    if (!parsed.ok) return parsed.response;

    const repo = draftRepoFor(auth.viewer);
    const draft = isUuid(id) ? await repo.get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    const saved = await repo.save({
      ...draft,
      questions: withReviews(parsed.data.questions, draft.questions),
      updatedAt: new Date().toISOString(),
    });
    return Response.json({ draft: saved });
  },
);
