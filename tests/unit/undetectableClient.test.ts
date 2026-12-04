// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createUndetectableClient } from "@/lib/undetectable/client";
import { UndetectableError } from "@/lib/undetectable/errors";
import {
  buildSubmitRequest,
  normalizeHumanizedBody,
  PURPOSE_BY_OUTPUT_TYPE,
} from "@/lib/undetectable/options";
import { DEFAULT_HUMANIZE } from "@/lib/schemas/draft";

const BASE = "https://humanize.example";
const json = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

function client(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) =>
    respond(String(url), init ?? {}),
  );
  return {
    fetch,
    api: createUndetectableClient({ apiKey: "secret-key", baseUrl: BASE, fetch: fetch as never }),
  };
}

async function failure(promise: Promise<unknown>): Promise<UndetectableError> {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(UndetectableError);
  return error as UndetectableError;
}

const request = buildSubmitRequest(
  "I led the rebuild of a dashboard in React. It cut load time by 40%.",
  "cover_letter",
  DEFAULT_HUMANIZE,
);

describe("buildSubmitRequest", () => {
  it("sends only the body and derives the purpose from the output type (FR-21, FR-22)", () => {
    expect(request).toEqual({
      content: "I led the rebuild of a dashboard in React. It cut load time by 40%.",
      readability: "University",
      purpose: "Cover Letter",
      strength: "Balanced",
      model: "v11",
    });
    expect(PURPOSE_BY_OUTPUT_TYPE.email).toBe("Business Material");
  });

  it("tidies the humanized output into one paragraph", () => {
    expect(normalizeHumanizedBody("  One line.\n\nTwo  lines.\n")).toBe("One line. Two lines.");
  });
});

describe("createUndetectableClient", () => {
  it("submits with the apikey header and JSON body (FR-22)", async () => {
    const { api, fetch } = client(() => json(200, { status: "ok", id: "doc-1" }));
    expect(await api.submit(request)).toEqual({ id: "doc-1" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/submit`);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ apikey: "secret-key" });
    expect(JSON.parse(String(init?.body))).toEqual(request);
  });

  it("reads a document: null while pending, the text when done (FR-23)", async () => {
    const answers = [
      { id: "doc-1", output: null },
      { id: "doc-1" },
      { output: "  " },
      { output: "Done." },
    ];
    const { api, fetch } = client(() => json(200, answers.shift()));
    for (let i = 0; i < 3; i++) expect(await api.getDocument("doc-1")).toEqual({ output: null });
    expect(await api.getDocument("doc-1")).toEqual({ output: "Done." });
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/document`);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({ id: "doc-1" });
  });

  it("reads the credit balance with a GET (FR-27)", async () => {
    const { api, fetch } = client(() =>
      json(200, { baseCredits: 100, boostCredits: "20", credits: 120 }),
    );
    expect(await api.getCredits()).toEqual({ baseCredits: 100, boostCredits: 20, credits: 120 });
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/check-user-credits`);
    expect(fetch.mock.calls[0]![1]?.method).toBe("GET");
  });

  it.each([
    [401, "", "auth"],
    [402, "", "no_credits"],
    [400, '{"error":"Insufficient credits"}', "no_credits"],
    [429, "", "rate_limited"],
    [500, "", "unavailable"],
    [503, "", "unavailable"],
    [400, '{"error":"content too short"}', "bad_request"],
  ])("maps HTTP %i %s to %s (FR-25)", async (status, body, code) => {
    const { api } = client(() => json(status, body));
    const error = await failure(api.submit(request));
    expect(error.code).toBe(code);
    expect(error.message).not.toContain("secret-key");
  });

  it("treats a 200 with an “Insufficient credits” message as out of credits", async () => {
    const { api } = client(() => json(200, { error: "Insufficient credits" }));
    expect((await failure(api.submit(request))).code).toBe("no_credits");
  });

  it("rejects answers it doesn't understand", async () => {
    const { api } = client(() => json(200, "<html>"));
    expect((await failure(api.submit(request))).code).toBe("invalid_response");
    const { api: other } = client(() => json(200, { status: "ok" }));
    expect((await failure(other.submit(request))).code).toBe("invalid_response");
  });

  it("maps network failures and timeouts", async () => {
    const { api } = client(() => {
      throw new TypeError("fetch failed");
    });
    expect((await failure(api.submit(request))).code).toBe("connection");
    const { api: slow } = client(() => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    expect((await failure(slow.getDocument("doc-1"))).code).toBe("timeout");
  });
});
