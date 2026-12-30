// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeError } from "@/lib/claude/errors";
import { FALLBACK_BETA, generateLetter } from "@/lib/claude/generate";
import { EFFORT_LEVELS } from "@/lib/schemas/draft";

const create = vi.fn();
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } } }),
}));

const good = {
  subject: "Application for Frontend Engineer – Acme",
  body: "I led the rebuild of Brightpath's dashboard in React. It cut load time by 40%. I'd love to do that for you.",
  company: "Acme",
  role: "Frontend Engineer",
  contact_name: "Jane Doe",
};
const reply = (json: unknown, stop_reason = "end_turn") => ({
  stop_reason,
  content: [
    { type: "thinking", thinking: "", signature: "x" },
    { type: "text", text: typeof json === "string" ? json : JSON.stringify(json) },
  ],
});
const input = {
  model: "claude-opus-5-5" as const,
  outputType: "email" as const,
  resumeText: "Alex Example, Senior Frontend Engineer. Cut load time by 40%.",
  jobDescription: "Acme is hiring a Frontend Engineer.",
};

beforeEach(() => {
  create.mockReset();
});

describe("generateLetter", () => {
  it("sends structured output, medium effort and the refusal fallback (CL-3, CL-4, CL-6)", async () => {
    create.mockResolvedValueOnce(reply(good));
    const letter = await generateLetter(input);
    expect(letter).toEqual({
      subject: good.subject,
      subjectOptions: [good.subject],
      openingWords: null,
      body: good.body,
      linkLine: null,
      company: "Acme",
      role: "Frontend Engineer",
      contactName: "Jane Doe",
      questions: [],
    });
    const [params, options] = create.mock.calls[0]!;
    expect(params).toMatchObject({
      model: "claude-opus-5-5",
      output_config: { effort: "medium", format: { type: "json_schema" } },
      betas: [FALLBACK_BETA],
      fallbacks: "default",
    });
    expect(params).not.toHaveProperty("temperature");
    expect(params).not.toHaveProperty("thinking");
    expect(params.messages[0].content).toContain("<resume>");
    expect(options.timeout).toBeGreaterThan(0);
  });

  it("asks for the fallback with any model, also one the app doesn't know", async () => {
    create.mockResolvedValueOnce(reply(good));
    await generateLetter({ ...input, model: "claude-opus-6" });
    expect(create.mock.calls[0]![0]).toMatchObject({
      model: "claude-opus-6",
      betas: [FALLBACK_BETA],
      fallbacks: "default",
    });
  });

  it("gives Claude more room to answer when it is asked to think more", async () => {
    create.mockResolvedValue(reply(good));
    for (const effort of EFFORT_LEVELS) await generateLetter({ ...input, effort });
    const [low, medium, high] = create.mock.calls.map(([params]) => params);
    expect([low, medium, high].map((p) => p.output_config.effort)).toEqual([...EFFORT_LEVELS]);
    expect(medium.max_tokens).toBe(2 * low.max_tokens);
    expect(high.max_tokens).toBe(3 * low.max_tokens);
  });

  it("asks again when the answer didn't fit the schema, and never reads that answer (CL-6)", async () => {
    // Even readable JSON must not be used after this stop reason.
    const stopped = reply({ ...good, company: "Wrong" }, "schema_enforcement_failed");
    create.mockResolvedValueOnce(stopped).mockResolvedValueOnce(reply(good));
    expect((await generateLetter(input)).company).toBe("Acme");
    expect(create.mock.calls[1]![0]).toEqual(create.mock.calls[0]![0]);

    create.mockReset().mockResolvedValue(stopped);
    await expect(generateLetter(input)).rejects.toMatchObject({ code: "schema_failed" });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("retries once with the problems listed when the format is wrong", async () => {
    create
      .mockResolvedValueOnce(reply({ ...good, body: "Hi Jane, one sentence only." }))
      .mockResolvedValueOnce(reply(good));
    expect((await generateLetter(input)).body).toBe(good.body);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![0].messages[0].content).toMatch(/rejected because/);
  });

  it("asks once more about flaws, but keeps a usable first draft when that doesn't help", async () => {
    const flawed = { ...good, body: good.body.replace("40%", "90%") };
    create.mockResolvedValueOnce(reply(flawed)).mockResolvedValueOnce(reply(good));
    expect((await generateLetter(input)).body).toBe(good.body);
    expect(create.mock.calls[1]![0].messages[0].content).toMatch(/90 is in neither the resume/);

    for (const second of [reply({ ...good, body: "Hi Jane, one." }), reply("", "refusal")]) {
      create.mockReset().mockResolvedValueOnce(reply(flawed)).mockResolvedValueOnce(second);
      expect((await generateLetter(input)).body).toBe(flawed.body);
    }
  });

  it("gives up after the retry", async () => {
    create.mockResolvedValue(reply({ ...good, body: "One sentence." }));
    await expect(generateLetter(input)).rejects.toMatchObject({ code: "invalid_output" });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("skips the retry when there isn't enough time left", async () => {
    create.mockResolvedValue(reply({ ...good, body: "One sentence." }));
    let t = 0;
    const clock = () => (t += 20_000);
    await expect(generateLetter(input, clock)).rejects.toMatchObject({ code: "invalid_output" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("reports refusals and cut-off answers before reading content (CL-6)", async () => {
    create.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    await expect(generateLetter(input)).rejects.toMatchObject({ code: "refusal", status: 422 });
    create.mockResolvedValueOnce(reply('{"subj', "max_tokens"));
    await expect(generateLetter(input)).rejects.toMatchObject({ code: "max_tokens" });
    create.mockResolvedValueOnce(reply("not json"));
    await expect(generateLetter(input)).rejects.toMatchObject({ code: "invalid_output" });
  });

  it("maps SDK errors to user messages (CL-7)", async () => {
    const headers = new Headers();
    const cases: Array<[unknown, string]> = [
      [new Anthropic.AuthenticationError(401, {}, "bad key", headers), "auth"],
      [new Anthropic.RateLimitError(429, {}, "slow down", headers), "rate_limited"],
      [new Anthropic.InternalServerError(500, {}, "oops", headers), "unavailable"],
      [new Anthropic.APIConnectionTimeoutError(), "timeout"],
      [new Anthropic.APIConnectionError({ message: "down" }), "connection"],
    ];
    for (const [error, code] of cases) {
      create.mockRejectedValueOnce(error);
      const result = await generateLetter(input).catch((e: unknown) => e);
      expect(result).toBeInstanceOf(ClaudeError);
      expect(result).toMatchObject({ code });
      expect((result as Error).message).not.toMatch(/bad key/);
    }
  });
});
