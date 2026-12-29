import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { generateLetter } from "@/lib/claude/generate";
import { MAX_BODY_WORDS } from "@/lib/claude/output";
import { reviewHumanized } from "@/lib/claude/reviewHumanized";
import { DEFAULT_HUMANIZE, DEFAULT_MODEL, type HumanizeReview } from "@/lib/schemas/draft";
import { countWords } from "@/lib/text/limits";
import { splitSentences } from "@/lib/text/sentences";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { buildSubmitRequest, normalizeHumanizedBody } from "@/lib/undetectable/options";
import { CASES, type QualityCase } from "./cases";
import { judge, SCORES, type Judgement } from "./judge";
import { localCases } from "./local";

const OUT_DIR = ".data/quality";
const AT_ONCE = 8;

type Letter = Awaited<ReturnType<typeof generateLetter>>;
type Stage = { subject: string | null; body: string; judgement?: Judgement };
type CaseResult = {
  id: string;
  letter: Letter;
  /** Undetectable's text before Claude checked it. */
  raw: string;
  fixes: HumanizeReview["fixes"];
  /** Why the humanized text couldn't be used; the applicant would see Claude's draft. */
  reviewError: string | null;
  seconds: { generate: number; humanize: number; review: number };
  stages: { claude: Stage; raw: Stage; final: Stage };
};
type Run = { label: string; date: string; results: CaseResult[] };

const HELP = `Usage: npm run quality -- <label> [options]
  --local         also use the jobs of drafts saved in .data/
  --only <ids>    only these cases, comma separated
  --reuse <label> take the Claude drafts and humanized texts of an earlier run, and only
                  check and score them again (no Undetectable AI credits)
  --no-judge      don't score, only write the texts
  --show          only print the summary of an earlier run again`;

async function timed<T>(work: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now();
  const value = await work();
  return [value, Math.round((performance.now() - start) / 100) / 10];
}

async function humanize(body: string, c: QualityCase): Promise<string> {
  const client = getUndetectableClient();
  const { id } = await client.submit(buildSubmitRequest(body, c.outputType, DEFAULT_HUMANIZE));
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    const { output } = await client.getDocument(id);
    if (output) return normalizeHumanizedBody(output);
  }
  throw new Error("Undetectable AI didn't finish.");
}

async function runCase(
  c: QualityCase,
  earlier: CaseResult | undefined,
  score: boolean,
): Promise<CaseResult> {
  const seconds = { generate: 0, humanize: 0, review: 0 };
  let letter = earlier?.letter;
  if (!letter) {
    [letter, seconds.generate] = await timed(() => generateLetter({ model: DEFAULT_MODEL, ...c }));
  }
  let raw = earlier?.raw;
  if (!raw) [raw, seconds.humanize] = await timed(() => humanize(letter.body, c));

  let fixes: HumanizeReview["fixes"] = [];
  let reviewError: string | null = null;
  let final: Stage = { subject: letter.subject, body: letter.body };
  try {
    const [review, took] = await timed(() =>
      reviewHumanized({
        model: DEFAULT_MODEL,
        resumeText: c.resumeText,
        jobDescription: c.jobDescription,
        texts: [{ original: letter.body, humanized: raw, maxWords: MAX_BODY_WORDS }],
        subject: letter.subject,
        trustOriginal: false,
      }),
    );
    seconds.review = took;
    const body = review.texts[0]!;
    if (body.ok) {
      fixes = [...body.fixes, ...review.subject.fixes];
      final = { subject: review.subject.text, body: body.text };
    } else reviewError = body.why;
  } catch (error) {
    reviewError = error instanceof Error ? error.message : String(error);
  }

  const stages = {
    claude: { subject: letter.subject, body: letter.body } as Stage,
    raw: { subject: letter.subject, body: raw } as Stage,
    final,
  };
  if (score) {
    // Texts taken from an earlier run keep their scores.
    stages.claude.judgement = earlier?.stages.claude.judgement;
    stages.raw.judgement = earlier?.stages.raw.judgement;
    await Promise.all(
      Object.values(stages).map(async (stage) => (stage.judgement ??= await judge(c, stage))),
    );
  }
  return { id: c.id, letter, raw, fixes, reviewError, seconds, stages };
}

const mean = (values: number[]) =>
  values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : "-";

/** Share of a text's 4-word runs that Claude's draft has too: how much of its wording is back. */
function copied(text: string, draft: string): number {
  const runs = (t: string) => {
    const words = t.toLowerCase().match(/[\w%$'’.]+/g) ?? [];
    return words.slice(3).map((_, i) => words.slice(i, i + 4).join(" "));
  };
  const known = new Set(runs(draft));
  const own = runs(text);
  return own.length ? (100 * own.filter((run) => known.has(run)).length) / own.length : 0;
}

/** Share of Undetectable's sentences that are still there word for word. */
function untouched(raw: string, final: string): number {
  const after = new Set(splitSentences(final));
  const before = splitSentences(raw);
  return (100 * before.filter((s) => after.has(s)).length) / before.length;
}

/** Average scores per stage, with the number of serious problems and the length. */
function summary({ results }: Run): string {
  const rows = (["claude", "raw", "final"] as const).map((name) => {
    const stages = results.map((r) => r.stages[name]);
    const judged = stages.flatMap((s) => (s.judgement ? [s.judgement] : []));
    const serious = judged.flatMap((j) => j.problems.filter((p) => p.serious)).length;
    return `| ${name} | ${SCORES.map((s) => mean(judged.map((j) => j[s]))).join(" | ")} | ${serious} | ${mean(stages.map((s) => countWords(s.body)))} |`;
  });
  const wording = (name: "raw" | "final") =>
    mean(results.map((r) => copied(r.stages[name].body, r.stages.claude.body)));
  return [
    `| text | ${SCORES.join(" | ")} | serious problems | words |`,
    `|---|${"---|".repeat(SCORES.length + 2)}`,
    ...rows,
    "",
    `Wording shared with Claude's draft: ${wording("raw")}% before the review, ${wording("final")}% after.`,
    `Sentences left as Undetectable wrote them: ${mean(results.map((r) => untouched(r.raw, r.stages.final.body)))}%.`,
  ].join("\n");
}

function report(run: Run): string {
  const parts = run.results.map((r) => {
    const stages = Object.entries(r.stages).map(([name, s]) => {
      const j = s.judgement;
      const scores = j ? ` (${SCORES.map((k) => `${k} ${j[k]}`).join(", ")})` : "";
      const problems = (j?.problems ?? [])
        .map((p) => `  - ${p.serious ? "**serious** " : ""}"${p.quote}": ${p.why}`)
        .join("\n");
      return `**${name}**${scores}\n\n${s.subject ? `Subject: ${s.subject}\n\n` : ""}${s.body}\n\n${problems}`;
    });
    const fixes = r.fixes
      .map((f) => `  - [${f.part}, ${f.reason}] ${f.problem}: "${f.before}" -> "${f.after}"`)
      .join("\n");
    return `## ${r.id}\n\n${stages.join("\n\n")}\n\nFixes:\n${r.reviewError ?? (fixes || "  none")}\n\nSeconds: ${JSON.stringify(r.seconds)}`;
  });
  return `# ${run.label} (${run.date})\n\n${summary(run)}\n\n${parts.join("\n\n")}\n`;
}

export async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      local: { type: "boolean", default: false },
      only: { type: "string" },
      reuse: { type: "string" },
      "no-judge": { type: "boolean", default: false },
      show: { type: "boolean", default: false },
    },
  });
  const label = positionals[0];
  if (!label || !/^[\w-]+$/.test(label)) {
    console.log(HELP);
    process.exitCode = 1;
    return;
  }
  if (values.show) {
    console.log(summary(JSON.parse(readFileSync(`${OUT_DIR}/${label}.json`, "utf8")) as Run));
    return;
  }
  const only = values.only?.split(",");
  const cases = [...CASES, ...(values.local ? localCases() : [])].filter(
    (c) => !only || only.includes(c.id),
  );
  const earlier = values.reuse
    ? (JSON.parse(readFileSync(`${OUT_DIR}/${values.reuse}.json`, "utf8")) as Run).results
    : [];

  const run: Run = { label, date: new Date().toISOString().slice(0, 10), results: [] };
  const queue = [...cases];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const current = c;
        try {
          const before = earlier.find((r) => r.id === current.id);
          run.results.push(await runCase(current, before, !values["no-judge"]));
          console.log(`done: ${current.id}`);
        } catch (error) {
          console.error(`failed: ${current.id}: ${error instanceof Error ? error.message : error}`);
          process.exitCode = 1;
        }
      }
    }),
  );
  run.results.sort((a, b) => a.id.localeCompare(b.id));
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}/${label}.json`, JSON.stringify(run, null, 2));
  writeFileSync(`${OUT_DIR}/${label}.md`, report(run));
  console.log(`\n${summary(run)}\n\nTexts: ${OUT_DIR}/${label}.md`);
}
