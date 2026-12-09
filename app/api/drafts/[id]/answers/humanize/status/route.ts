import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import {
  HumanizeAnswersStatusRequestSchema,
  type HumanizeAnswersStatus,
} from "@/lib/schemas/draft";
import { firstFailureMessage, keepsPlaceholders } from "@/lib/undetectable/answers";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { undetectableErrorResponse } from "@/lib/undetectable/route";

/**
 * POST /api/drafts/:id/answers/humanize/status — checks the Undetectable documents of a batch
 * of answers (FR-57). Every finished one replaces its answer, with Claude's answer kept in
 * `claudeAnswer`, all in one save so answers finishing together never overwrite each other.
 * A humanized answer that lost a [placeholder] isn't used. Asking again about a document already
 * saved changes nothing.
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/answers/humanize/status">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, HumanizeAnswersStatusRequestSchema);
    if (!parsed.ok) return parsed.response;

    const repo = draftRepoFor(auth.viewer);
    const draft = isUuid(id) ? await repo.get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    // Documents still to check: the question exists and doesn't show that document yet.
    const open = parsed.data.jobs.filter((job) =>
      draft.questions.some((q) => q.id === job.questionId && q.humanizeDocId !== job.docId),
    );
    let client: ReturnType<typeof getUndetectableClient>;
    try {
      client = getUndetectableClient();
    } catch (error) {
      return undetectableErrorResponse(error);
    }
    const results = await Promise.allSettled(open.map((job) => client.getDocument(job.docId)));

    const finished = new Map<string, { answer: string; docId: string }>();
    const pending: string[] = [];
    const failed: string[] = [];
    const errors: unknown[] = [];
    results.forEach((result, i) => {
      const job = open[i]!;
      if (result.status === "rejected") {
        failed.push(job.questionId);
        errors.push(result.reason);
        return;
      }
      const answer = result.value.output ? normalizeHumanizedBody(result.value.output) : "";
      if (answer) finished.set(job.questionId, { answer, docId: job.docId });
      else pending.push(job.questionId);
    });
    if (open.length > 0 && failed.length === open.length) {
      return undetectableErrorResponse(errors[0]);
    }

    const kept: string[] = [];
    let saved = draft;
    if (finished.size > 0) {
      // Read the draft again: Undetectable may have taken a while to answer.
      const latest = (await repo.get(draft.id)) ?? draft;
      saved = await repo.save({
        ...latest,
        questions: latest.questions.map((q) => {
          const done = finished.get(q.id);
          if (!done || q.claudeAnswer) return q;
          if (!keepsPlaceholders(q.answer, done.answer)) {
            kept.push(q.id);
            return q;
          }
          return { ...q, answer: done.answer, claudeAnswer: q.answer, humanizeDocId: done.docId };
        }),
        updatedAt: new Date().toISOString(),
      });
    }
    return Response.json({
      draft: saved,
      pending,
      kept,
      failed,
      message: firstFailureMessage(errors),
    } satisfies HumanizeAnswersStatus);
  },
);
