import { areTestSettingsAllowed, getStorageDriver } from "@/lib/config";
import { jsonError } from "@/lib/http/errors";
import { requireAuth } from "@/lib/http/route";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { withErrors } from "@/lib/http/handler";

/**
 * POST /api/test/reset — end-to-end tests only: empties the in-memory resumes, drafts and usage
 * stores (login data is kept). Exists only with STORAGE_DRIVER=memory and ALLOW_TEST_SETTINGS=1,
 * which the startup guard never allows on Netlify.
 */
export const POST = withErrors(async (request: Request) => {
  if (getStorageDriver() !== "memory" || !areTestSettingsAllowed()) {
    return jsonError(404, "not_found", "Not found.");
  }
  const denied = await requireAuth(request);
  if (denied) return denied;
  resetMemoryStores(["resumes", "drafts", "usage"]);
  return new Response(null, { status: 204 });
});
