import { checkHumanized, type CheckResult } from "@/lib/claude/checkHumanized";
import { toClaudeError } from "@/lib/claude/errors";
import { jsonError } from "@/lib/http/errors";
import { isUuid, requireViewer } from "@/lib/http/route";
import { extractBody } from "@/lib/letter/split";
import { buildHumanizedVersion, withNewVersion } from "@/lib/letter/versions";
import { draftRepoFor } from "@/lib/repos/drafts";
import { claudeModelOf, type HumanizeStatus } from "@/lib/schemas/draft";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { isDocumentId, undetectableErrorResponse } from "@/lib/undetectable/route";
import { withErrors } from "@/lib/http/handler";

/**
 * GET /api/humanize/:docId?draftId=…&versionId=… — one status check (FR-23). When Undetectable
 * has finished, Claude checks the text against the original body and corrects passages that lost
 * its meaning (FR-59). The result is saved as a `humanized` version of `versionId` (body
 * replaced, the rest assembled again), the draft's current version, and the draft is returned.
 * If the check fails nothing is saved, so an unchecked text is never shown. Asking again for a
 * finished document returns the same version instead of adding another.
 */
export const GET = withErrors(
  async (request: Request, ctx: RouteContext<"/api/humanize/[docId]">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { docId } = await ctx.params;
    const params = new URL(request.url).searchParams;
    const draftId = params.get("draftId") ?? "";
    const versionId = params.get("versionId") ?? "";
    if (!isDocumentId(docId) || !isUuid(draftId) || !isUuid(versionId)) {
      return jsonError(400, "invalid_request", "The humanize status request is not valid.");
    }

    const repo = draftRepoFor(auth.viewer);
    const draft = await repo.get(draftId);
    const source = draft?.versions.find((v) => v.id === versionId);
    if (!draft || !source) {
      return jsonError(404, "not_found", "This draft or version no longer exists.");
    }
    const done = (d: typeof draft) =>
      Response.json({ status: "done", draft: d } satisfies HumanizeStatus);
    if (draft.versions.some((v) => v.undetectableDocumentId === docId)) return done(draft);

    let output: string | null;
    try {
      ({ output } = await getUndetectableClient().getDocument(docId));
    } catch (error) {
      return undetectableErrorResponse(error);
    }
    const humanized = output ? normalizeHumanizedBody(output) : "";
    if (!humanized) return Response.json({ status: "pending" } satisfies HumanizeStatus);

    let checked: CheckResult;
    try {
      checked = await checkHumanized({
        model: claudeModelOf(draft),
        // What was sent to Undetectable: the body in the letter, which may have been edited.
        original: extractBody(source.fullText) || source.body,
        humanized,
      });
    } catch (error) {
      const e = toClaudeError(error);
      return jsonError(
        e.status,
        `humanize_check_${e.code}`,
        `The humanized text couldn't be checked against the Claude draft, so it isn't used. ${e.code === "refusal" ? "Try again." : e.message}`,
      );
    }

    // Read the draft again: the check takes a few seconds, and answers may have been saved.
    const latest = await repo.get(draftId);
    if (!latest) return jsonError(404, "not_found", "This draft or version no longer exists.");
    if (latest.versions.some((v) => v.undetectableDocumentId === docId)) return done(latest);
    const saved = await repo.save(
      withNewVersion(
        latest,
        buildHumanizedVersion(latest, source, checked.text, docId, {
          rawText: humanized,
          fixes: checked.fixes,
        }),
      ),
    );
    return done(saved);
  },
);
