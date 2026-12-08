import { unstable_rethrow } from "next/navigation";
import { ConfigError } from "@/lib/config";
import { logError } from "@/lib/log";
import { jsonError } from "./errors";

/**
 * API answers depend on who is asking (the owner or one guest), so no browser or CDN may keep a
 * copy. Without this header Netlify's CDN may cache a GET answer for everyone, cookies or not:
 * a list fetched once would come back unchanged, even to another visitor.
 */
export const API_CACHE_CONTROL = "private, no-store";

function noStore(response: Response): Response {
  if (!response.headers.has("Cache-Control")) {
    try {
      response.headers.set("Cache-Control", API_CACHE_CONTROL);
    } catch {
      // Headers of a passed-through fetch answer are read-only; copy it.
      const copy = new Response(response.body, response);
      copy.headers.set("Cache-Control", API_CACHE_CONTROL);
      return copy;
    }
  }
  return response;
}

/**
 * Wraps a route handler so an unexpected failure (storage down, a bug) still answers with the
 * app's `{ error, message }` shape (NFR-6) instead of an empty 500, and is logged without the
 * request's contents. Next.js's own control-flow errors are rethrown untouched. Every answer is
 * marked as not cacheable (see API_CACHE_CONTROL).
 */
export function withErrors<Args extends [Request, ...unknown[]]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return noStore(await handler(...args));
    } catch (error) {
      unstable_rethrow(error);
      const [request] = args;
      logError(`${request.method} ${new URL(request.url).pathname}`, error);
      if (error instanceof ConfigError) {
        return noStore(
          jsonError(
            500,
            "not_configured",
            "The server isn't set up correctly. Check the environment variables in Netlify.",
          ),
        );
      }
      return noStore(
        jsonError(
          500,
          "server_error",
          "Something went wrong on the server. Your work on this page is kept; try again.",
        ),
      );
    }
  };
}
