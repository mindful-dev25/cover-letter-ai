// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as item from "@/app/api/resumes/[id]/route";
import * as collection from "@/app/api/resumes/route";
import { createResumeRepo } from "@/lib/repos/resumes";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { actAs, guest, OWNER, setCookies } from "./helpers/viewer";

vi.mock("next/headers", async () => {
  const { cookieJar } = await import("@/tests/unit/helpers/viewer");
  return { cookies: async () => cookieJar };
});

vi.mock("@/lib/auth/viewer", async (original) => {
  const { currentViewer } = await import("@/tests/unit/helpers/viewer");
  return {
    ...(await original<typeof import("@/lib/auth/viewer")>()),
    getViewer: async () => currentViewer(),
  };
});

// connection() needs a Next.js request scope, which direct handler calls don't have.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

// Handlers are called directly; `actAs` picks the owner or a guest (helpers/viewer.ts).
beforeEach(() => {
  resetMemoryStores();
  actAs(OWNER);
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
});
afterEach(() => vi.unstubAllEnvs());

const valid = {
  label: "Frontend",
  fileName: "frontend.pdf",
  extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
  applicantName: "Alex Example",
  portfolioUrl: "https://alex.example.com",
};

const json = (method: string, body: unknown, url = "http://localhost/api/resumes") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("resume API", () => {
  it("creates, lists, updates and deletes", async () => {
    const created = await collection.POST(json("POST", valid));
    expect(created.status).toBe(201);
    const { resume } = await created.json();

    const list = await (await collection.GET(new Request("http://localhost/api/resumes"))).json();
    expect(list.resumes).toHaveLength(1);

    const patched = await item.PATCH(json("PATCH", { label: "Renamed" }), ctx(resume.id));
    expect((await patched.json()).resume.label).toBe("Renamed");

    expect((await item.DELETE(new Request("http://x"), ctx(resume.id))).status).toBe(204);
    expect((await item.GET(new Request("http://x"), ctx(resume.id))).status).toBe(404);
  });

  it("returns field errors for invalid input", async () => {
    const response = await collection.POST(json("POST", { ...valid, portfolioUrl: "nope" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "invalid_request",
      fieldErrors: { portfolioUrl: expect.any(String) },
    });
  });

  it("rejects bad JSON and oversized bodies", async () => {
    expect((await collection.POST(json("POST", "{oops"))).status).toBe(400);
    const huge = { ...valid, extractedText: "x".repeat(300_000) };
    expect((await collection.POST(json("POST", huge))).status).toBe(413);
  });

  it("answers 404 for ids that are not UUIDs", async () => {
    expect((await item.GET(new Request("http://x"), ctx("../etc/passwd"))).status).toBe(404);
    expect((await item.PATCH(json("PATCH", { label: "x" }), ctx("nope"))).status).toBe(404);
  });

  it("starts a new guest, with an empty list, when no guest cookie arrives", async () => {
    await createResumeRepo().create(valid);
    actAs(null);
    setCookies.length = 0;
    const response = await collection.GET(new Request("http://localhost/api/resumes"));
    expect(response.status).toBe(200);
    expect((await response.json()).resumes).toEqual([]);
    expect(setCookies.map((c) => c.name)).toEqual(["cla_guest"]);
  });

  it("keeps a guest's resumes apart from the owner's", async () => {
    await createResumeRepo().create(valid);
    actAs(guest());
    expect(
      (await (await collection.GET(new Request("http://localhost/api/resumes"))).json()).resumes,
    ).toEqual([]);
  });
});
