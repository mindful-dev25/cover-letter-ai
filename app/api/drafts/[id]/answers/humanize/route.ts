import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { HumanizeAnswersRequestSchema, type HumanizeAnswersStarted } from "@/lib/schemas/draft";
import { firstFailureMessage } from "@/lib/undetectable/answers";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { buildSubmitRequest, MIN_HUMANIZE_CHARS } from "@/lib/undetectable/options";
import { undetectableErrorResponse } from "@/lib/undetectable/route";

/**
 * POST /api/drafts/:id/answers/humanize — sends answers to Undetectable AI with the draft's
 * humanizer settings, all side by side, and returns a document id per answer (FR-57). The
 * browser then checks them with `POST …/humanize/status`. Answers already humanized are left
 * out; ones under Undetectable's minimum length are listed in `tooShort`. Doesn't count toward
 * the daily limit (FR-44).
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/answers/humanize">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, HumanizeAnswersRequestSchema);
    if (!parsed.ok) return parsed.response;

    const draft = isUuid(id) ? await draftRepoFor(auth.viewer).get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    const toSend = draft.questions.filter(
      (q) => parsed.data.questionIds.includes(q.id) && q.answer.trim() && !q.claudeAnswer,
    );
    const tooShort = toSend
      .filter((q) => q.answer.trim().length < MIN_HUMANIZE_CHARS)
      .map((q) => q.id);
    const ready = toSend.filter((q) => !tooShort.includes(q.id));
    if (ready.length === 0) {
      return Response.json(
        { jobs: [], tooShort, failed: [], message: null } satisfies HumanizeAnswersStarted,
        { status: 202 },
      );
    }

    let client: ReturnType<typeof getUndetectableClient>;
    try {
      client = getUndetectableClient();
    } catch (error) {
      return undetectableErrorResponse(error);
    }
    const results = await Promise.allSettled(
      ready.map((q) =>
        client.submit(buildSubmitRequest(q.answer.trim(), draft.outputType, draft.humanize)),
      ),
    );
    const jobs: HumanizeAnswersStarted["jobs"] = [];
    const failed: string[] = [];
    const errors: unknown[] = [];
    results.forEach((result, i) => {
      const questionId = ready[i]!.id;
      if (result.status === "fulfilled") jobs.push({ questionId, docId: result.value.id });
      else {
        failed.push(questionId);
        errors.push(result.reason);
      }
    });
    if (jobs.length === 0) return undetectableErrorResponse(errors[0]);
    return Response.json(
      {
        jobs,
        tooShort,
        failed,
        message: firstFailureMessage(errors),
      } satisfies HumanizeAnswersStarted,
      { status: 202 },
    );
  },
);
