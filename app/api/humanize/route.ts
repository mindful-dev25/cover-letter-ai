import { jsonError } from "@/lib/http/errors";
import { parseJsonBody, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { splitLetter } from "@/lib/letter/split";
import { HumanizeRequestSchema } from "@/lib/schemas/draft";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { buildSubmitRequest, MIN_HUMANIZE_CHARS } from "@/lib/undetectable/options";
import { undetectableErrorResponse } from "@/lib/undetectable/route";
import { withErrors } from "@/lib/http/handler";

/**
 * POST /api/humanize — sends one version's body (and only the body, FR-21) to Undetectable AI
 * with the draft's humanizer settings and returns its document id. The browser then polls
 * `GET /api/humanize/:docId` (FR-23, NFR-3). Doesn't count toward the daily limit (FR-44).
 */
export const POST = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  const parsed = await parseJsonBody(request, HumanizeRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { draftId, versionId } = parsed.data;

  const draft = await draftRepoFor(auth.viewer).get(draftId);
  const version = draft?.versions.find((v) => v.id === versionId);
  if (!draft || !version) {
    return jsonError(404, "not_found", "This draft or version no longer exists.");
  }
  if (version.kind === "humanized") {
    return jsonError(409, "already_humanized", "This version is already humanized.");
  }
  // The body as it is in the letter now, which may have been edited by hand.
  const body = splitLetter(version.fullText, draft.portfolioUrl)?.body;
  if (!body) {
    return jsonError(
      422,
      "no_body",
      "Can't humanize this version: the greeting or the paragraph with your portfolio link was changed, so the body can't be found.",
    );
  }
  if (body.length < MIN_HUMANIZE_CHARS) {
    return jsonError(
      422,
      "too_short",
      `Not humanized: Undetectable AI needs at least ${MIN_HUMANIZE_CHARS} characters, and the body is shorter.`,
    );
  }

  try {
    const { id } = await getUndetectableClient().submit(
      buildSubmitRequest(body, draft.outputType, draft.humanize),
    );
    return Response.json({ docId: id }, { status: 202 });
  } catch (error) {
    return undetectableErrorResponse(error);
  }
});
