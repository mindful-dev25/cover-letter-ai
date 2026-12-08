// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as draftsRoute from "@/app/api/drafts/route";
import * as loginRoute from "@/app/api/auth/login/route";
import { ConfigError } from "@/lib/config";
import { withErrors } from "@/lib/http/handler";
import { describeError, redact } from "@/lib/log";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { actAs, OWNER } from "./helpers/viewer";
import { notFound } from "next/navigation";

vi.mock("@/lib/auth/viewer", async (original) => {
  const { currentViewer } = await import("@/tests/unit/helpers/viewer");
  return {
    ...(await original<typeof import("@/lib/auth/viewer")>()),
    getViewer: async () => currentViewer(),
  };
});

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

let logged: string[];
beforeEach(() => {
  resetMemoryStores();
  actAs(OWNER);
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...args) => {
    logged.push(args.map(String).join(" "));
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const RESUME_TEXT = "Alex Example, 10 Secret Street, alex@example.com, salary 123456";

describe("withErrors", () => {
  it("answers an unexpected failure with { error, message } and logs no request contents", async () => {
    const handler = withErrors(async (request: Request) => {
      await request.text();
      throw new Error("storage exploded");
    });
    const response = await handler(
      new Request("http://x/api/resumes", { method: "POST", body: RESUME_TEXT }),
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "server_error",
      message: expect.stringContaining("Something went wrong on the server"),
    });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatch(/^POST \/api\/resumes failed: Error: storage exploded/);
    expect(logged[0]).not.toContain("Secret Street");
  });

  it("says when the server is misconfigured", async () => {
    const handler = withErrors(async () => {
      throw new ConfigError('STORAGE_DRIVER must be one of blobs, memory, file (got "x").');
    });
    const response = await handler(new Request("http://x/api/drafts"));
    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe("not_configured");
  });

  it("lets Next.js's own control-flow errors through", async () => {
    const handler = withErrors(async () => notFound());
    await expect(handler(new Request("http://x/api/drafts"))).rejects.toThrow();
    expect(logged).toHaveLength(0);
  });

  it("marks every answer as not cacheable, keeping one the handler chose", async () => {
    const ok = await withErrors(async () => Response.json({ ok: true }))(new Request("http://x"));
    expect(ok.headers.get("Cache-Control")).toBe("private, no-store");
    const failed = await withErrors(async () => {
      throw new Error("boom");
    })(new Request("http://x"));
    expect(failed.headers.get("Cache-Control")).toBe("private, no-store");
    const own = await withErrors(
      async () => new Response("x", { headers: { "Cache-Control": "no-cache" } }),
    )(new Request("http://x"));
    expect(own.headers.get("Cache-Control")).toBe("no-cache");
    // A read-only (fetched) answer is copied rather than failing.
    const fetched = await withErrors(async () => {
      const response = new Response("x");
      const readOnly = new Headers();
      readOnly.set = () => {
        throw new TypeError("immutable");
      };
      Object.defineProperty(response, "headers", { value: readOnly });
      return response;
    })(new Request("http://x"));
    expect(fetched.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await fetched.text()).toBe("x");
  });

  it("marks the real routes' answers as not cacheable", async () => {
    const response = await draftsRoute.GET(new Request("http://localhost/api/drafts"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("is used by the real routes: a storage failure is a JSON 500", async () => {
    vi.stubEnv("STORAGE_DRIVER", "nonsense");
    const response = await draftsRoute.GET(new Request("http://x/api/drafts"));
    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe("not_configured");
  });
});

describe("login body", () => {
  it("refuses an oversized body before reading the password", async () => {
    vi.stubEnv("APP_PASSWORD", "correct horse battery staple");
    const response = await loginRoute.POST(
      new Request("http://x/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password: "x".repeat(300_000) }),
      }),
    );
    expect(response.status).toBe(413);
    expect((await response.json()).error).toBe("too_large");
  });
});

describe("describeError", () => {
  it("logs the name, status, a short message and code locations only", () => {
    const error = Object.assign(new Error("Bad request"), {
      status: 400,
      requestBody: RESUME_TEXT,
      cause: Object.assign(new Error(RESUME_TEXT), { name: "InnerError" }),
    });
    const text = describeError(error);
    expect(text).toMatch(/^Error \(HTTP 400\): Bad request\n\s+at /);
    expect(text).toContain("caused by InnerError");
    expect(text).not.toContain("Secret Street");
  });

  it("describes non-errors without printing them", () => {
    expect(describeError({ resume: RESUME_TEXT })).toBe("Non-error value thrown (object).");
  });
});

describe("redact", () => {
  it("hides keys, bearer tokens and quoted input", () => {
    expect(redact("key sk-ant-api03-abcdefghijk is invalid")).toBe("key [redacted] is invalid");
    expect(redact("Authorization: Bearer abc.def")).toBe("Authorization: [redacted]");
    expect(redact(`Unexpected token 'H', "Hi Jane, I"... is not valid JSON`)).toBe(
      `Unexpected token 'H', "[…]"... is not valid JSON`,
    );
    expect(redact("too long: 250000 tokens > 200000 maximum")).toBe(
      "too long: 250000 tokens > 200000 maximum",
    );
  });
});
