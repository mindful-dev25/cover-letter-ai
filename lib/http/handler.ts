import { unstable_rethrow } from "next/navigation";
import { ConfigError } from "@/lib/config";
import { logError } from "@/lib/log";
import { jsonError } from "./errors";

/**
 * Wraps a route handler so an unexpected failure (storage down, a bug) still answers with the
 * app's `{ error, message }` shape (NFR-6) instead of an empty 500, and is logged without the
 * request's contents. Next.js's own control-flow errors are rethrown untouched.
 */
export function withErrors<Args extends [Request, ...unknown[]]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      unstable_rethrow(error);
      const [request] = args;
      logError(`${request.method} ${new URL(request.url).pathname}`, error);
      if (error instanceof ConfigError) {
        return jsonError(
          500,
          "not_configured",
          "The server isn't set up correctly. Check the environment variables in Netlify.",
        );
      }
      return jsonError(
        500,
        "server_error",
        "Something went wrong on the server. Your work on this page is kept; try again.",
      );
    }
  };
}
