import { jsonError } from "@/lib/http/errors";
import { isUuid, requireViewer } from "@/lib/http/route";
import { buildHumanizedVersion, withNewVersion } from "@/lib/letter/versions";
import { draftRepoFor } from "@/lib/repos/drafts";
import type { HumanizeStatus } from "@/lib/schemas/draft";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { isDocumentId, undetectableErrorResponse } from "@/lib/undetectable/route";
import { withErrors } from "@/lib/http/handler";

/**
 * GET /api/humanize/:docId?draftId=…&versionId=… — one status check (FR-23). When Undetectable
 * has finished, saves a `humanized` version of `versionId` (body replaced, the rest assembled
 * again) as the draft's current version and returns the draft. Asking again for a finished
 * document returns the same version instead of adding another.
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
    const body = output ? normalizeHumanizedBody(output) : "";
    if (!body) return Response.json({ status: "pending" } satisfies HumanizeStatus);

    const saved = await repo.save(
      withNewVersion(draft, buildHumanizedVersion(draft, source, body, docId)),
    );
    return done(saved);
  },
);
