/**
 * Fake Claude Messages API for end-to-end tests (plan.md §6). Run with `node`; Node strips the
 * types. Control endpoints under /__mock let a test queue failures and inspect requests.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const port = Number(process.argv[2] ?? 3199);

type Queued =
  | { type: "ok"; output?: Record<string, string> }
  | { type: "refusal" }
  | { type: "max_tokens" }
  | { type: "error"; status: number };

type RecordedRequest = { path: string; headers: Record<string, string>; body: unknown };

let queue: Queued[] = [];
let requests: RecordedRequest[] = [];

const BODY =
  "I led the rebuild of Brightpath Labs' customer dashboard in React and TypeScript, cutting page load time by 40%. I'd bring the same focus on fast, accessible interfaces to this role.";

/** A plausible answer: the subject only for emails, and a contact if the job names one. */
function defaultOutput(request: { system?: string; messages?: Array<{ content: string }> }) {
  const isEmail = (request.system ?? "").includes("job application email");
  const prompt = request.messages?.[0]?.content ?? "";
  const contact = /Hiring manager:\s*([A-Z][a-z]+ [A-Z][a-z]+)/.exec(prompt)?.[1] ?? "";
  return {
    subject: isEmail ? "Application for Senior Frontend Engineer – Acme" : "",
    body: BODY,
    company: "Acme",
    role: "Senior Frontend Engineer",
    contact_name: contact,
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
      requests = [];
      return send(res, 200, { ok: true });
    }
    if (path === "/__mock/claude/queue" && req.method === "POST") {
      const body = (await readJson(req)) as { responses: Queued[] };
      queue.push(...body.responses);
      return send(res, 200, { queued: queue.length });
    }
    if (path === "/__mock/claude/requests") return send(res, 200, { requests });

    if (path === "/v1/messages" && req.method === "POST") {
      const body = (await readJson(req)) as { model: string; system?: string; messages?: [] };
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers[name] = value;
      }
      requests.push({ path: req.url ?? path, headers, body });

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
      const output = { ...defaultOutput(body), ...next.output };
      return send(res, 200, message(body.model, JSON.stringify(output), "end_turn"));
    }
    send(res, 404, { error: "not_found" });
  } catch (error) {
    send(res, 500, { error: String(error) });
  }
});

server.listen(port, () => console.log(`Mock APIs listening on http://localhost:${port}`));
