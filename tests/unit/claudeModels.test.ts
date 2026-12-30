// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as modelsRoute from "@/app/api/models/route";
import { forgetModels, isOffered, listModels, modelOf } from "@/lib/claude/models";
import {
  ClaudeModelSchema,
  DEFAULT_MODEL,
  KNOWN_MODELS,
  modelLabel,
  pickModel,
} from "@/lib/schemas/draft";
import { listed, noEffort, noJson, pages } from "./helpers/models";
import { actAs, guest } from "./helpers/viewer";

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
const NEWEST = listed("claude-opus-6", "Opus 6", "2027-03-01");

beforeEach(() => {
  forgetModels();
  list.mockReset().mockImplementation(() => pages([OPUS, NEWEST]));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("listModels", () => {
  it("offers every model Claude lists that the app can use, newest first (FR-13, CL-2)", async () => {
    list.mockImplementation(() =>
      pages([
        OPUS,
        listed("claude-haiku-4-5-20251001", "Haiku 4.5", "2025-10-15", noEffort),
        listed("claude-other-1", "Other 1", "2027-01-01", noJson),
        listed("claude-opus-4-5-20251101", "Opus 4.5", "2025-11-24", { lifecycle: "deprecated" }),
        listed("claude-bare-1", "Bare 1", "2027-01-01", { capabilities: null }),
        NEWEST,
      ]),
    );
    expect(await listModels()).toEqual({
      live: true,
      models: [
        { id: "claude-opus-6", label: "Opus 6" },
        { id: "claude-opus-5-5", label: "Opus 5.5" },
      ],
    });
  });

  it("asks Claude once an hour, so a new model appears without a restart", async () => {
    let now = 0;
    const clock = () => now;
    list.mockImplementationOnce(() => pages([OPUS]));
    expect((await listModels(clock)).models).toHaveLength(1);
    now = 59 * 60_000;
    expect((await listModels(clock)).models).toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(1);
    now = 61 * 60_000;
    expect((await listModels(clock)).models[0]!.id).toBe("claude-opus-6");
  });

  it("uses the app's own list when Claude can't be asked, and tries again soon", async () => {
    let now = 0;
    const clock = () => now;
    list.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    expect(await listModels(clock)).toEqual({ live: false, models: [...KNOWN_MODELS] });
    now = 61_000;
    expect((await listModels(clock)).live).toBe(true);
    // A list that was loaded before is kept through a later failure.
    now += 61 * 60_000;
    list.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    expect((await listModels(clock)).models[0]!.id).toBe("claude-opus-6");
  });
});

describe("the model of a draft", () => {
  it("is kept while Claude offers it, and replaced by the default after that", async () => {
    expect(await modelOf({ model: "claude-opus-6" })).toBe("claude-opus-6");
    expect(await modelOf({ model: "claude-retired-3" })).toBe(DEFAULT_MODEL);
    expect(await isOffered("claude-opus-6")).toBe(true);
    expect(await isOffered("claude-retired-3")).toBe(false);
  });

  it("isn't judged when Claude can't be asked", async () => {
    list.mockImplementation(() => {
      throw new Error("offline");
    });
    expect(await modelOf({ model: "claude-opus-6" })).toBe("claude-opus-6");
    expect(await isOffered("claude-opus-6")).toBe(true);
    expect(await modelOf({ model: "something else" })).toBe(DEFAULT_MODEL);
  });
});

describe("GET /api/models", () => {
  it("answers guests too, who also choose a model", async () => {
    actAs(guest());
    const response = await modelsRoute.GET(new Request("http://localhost/api/models"));
    expect(response.status).toBe(200);
    expect((await response.json()).models[0]).toEqual({ id: "claude-opus-6", label: "Opus 6" });
  });
});

describe("choosing and naming models", () => {
  it("falls back to the default, or to the newest when that is gone too", () => {
    const models = [
      { id: "claude-opus-7", label: "Opus 7" },
      { id: "claude-opus-6", label: "Opus 6" },
    ];
    expect(pickModel("claude-opus-6", models)).toBe("claude-opus-6");
    expect(pickModel("claude-opus-5", models)).toBe("claude-opus-7");
    expect(pickModel("claude-opus-5", KNOWN_MODELS)).toBe(DEFAULT_MODEL);
  });

  it("names a model from its id", () => {
    for (const { id, label } of KNOWN_MODELS) expect(modelLabel(id)).toBe(label);
    expect(modelLabel("claude-opus-6")).toBe("Opus 6");
    expect(modelLabel("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
    expect(modelLabel("claude-mystery")).toBe("claude-mystery");
  });

  it("accepts only ids that look like a Claude model", () => {
    expect(ClaudeModelSchema.safeParse("claude-opus-6").success).toBe(true);
    for (const bad of ["", "gpt-5", "claude-", "claude-../x", "claude-Opus 6"]) {
      expect(ClaudeModelSchema.safeParse(bad).success).toBe(false);
    }
  });
});
