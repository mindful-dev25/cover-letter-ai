/**
 * Fake Claude Messages API and Undetectable AI API for end-to-end tests (plan.md §6). Run with
 * `node`; Node strips the types. Control endpoints under /__mock let a test queue failures and
 * inspect requests.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const port = Number(process.argv[2] ?? 3199);

type Queued =
  | { type: "ok"; output?: Record<string, unknown> }
  | { type: "refusal" }
  | { type: "max_tokens" }
  | { type: "error"; status: number };

/** What the next Undetectable `/submit` does: finish after some polls, never finish, or fail. */
type UndetectableQueued =
  | { type: "ok"; pendingPolls?: number; output?: string }
  | { type: "never" }
  | { type: "error"; status: number; body?: unknown };

type RecordedRequest = { path: string; headers: Record<string, string>; body: unknown };
type MockDocument = { input: string; pollsLeft: number; output: string | null };

let queue: Queued[] = [];
let undetectableQueue: UndetectableQueued[] = [];
let documents = new Map<string, MockDocument>();
let requests: RecordedRequest[] = [];

const BODY =
  "I led the rebuild of Brightpath Labs' customer dashboard in React and TypeScript, cutting page load time by 40%. I'd bring the same focus on fast, accessible interfaces to this role. I'd love to help your customers feel that difference.";

/** The body for a revision request (one with feedback), so tests can tell them apart. */
const REVISED_BODY =
  "I led the rebuild of Brightpath Labs' customer dashboard and shipped its React Native companion app. I'd bring that same mix of web and mobile work to this role. I'd love to help your customers feel that difference.";

/** A plausible answer: the subject only for emails, and a contact if the job names one. */
function defaultOutput(request: { system?: string; messages?: Array<{ content: string }> }) {
  const isEmail = (request.system ?? "").includes("job application email");
  const prompt = request.messages?.[0]?.content ?? "";
  const contact = /Hiring manager:\s*([A-Z][a-z]+ [A-Z][a-z]+)/.exec(prompt)?.[1] ?? "";
  return {
    subject: isEmail ? "Application for Senior Frontend Engineer – Acme" : "",
    other_subjects: isEmail
      ? [
          "Senior Frontend Engineer: pages 40% faster",
          "Senior Frontend Engineer: React and mentoring",
        ]
      : [],
    body: prompt.includes("<feedback>") ? REVISED_BODY : BODY,
    portfolio_line: "If you'd like to see more of my work before we talk, it's at {link}.",
    company: "Acme",
    role: "Senior Frontend Engineer",
    contact_name: contact,
    // Lines like "- Why Acme? (max 100 words)" in the job description are its questions.
    questions: prompt.includes("<feedback>")
      ? []
      : [...prompt.matchAll(/^\s*-\s+(.*\?.*)$/gm)].map((m) => m[1]!.trim()),
  };
}

/**
 * Answers to application questions: one per `<question id="…">` in the prompt (FR-52). A queued
 * `output.answers` (strings, in question order) replaces the default text.
 */
function answersOutput(request: { messages?: Array<{ content: string }> }, texts?: unknown) {
  const prompt = request.messages?.[0]?.content ?? "";
  const questions = [...prompt.matchAll(/<question id="([^"]+)">\n([\s\S]*?)\n<\/question>/g)];
  // With feedback (FR-58) the answers say so, so tests can tell a revision from a first answer.
  const lead = prompt.includes("<feedback>") ? "Revised answer to" : "Answering";
  return {
    answers: questions.map(([, id, question], i) => ({
      id,
      answer:
        Array.isArray(texts) && typeof texts[i] === "string"
          ? texts[i]
          : `${lead} "${question!.trim().replace(/[.!?]/g, "")}": I rebuilt Brightpath Labs' customer dashboard in React and TypeScript, and I'd love to bring that care to your team.`,
    })),
  };
}

/**
 * The review of humanized text (FR-59): every sentence is fine, unless a test queues
 * `output.replace`, new texts by sentence number.
 */
function reviewOutput(
  request: { messages?: Array<{ content: string }> },
  replace: Record<string, string> = {},
) {
  const prompt = request.messages?.[0]?.content ?? "";
  const fine = { verdict: "fine", problem: "", replacement: "" };
  return {
    sentences: [...prompt.matchAll(/<s n="(\d+)">/g)].map(([, n]) => ({
      n: Number(n),
      ...(replace[n!]
        ? { verdict: "makes_no_sense", problem: "Garbled", replacement: replace[n!] }
        : fine),
    })),
    subject: fine,
  };
}

function message(model: string, text: string, stopReason: string) {
  return {
    id: `msg_mock_${requests.length}`,
    type: "message",
    role: "assistant",
    model,
    content: text ? [{ type: "text", text }] : [],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

const yes = { supported: true };
const capabilities = {
  structured_outputs: yes,
  effort: { supported: true, low: yes, medium: yes, high: yes, xhigh: yes, max: yes },
};
/** What Claude's Models API lists. "Sonnet 9" stands for a model newer than the app. */
const MODELS = [
  ["claude-sonnet-9", "Claude Sonnet 9", "2029-01-01"],
  ["claude-sonnet-5-6", "Claude Sonnet 5.6", "2026-12-21"],
  ["claude-opus-5-6", "Claude Opus 5.6", "2026-12-21"],
  ["claude-fable-5-2", "Claude Fable 5.2", "2026-11-20"],
  ["claude-haiku-5-5", "Claude Haiku 5.5", "2026-10-07"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5", "2026-09-28"],
  ["claude-opus-5-5", "Claude Opus 5.5", "2026-09-21"],
].map(([id, name, released]) => ({
  type: "model",
  id,
  display_name: name,
  created_at: `${released}T00:00:00Z`,
  lifecycle: "active",
  capabilities,
}));

/** The default humanized body; the trailing newline checks that the app tidies it. */
const HUMANIZED_BODY =
  "At Brightpath Labs I rebuilt the customer dashboard in React and TypeScript, and pages now load 40% faster. I want to bring that same care for fast, accessible interfaces to your team. I'd love to help your customers feel the difference too.\n";

/** An answer to an application question (FR-57) comes back marked; a letter body as above. */
const humanizedFor = (content: string) =>
  /^(Answering|Revised answer to) "/.test(content)
    ? content
        .replace(/^Answering/, "Humanized answer to")
        .replace(/^Revised answer to/, "Humanized revised answer to")
    : HUMANIZED_BODY;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : null;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const path = (req.url ?? "/").split("?")[0];
  try {
    if (path === "/__mock/health") return send(res, 200, { ok: true });
    if (path === "/__mock/reset" && req.method === "POST") {
      queue = [];
      undetectableQueue = [];
      documents = new Map();
      requests = [];
      return send(res, 200, { ok: true });
    }
    if (path === "/__mock/claude/queue" && req.method === "POST") {
      const body = (await readJson(req)) as { responses: Queued[] };
      queue.push(...body.responses);
      return send(res, 200, { queued: queue.length });
    }
    if (path === "/__mock/undetectable/queue" && req.method === "POST") {
      const body = (await readJson(req)) as { responses: UndetectableQueued[] };
      undetectableQueue.push(...body.responses);
      return send(res, 200, { queued: undetectableQueue.length });
    }
    if (path === "/__mock/requests") return send(res, 200, { requests });

    const record = (body: unknown) => {
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers[name] = value;
      }
      requests.push({ path: req.url ?? path, headers, body });
    };

    // --- Undetectable AI (FR-22, FR-23, FR-27) ---
    if (path === "/submit" && req.method === "POST") {
      const body = (await readJson(req)) as { content?: string };
      record(body);
      const next = undetectableQueue.shift() ?? { type: "ok" };
      if (next.type === "error") return send(res, next.status, next.body ?? { error: "mock" });
      const id = `mock-doc-${documents.size + 1}`;
      documents.set(id, {
        input: body.content ?? "",
        pollsLeft: next.type === "never" ? Infinity : (next.pendingPolls ?? 0),
        output: next.type === "ok" ? (next.output ?? humanizedFor(body.content ?? "")) : null,
      });
      return send(res, 200, { status: "Document submitted successfully", id });
    }
    if (path === "/document" && req.method === "POST") {
      const body = (await readJson(req)) as { id?: string };
      record(body);
      const doc = documents.get(body.id ?? "");
      if (!doc) return send(res, 404, { error: "Document not found" });
      const done = doc.pollsLeft <= 0;
      if (!done) doc.pollsLeft -= 1;
      return send(res, 200, {
        id: body.id,
        input: doc.input,
        output: done ? doc.output : null,
        readability: "University",
        purpose: "Cover Letter",
        createdDate: new Date().toISOString(),
      });
    }
    if (path === "/check-user-credits" && req.method === "GET") {
      record(null);
      return send(res, 200, { baseCredits: 1000, boostCredits: 500, credits: 1500 });
    }

    if (path === "/v1/models" && req.method === "GET") {
      const [first, last] = [MODELS[0]!.id, MODELS.at(-1)!.id];
      return send(res, 200, { data: MODELS, has_more: false, first_id: first, last_id: last });
    }

    if (path === "/v1/messages" && req.method === "POST") {
      const body = (await readJson(req)) as {
        model: string;
        system?: string;
        messages?: [];
      };
      record(body);

      const next = queue.shift() ?? { type: "ok" };
      if (next.type === "error") {
        return send(res, next.status, {
          type: "error",
          error: {
            type: next.status === 401 ? "authentication_error" : "api_error",
            message: "mock",
          },
        });
      }
      if (next.type === "refusal") return send(res, 200, message(body.model, "", "refusal"));
      if (next.type === "max_tokens") {
        return send(res, 200, message(body.model, '{"subject":"App', "max_tokens"));
      }
      if ((body.system ?? "").startsWith("You answer the written questions")) {
        const texts = next.type === "ok" ? next.output?.answers : undefined;
        const output = answersOutput(body, texts);
        return send(res, 200, message(body.model, JSON.stringify(output), "end_turn"));
      }
      if ((body.system ?? "").startsWith("You review text for a job application")) {
        const output = reviewOutput(body, next.output?.replace as Record<string, string>);
        return send(res, 200, message(body.model, JSON.stringify(output), "end_turn"));
      }
      const output = { ...defaultOutput(body), ...next.output };
      return send(res, 200, message(body.model, JSON.stringify(output), "end_turn"));
    }
    send(res, 404, { error: "not_found" });
  } catch (error) {
    send(res, 500, { error: String(error) });
  }
});

server.listen(port, () => console.log(`Mock APIs listening on http://localhost:${port}`));
