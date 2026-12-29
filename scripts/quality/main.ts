import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { checkHumanized } from "@/lib/claude/checkHumanized";
import { generateLetter } from "@/lib/claude/generate";
import { DEFAULT_HUMANIZE, DEFAULT_MODEL, type HumanizeReview } from "@/lib/schemas/draft";
import { countWords } from "@/lib/text/limits";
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
  --no-judge      don't score, only write the texts`;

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
    const [checked, took] = await timed(() =>
      checkHumanized({ model: DEFAULT_MODEL, original: letter.body, humanized: raw }),
    );
    seconds.review = took;
    fixes = checked.fixes;
    final = { subject: letter.subject, body: checked.text };
  } catch (error) {
    reviewError = error instanceof Error ? error.message : String(error);
  }

  const stages = {
    claude: { subject: letter.subject, body: letter.body } as Stage,
    raw: { subject: letter.subject, body: raw } as Stage,
    final,
  };
  if (score) {
    await Promise.all(
      Object.values(stages).map(async (stage) => (stage.judgement = await judge(c, stage))),
    );
  }
  return { id: c.id, letter, raw, fixes, reviewError, seconds, stages };
}

const mean = (values: number[]) =>
  values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : "-";

/** Average scores per stage, with the number of serious problems and the length. */
function summary({ results }: Run): string {
  const rows = (["claude", "raw", "final"] as const).map((name) => {
    const stages = results.map((r) => r.stages[name]);
    const judged = stages.flatMap((s) => (s.judgement ? [s.judgement] : []));
    const serious = judged.flatMap((j) => j.problems.filter((p) => p.serious)).length;
    return `| ${name} | ${SCORES.map((s) => mean(judged.map((j) => j[s]))).join(" | ")} | ${serious} | ${mean(stages.map((s) => countWords(s.body)))} |`;
  });
  return [
    `| text | ${SCORES.join(" | ")} | serious problems | words |`,
    `|---|${"---|".repeat(SCORES.length + 2)}`,
    ...rows,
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
    const fixes = r.fixes.map((f) => `  - ${f.problem}: "${f.before}" -> "${f.after}"`).join("\n");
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
    },
  });
  const label = positionals[0];
  if (!label || !/^[\w-]+$/.test(label)) {
    console.log(HELP);
    process.exitCode = 1;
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
