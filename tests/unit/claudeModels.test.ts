// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as modelsRoute from "@/app/api/models/route";
import { forgetModels, isOffered, listModels, modelOf } from "@/lib/claude/models";
import {
  ClaudeModelSchema,
  DEFAULT_MODEL,
  KNOWN_MODELS,
  modelFamily,
  modelLabel,
  pickModel,
} from "@/lib/schemas/draft";
import { listed, noEffort, noJson, pages } from "./helpers/models";
import { actAs, guest, OWNER } from "./helpers/viewer";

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
const list = vi.fn();
vi.mock("@/lib/claude/client", () => ({ getClaudeClient: () => ({ models: { list } }) }));

const OPUS = listed("claude-opus-5-5", "Opus 5.5", "2026-09-21");
const HAIKU = listed("claude-haiku-5-5", "Haiku 5.5", "2026-10-07");
const FABLE = listed("claude-fable-5-2", "Fable 5.2", "2026-11-20");
const NEWEST = listed("claude-opus-6", "Opus 6", "2027-03-01");
const GUEST = guest();
const offline = () => {
  throw new Error("offline");
};
const ids = async (...args: Parameters<typeof listModels>) =>
  (await listModels(...args)).map((m) => m.id);

beforeEach(() => {
  forgetModels();
  list.mockReset().mockImplementation(() => pages([OPUS, HAIKU, NEWEST, FABLE]));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("listModels", () => {
  it("offers only the newest model of each family, newest first (FR-13, CL-2)", async () => {
    expect(await listModels(OWNER)).toEqual([
      { id: "claude-opus-6", label: "Opus 6" },
      { id: "claude-fable-5-2", label: "Fable 5.2" },
      { id: "claude-haiku-5-5", label: "Haiku 5.5" },
    ]);
  });

  it("leaves out models that can't do what the app asks, or are on their way out", async () => {
    list.mockImplementation(() =>
      pages([
        OPUS,
        listed("claude-opus-7", "Opus 7", "2027-06-01", noJson),
        listed("claude-opus-8", "Opus 8", "2027-07-01", noEffort),
        listed("claude-sonnet-4", "Sonnet 4", "2025-05-22", { lifecycle: "deprecated" }),
        listed("claude-bare-1", "Bare 1", "2027-01-01", { capabilities: null }),
      ]),
    );
    expect(await ids(OWNER)).toEqual(["claude-opus-5-5"]);
  });

  it("offers guests no Fable, nor a family the app doesn't know", async () => {
    list.mockImplementation(() =>
      pages([NEWEST, FABLE, HAIKU, listed("claude-saga-1", "Saga 1", "2027-04-01")]),
    );
    expect(await ids(OWNER)).toHaveLength(4);
    expect(await ids(GUEST)).toEqual(["claude-opus-6", "claude-haiku-5-5"]);
  });

  it("asks Claude once an hour, so a new model appears without a restart", async () => {
    let now = 0;
    const clock = () => now;
    list.mockImplementationOnce(() => pages([OPUS]));
    expect(await ids(OWNER, clock)).toEqual(["claude-opus-5-5"]);
    now = 59 * 60_000;
    expect(await ids(GUEST, clock)).toEqual(["claude-opus-5-5"]);
    expect(list).toHaveBeenCalledTimes(1);
    now = 61 * 60_000;
    expect((await ids(OWNER, clock))[0]).toBe("claude-opus-6");
  });

  it("uses the app's own list when Claude can't be asked, and tries again soon", async () => {
    let now = 0;
    const clock = () => now;
    list.mockImplementationOnce(offline);
    expect(await listModels(OWNER, clock)).toEqual([...KNOWN_MODELS]);
    now = 61_000;
    expect((await ids(OWNER, clock))[0]).toBe("claude-opus-6");
    // A list that was loaded before is kept through a later failure.
    now += 61 * 60_000;
    list.mockImplementationOnce(offline);
    expect((await ids(OWNER, clock))[0]).toBe("claude-opus-6");
  });
});

describe("the model of a draft", () => {
  it("is kept while Claude has it, also when a newer one took its place in the list", async () => {
    expect(await modelOf(OWNER, { model: "claude-opus-5-5" })).toBe("claude-opus-5-5");
    expect(await isOffered(GUEST, "claude-opus-5-5")).toBe(true);
  });

  it("is replaced by the newest of its family once Claude no longer has it", async () => {
    expect(await isOffered(OWNER, "claude-haiku-3")).toBe(false);
    expect(await modelOf(OWNER, { model: "claude-haiku-3" })).toBe("claude-haiku-5-5");
    expect(await modelOf(OWNER, { model: "something else" })).toBe("claude-opus-6");
  });

  it("is never Fable for a guest, also when Claude can't be asked", async () => {
    expect(await isOffered(OWNER, "claude-fable-5-2")).toBe(true);
    for (const online of [true, false]) {
      forgetModels();
      if (!online) list.mockImplementation(offline);
      expect(await isOffered(GUEST, "claude-fable-5-2")).toBe(false);
      expect(await modelOf(GUEST, { model: "claude-fable-5-2" })).toMatch(/^claude-opus-/);
    }
  });

  it("isn't judged when Claude can't be asked", async () => {
    list.mockImplementation(offline);
    expect(await modelOf(OWNER, { model: "claude-opus-6" })).toBe("claude-opus-6");
    expect(await isOffered(GUEST, "claude-opus-6")).toBe(true);
    expect(await modelOf(OWNER, { model: "something else" })).toBe(DEFAULT_MODEL);
  });
});

describe("GET /api/models", () => {
  const get = async () =>
    (await (await modelsRoute.GET(new Request("http://localhost/api/models"))).json()) as object;

  it("shows Fable to the owner only", async () => {
    actAs(OWNER);
    expect(JSON.stringify(await get())).toContain("Fable");
    actAs(GUEST);
    expect(await get()).toEqual({
      models: [
        { id: "claude-opus-6", label: "Opus 6" },
        { id: "claude-haiku-5-5", label: "Haiku 5.5" },
      ],
    });
  });
});

describe("choosing and naming models", () => {
  it("moves a remembered model to the newest of its family, or else to the newest Opus", () => {
    const models = [
      { id: "claude-sonnet-7", label: "Sonnet 7" },
      { id: "claude-opus-7", label: "Opus 7" },
    ];
    expect(pickModel("claude-sonnet-7", models)).toBe("claude-sonnet-7");
    expect(pickModel("claude-sonnet-5-5", models)).toBe("claude-sonnet-7");
    expect(pickModel("claude-fable-5-2", models)).toBe("claude-opus-7");
    expect(pickModel("claude-fable-5-2", KNOWN_MODELS)).toBe(DEFAULT_MODEL);
    expect(pickModel("claude-opus-7", models.slice(0, 1))).toBe("claude-sonnet-7");
    expect(pickModel("claude-opus-7", [])).toBe(DEFAULT_MODEL);
  });

  it("names a model and its family from its id", () => {
    for (const { id, label } of KNOWN_MODELS) expect(modelLabel(id)).toBe(label);
    expect(modelLabel("claude-opus-6")).toBe("Opus 6");
    expect(modelLabel("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
    expect(modelLabel("claude-mystery")).toBe("claude-mystery");
    expect(modelFamily("claude-haiku-4-5-20251001")).toBe("haiku");
    expect(modelFamily("claude-3-opus")).toBe("claude-3-opus");
  });

  it("accepts only ids that look like a Claude model", () => {
    expect(ClaudeModelSchema.safeParse("claude-opus-6").success).toBe(true);
    for (const bad of ["", "gpt-5", "claude-", "claude-../x", "claude-Opus 6"]) {
      expect(ClaudeModelSchema.safeParse(bad).success).toBe(false);
    }
  });
});
