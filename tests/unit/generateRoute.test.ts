// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as draftRoute from "@/app/api/drafts/[id]/route";
import * as generateRoute from "@/app/api/generate/route";
import * as resumeRoute from "@/app/api/resumes/[id]/route";
import * as usageRoute from "@/app/api/usage/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import { DEFAULT_HUMANIZE } from "@/lib/schemas/draft";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { forgetModels } from "@/lib/claude/models";
import { listed, pages } from "./helpers/models";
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

const create = vi.fn();
const list = vi.fn(() =>
  pages([
    listed("claude-opus-5-5", "Opus 5.5", "2026-09-21"),
    listed("claude-opus-6", "Opus 6", "2027-03-01"),
    listed("claude-fable-5-2", "Fable 5.2", "2026-11-20"),
  ]),
);
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } }, models: { list } }),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

const claudeReply = {
  stop_reason: "end_turn",
  content: [
    {
      type: "text",
      text: JSON.stringify({
        subject: "Application for Frontend Engineer – Acme",
        body: "I led the rebuild of Brightpath's dashboard in React. It cut load time by 40%. I'd love to do that for you.",
        company: "Acme",
        role: "Frontend Engineer",
        contact_name: "",
        portfolio_line: "If you'd like more before we talk, it's at {link}.",
      }),
    },
  ],
};

const JD = "Acme is hiring a Frontend Engineer to build accessible React interfaces. ".repeat(3);
let resumeId: string;
// Most tests run as a guest, who has the daily limit; the owner has none.
const GUEST = guest();

beforeEach(async () => {
  resetMemoryStores();
  forgetModels();
  actAs(GUEST);
  create.mockReset().mockResolvedValue(claudeReply);
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
  vi.stubEnv("DAILY_DRAFT_LIMIT", "3");
  const resume = await resumeRepoFor(GUEST).create({
    label: "Frontend",
    fileName: "frontend.pdf",
    extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
  });
  resumeId = resume.id;
});
afterEach(() => vi.unstubAllEnvs());

function generate(ip: string, body: Record<string, unknown> = {}) {
  return generateRoute.POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nf-client-connection-ip": ip },
      body: JSON.stringify({
        resumeId,
        jobDescription: JD,
        outputType: "email",
        model: "claude-opus-5-5",
        humanize: DEFAULT_HUMANIZE,
        ...body,
      }),
    }),
  );
}
const usage = async (ip: string) =>
  (
    await usageRoute.GET(
      new Request("http://localhost/api/usage", { headers: { "x-nf-client-connection-ip": ip } }),
    )
  ).json();

describe("POST /api/generate", () => {
  it("uses the model and effort asked for, and keeps them with the draft (FR-13)", async () => {
    const response = await generate("1.1.1.9", { model: "claude-opus-6", effort: "high" });
    expect((await response.json()).draft).toMatchObject({ model: "claude-opus-6", effort: "high" });
    expect(create.mock.calls.at(-1)![0]).toMatchObject({
      model: "claude-opus-6",
      output_config: { effort: "high" },
    });
    // A page opened before the app had an effort setting sends none.
    expect((await (await generate("1.1.1.9")).json()).draft.effort).toBe("medium");
  });

  it("refuses a model Claude doesn't offer, without asking Claude or using a draft", async () => {
    create.mockClear();
    const response = await generate("1.1.1.8", { model: "claude-retired-3" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("model_not_offered");
    expect((await generate("1.1.1.8", { model: "gpt-5" })).status).toBe(400);
    expect((await generate("1.1.1.8", { effort: "max" })).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    expect(await usage("1.1.1.8")).toMatchObject({ remaining: 3 });
  });

  it("writes with Fable for the owner, never for a guest", async () => {
    create.mockClear();
    const refused = await generate("1.1.1.6", { model: "claude-fable-5-2" });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe("model_not_offered");
    expect(create).not.toHaveBeenCalled();

    actAs(OWNER);
    const own = await resumeRepoFor(OWNER).create({
      label: "Mine",
      fileName: "mine.pdf",
      extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
    });
    const body = { model: "claude-fable-5-2", resumeId: own.id };
    expect((await generate("1.1.1.6", body)).status).toBe(201);
    expect(create.mock.calls.at(-1)![0].model).toBe("claude-fable-5-2");
  });

  it("suggests a lower effort when Claude takes too long", async () => {
    const slow = () => create.mockRejectedValueOnce(new Anthropic.APIConnectionTimeoutError());
    slow();
    const { message } = await (await generate("1.1.1.7", { effort: "high" })).json();
    expect(message).toBe("Claude took too long to answer. Try again, or pick a lower effort.");
    slow();
    expect((await (await generate("1.1.1.7", { effort: "low" })).json()).message).not.toMatch(
      /effort/,
    );
  });

  it("creates a draft with the assembled email (FR-17, acceptance 2)", async () => {
    const response = await generate("1.1.1.1");
    expect(response.status).toBe(201);
    const { draft, usage: after } = await response.json();
    expect(after).toEqual({ unlimited: false, limit: 3, remaining: 2, nextAvailableAt: null });
    expect(draft).toMatchObject({
      resumeId,
      applicantName: "Alex Example",
      company: "Acme",
      role: "Frontend Engineer",
      contactName: null,
      versions: [{ kind: "generated", subject: "Application for Frontend Engineer – Acme" }],
    });
    expect(draft.versions[0].fullText).toBe(
      "Hi Hiring Team,\n\nI led the rebuild of Brightpath's dashboard in React. It cut load time by 40%. I'd love to do that for you.\n\nIf you'd like more before we talk, it's at https://alex.example.com.\n\nThank you,\nAlex Example",
    );
    const stored = await draftRoute.GET(new Request("http://x"), {
      params: Promise.resolve({ id: draft.id }),
    });
    expect((await stored.json()).draft).toEqual(draft);
  });

  it("writes in the style of a writing sample and keeps it with the draft (FR-63)", async () => {
    const response = await generate("1.1.1.2", { voiceSample: " Hey team, quick one from me. " });
    const { draft } = await response.json();
    expect(draft.voiceSample).toBe("Hey team, quick one from me.");
    expect(create.mock.calls[0]![0].messages[0].content).toContain(
      "<writing_sample>\nHey team, quick one from me.\n</writing_sample>",
    );

    const without = await (await generate("1.1.1.2", { voiceSample: " " })).json();
    expect(without.draft).not.toHaveProperty("voiceSample");
    expect(create.mock.calls.at(-1)![0].messages[0].content).not.toContain("writing_sample");

    create.mockClear();
    expect((await generate("1.1.1.2", { voiceSample: "a".repeat(3001) })).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("asks again when a draft uses a number only the writing sample has (FR-61, FR-63)", async () => {
    // The usual reply says 40%, which neither the resume nor the job description mentions.
    await generate("1.1.1.3", { voiceSample: "We cut load time by 40% last year." });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![0].messages[0].content).toMatch(/rejected because .*40/);
  });

  it("refuses the 4th draft per IP without calling Claude (FR-47, acceptance 11)", async () => {
    for (let i = 0; i < 3; i++) expect((await generate("2.2.2.2")).status).toBe(201);
    create.mockClear();
    const refused = await generate("2.2.2.2");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(await refused.json()).toMatchObject({
      error: "daily_limit_reached",
      limit: 3,
      remaining: 0,
      nextAvailableAt: expect.any(String),
    });
    expect(create).not.toHaveBeenCalled();
    expect((await generate("3.3.3.3")).status).toBe(201);
    expect((await usage("2.2.2.2")).remaining).toBe(0);
  });

  it("has no limit for the owner, and still counts guests at the same IP", async () => {
    actAs(OWNER);
    const owned = await resumeRepoFor(OWNER).create({
      label: "Owner",
      fileName: "owner.pdf",
      extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
    });
    for (let i = 0; i < 5; i++) {
      const response = await generate("7.7.7.7", { resumeId: owned.id });
      expect(response.status).toBe(201);
      expect((await response.json()).usage).toEqual({
        unlimited: true,
        limit: null,
        remaining: null,
        nextAvailableAt: null,
      });
    }
    expect((await usage("7.7.7.7")).unlimited).toBe(true);
    actAs(GUEST);
    expect((await usage("7.7.7.7")).remaining).toBe(3);
  });

  it("keeps each guest's drafts apart from the owner's and other guests'", async () => {
    const { draft } = await (await generate("8.8.8.8")).json();
    expect(await draftRepoFor(GUEST).get(draft.id)).not.toBeNull();
    expect(await draftRepoFor(OWNER).get(draft.id)).toBeNull();
    expect(await draftRepoFor(OWNER).list()).toEqual([]);
    actAs(guest());
    const get = await draftRoute.GET(new Request("http://x"), {
      params: Promise.resolve({ id: draft.id }),
    });
    expect(get.status).toBe(404);
    // Another guest can't use this guest's resume either.
    expect((await generate("8.8.8.8")).status).toBe(404);
  });

  it("starts a new guest when no guest cookie arrives", async () => {
    actAs(null);
    setCookies.length = 0;
    // A new, empty space: the first guest's resume isn't there.
    const response = await generate("9.9.9.9");
    expect(response.status).toBe(404);
    expect(create).not.toHaveBeenCalled();
    expect(setCookies).toEqual([
      {
        name: "cla_guest",
        value: expect.stringMatching(/^[0-9a-f-]{36}$/),
        options: expect.objectContaining({ httpOnly: true }),
      },
    ]);
  });

  it("doesn't use a slot when Claude fails (FR-45)", async () => {
    create.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    const response = await generate("4.4.4.4");
    expect(response.status).toBe(422);
    expect((await response.json()).error).toBe("refusal");
    expect((await usage("4.4.4.4")).remaining).toBe(3);
  });

  it("validates input and the resume (NFR-5)", async () => {
    expect((await generate("5.5.5.5", { jobDescription: "too short" })).status).toBe(400);
    expect((await generate("5.5.5.5", { model: "gpt-4" })).status).toBe(400);
    expect((await generate("5.5.5.5", { resumeId: crypto.randomUUID() })).status).toBe(404);
    expect(create).not.toHaveBeenCalled();
    expect((await usage("5.5.5.5")).remaining).toBe(3);
  });

  it("keeps drafts when their resume is deleted (FR-11)", async () => {
    const { draft } = await (await generate("6.6.6.6")).json();
    const ctx = { params: Promise.resolve({ id: resumeId }) };
    expect((await resumeRoute.DELETE(new Request("http://x"), ctx)).status).toBe(204);
    const stored = await draftRoute.GET(new Request("http://x"), {
      params: Promise.resolve({ id: draft.id }),
    });
    expect((await stored.json()).draft).toMatchObject({
      resumeId: null,
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
    });
  });
});
