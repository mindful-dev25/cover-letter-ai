import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { HumanizeAnswersJobsSchema, type HumanizeAnswersStatus } from "@/lib/schemas/draft";
import { firstFailureMessage } from "@/lib/undetectable/answers";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { undetectableErrorResponse } from "@/lib/undetectable/route";

/**
 * POST /api/drafts/:id/answers/humanize/status — checks the Undetectable documents of a batch
 * of answers (FR-57): which are `ready` to be reviewed with `POST …/humanize/review`, which are
 * still `pending`, and which `failed`. Saves nothing.
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/answers/humanize/status">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, HumanizeAnswersJobsSchema);
    if (!parsed.ok) return parsed.response;

    const draft = isUuid(id) ? await draftRepoFor(auth.viewer).get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    // An answer whose question was removed meanwhile has nothing left to check.
    const open = parsed.data.jobs.filter((job) =>
      draft.questions.some((q) => q.id === job.questionId),
    );
    let client: ReturnType<typeof getUndetectableClient>;
    try {
      client = getUndetectableClient();
    } catch (error) {
      return undetectableErrorResponse(error);
    }
    const results = await Promise.allSettled(open.map((job) => client.getDocument(job.docId)));

    const status = { ready: [] as string[], pending: [] as string[], failed: [] as string[] };
    const errors: unknown[] = [];
    results.forEach((result, i) => {
      const { questionId } = open[i]!;
      if (result.status === "rejected") {
        status.failed.push(questionId);
        errors.push(result.reason);
        return;
      }
      const { output } = result.value;
      const finished = Boolean(output && normalizeHumanizedBody(output));
      status[finished ? "ready" : "pending"].push(questionId);
    });
    if (open.length > 0 && status.failed.length === open.length) {
      return undetectableErrorResponse(errors[0]);
    }
    return Response.json({
      ...status,
      message: firstFailureMessage(errors),
    } satisfies HumanizeAnswersStatus);
  },
);
