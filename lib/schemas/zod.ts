import { z } from "zod";

// Zod checks whether it may compile validators with `new Function`. The Content Security
// Policy (lib/securityHeaders.ts) forbids that in the browser, so the check would be logged as
// a policy violation on every page. Plain (jitless) validation is fast enough for these forms.
z.config({ jitless: true });

export { z };
