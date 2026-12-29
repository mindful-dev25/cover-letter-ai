import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import type { HumanizeStatus } from "@/lib/schemas/draft";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { isDocumentId, undetectableErrorResponse } from "@/lib/undetectable/route";

/**
 * GET /api/humanize/:docId?draftId=…&versionId=… — one status check (FR-23). `ready` means
 * Undetectable has finished and the text can be reviewed with `POST …/review` (FR-59); it isn't
 * sent along, so an unreviewed text is never shown. `done` means that has happened already.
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

    const draft = await draftRepoFor(auth.viewer).get(draftId);
    if (!draft?.versions.some((v) => v.id === versionId)) {
      return jsonError(404, "not_found", "This draft or version no longer exists.");
    }
    if (draft.versions.some((v) => v.undetectableDocumentId === docId)) {
      return Response.json({ status: "done", draft } satisfies HumanizeStatus);
    }

    try {
      const { output } = await getUndetectableClient().getDocument(docId);
      const finished = Boolean(output && normalizeHumanizedBody(output));
      return Response.json({ status: finished ? "ready" : "pending" } satisfies HumanizeStatus);
    } catch (error) {
      return undetectableErrorResponse(error);
    }
  },
);
