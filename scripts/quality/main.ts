import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { generateLetter } from "@/lib/claude/generate";
import { humanizedMaxWords } from "@/lib/claude/output";
import { reviewHumanized } from "@/lib/claude/reviewHumanized";
import {
  DEFAULT_EFFORT,
  DEFAULT_HUMANIZE,
  DEFAULT_MODEL,
  HumanizeSettingsSchema,
  type ClaudeModel,
  type Effort,
  type HumanizeReview,
  type HumanizeSettings,
} from "@/lib/schemas/draft";
import { lostFacts, unknownFacts } from "@/lib/text/facts";
import { countWords } from "@/lib/text/limits";
import { splitSentences } from "@/lib/text/sentences";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { buildSubmitRequest, normalizeHumanizedBody } from "@/lib/undetectable/options";
import { CASES, type QualityCase } from "./cases";
import { compare, comparisonSummary } from "./compare";
import { AI_THRESHOLD, detectAll } from "./detect";
import { judge, SCORES, type Judgement } from "./judge";
import { localCases } from "./local";
import { countUsage, measured, type Cost } from "./usage";

const OUT_DIR = ".data/quality";
const AT_ONCE = 16;

type Letter = Awaited<ReturnType<typeof generateLetter>>;
type Stage = {
  subject: string | null;
  body: string;
  /** The sentence with the portfolio link; missing in runs from before Claude wrote it. */
  linkLine?: string | null;
  judgement?: Judgement;
  aiScore?: number;
};
type CaseResult = {
  id: string;
  letter: Letter;
  /** Undetectable's text before Claude checked it. */
  raw: string;
  fixes: HumanizeReview["fixes"];
  /** Why the humanized text couldn't be used; the applicant would see Claude's draft. */
  reviewError: string | null;
  seconds: { generate: number; humanize: number; review: number };
  /** What this run's own Claude requests cost; missing in runs from before it was measured. */
  costs?: { generate?: Cost; review?: Cost };
  /** Only `claude` with --drafts-only, and no `final` with --no-review. */
  stages: { claude: Stage; raw?: Stage; final?: Stage };
};
type Run = {
  label: string;
  date: string;
  /** Missing in runs from before it could be chosen: the app's defaults. */
  humanizer?: Pick<HumanizeSettings, "strength" | "model">;
  /** Claude's settings for the drafts and reviews of this run. */
  claude?: { model: string; effort: string; maxWords?: number };
  results: CaseResult[];
};

const HELP = `Usage: npm run quality -- <label> [options]
  --local         also use the jobs of drafts saved in .data/
  --only <ids>    only these cases, comma separated
  --reuse <label> take the Claude drafts and humanized texts of an earlier run, and only
                  check and score them again (no Undetectable AI credits)
  --drafts <label> take only the Claude drafts of an earlier run, and humanize them again
  --strength <s>  Undetectable's strength: "Quality", "Balanced" or "More Human"
  --humanizer <m> Undetectable's model: v2, v11 or v11sr
  --model <id>    the Claude model that writes and reviews, such as claude-opus-5-6
  --effort <e>    how much it thinks: low, medium or high
  --max-words <n> the most words a humanized text may have, instead of the app's limit
  --no-review     stop after Undetectable AI (needs no Claude with --drafts and --no-judge)
  --drafts-only   only Claude's drafts, without humanizing (no Undetectable AI credits)
  --times <n>     do every case n times, for scores that depend less on chance
  --detect        also run Undetectable's AI detector on every text; works with --show too
                  (about 6 Undetectable AI credits per text)
  --no-judge      don't score, only write the texts
  --versus <label> compare the texts with an earlier run's, side by side; works with --show too
  --judge <model> who compares for --versus; a second judge shows a preference for its own style
  --show          only print the summary of an earlier run again`;

async function humanize(body: string, c: QualityCase, settings: HumanizeSettings): Promise<string> {
  const client = getUndetectableClient();
  const { id } = await client.submit(buildSubmitRequest(body, c.outputType, settings));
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
  {
    score,
    draftsOnly,
    review: withReview,
    humanizer,
    model,
    effort,
    maxWords,
  }: {
    score: boolean;
    draftsOnly: boolean;
    review: boolean;
    humanizer: HumanizeSettings;
    model: ClaudeModel;
    effort: Effort;
    maxWords?: number;
  },
): Promise<CaseResult> {
  const seconds = { generate: 0, humanize: 0, review: 0 };
  const costs: CaseResult["costs"] = {};
  let letter = earlier?.letter;
  if (!letter) {
    [letter, costs.generate] = await measured(() => generateLetter({ model, effort, ...c }));
    seconds.generate = costs.generate.seconds;
  }
  const { linkLine } = letter;
  const claude: Stage = { subject: letter.subject, body: letter.body, linkLine };
  if (draftsOnly) {
    if (score) claude.judgement = await judge(c, claude);
    return {
      id: c.id,
      letter,
      raw: "",
      fixes: [],
      reviewError: null,
      seconds,
      costs,
      stages: { claude },
    };
  }
  let raw = earlier?.raw;
  if (!raw) {
    const [text, { seconds: took }] = await measured(() => humanize(letter.body, c, humanizer));
    raw = text;
    seconds.humanize = took;
  }
  if (!withReview) {
    const stage: Stage = { subject: letter.subject, body: raw };
    if (score) {
      claude.judgement = earlier?.stages.claude.judgement ?? (await judge(c, claude));
      stage.judgement = earlier?.stages.raw?.judgement ?? (await judge(c, stage));
    }
    const stages = { claude, raw: stage };
    return { id: c.id, letter, raw, fixes: [], reviewError: null, seconds, costs, stages };
  }

  let fixes: HumanizeReview["fixes"] = [];
  let reviewError: string | null = null;
  let final: Stage = { ...claude };
  try {
    const [review, cost] = await measured(() =>
      reviewHumanized({
        model,
        effort,
        resumeText: c.resumeText,
        jobDescription: c.jobDescription,
        texts: [
          {
            original: letter.body,
            humanized: raw,
            maxWords: humanizedMaxWords(letter.body, maxWords),
            openingWords: letter.openingWords,
          },
        ],
        subject: letter.subject,
        linkLine,
        trustOriginal: false,
      }),
    );
    costs.review = cost;
    seconds.review = cost.seconds;
    const body = review.texts[0]!;
    if (body.ok) {
      fixes = [...body.fixes, ...review.linkLine.fixes, ...review.subject.fixes];
      final = { subject: review.subject.text, body: body.text, linkLine: review.linkLine.text };
    } else reviewError = body.why;
  } catch (error) {
    reviewError = error instanceof Error ? error.message : String(error);
  }

  const stages = {
    claude,
    raw: { subject: letter.subject, body: raw } as Stage,
    final,
  };
  // Texts taken from an earlier run keep their scores.
  stages.claude.aiScore = earlier?.stages.claude.aiScore;
  stages.raw.aiScore = earlier?.stages.raw?.aiScore;
  if (score) {
    stages.claude.judgement = earlier?.stages.claude.judgement;
    stages.raw.judgement = earlier?.stages.raw?.judgement;
    await Promise.all(
      Object.values(stages).map(async (stage) => (stage.judgement ??= await judge(c, stage))),
    );
  }
  return { id: c.id, letter, raw, fixes, reviewError, seconds, costs, stages };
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

/**
 * What Undetectable did to the facts a program can compare: numbers and technical names it
 * dropped, and ones it made up that are in neither the draft, the resume nor the job.
 */
function factChanges(run: Run, cases: readonly QualityCase[]): string {
  const changes = run.results.flatMap(({ id, raw, letter }) => {
    const c = cases.find((x) => x.id === id);
    if (!c || !raw) return [];
    const sources = [letter.body, c.resumeText, c.jobDescription];
    return [{ id, lost: lostFacts(letter.body, raw), added: unknownFacts(raw, sources) }];
  });
  if (changes.length === 0) return "";
  const list = (kind: "lost" | "added") => {
    const found = changes.filter((x) => x[kind].length > 0);
    const count = found.reduce((n, x) => n + x[kind].length, 0);
    return `${count}${count ? ` (${found.map((x) => `${x.id}: ${x[kind].join(", ")}`).join("; ")})` : ""}`;
  };
  return `Numbers and names Undetectable lost: ${list("lost")}. Made up: ${list("added")}.`;
}

/** Time, money and requests per draft and per review, or "" for runs that didn't measure them. */
function costSummary({ results }: Run): string {
  const line = (name: "generate" | "review") => {
    const costs = results.flatMap((r) => r.costs?.[name] ?? []);
    if (costs.length === 0) return "";
    const slowest = Math.max(...costs.map((c) => c.seconds));
    const cents = mean(costs.map((c) => 100 * c.dollars));
    const repeated = costs.filter((c) => c.requests > 1).length;
    return `\nPer ${name}: ${mean(costs.map((c) => c.seconds))} s (slowest ${slowest} s), ${cents} cents, ${repeated} of ${costs.length} needed a second attempt.`;
  };
  const failed = results.filter((r) => r.reviewError).length;
  const unusable = failed ? `\nReviews that couldn't be used: ${failed} of ${results.length}.` : "";
  return line("generate") + line("review") + unusable;
}

/** Scores the texts that have no AI score yet, and keeps the scores in the run. */
async function addAiScores(run: Run): Promise<void> {
  const stages = run.results
    .flatMap((r) => Object.values(r.stages))
    .filter((s) => s.aiScore === undefined);
  const scores = await detectAll(stages.map((s) => s.body));
  stages.forEach((stage, i) => (stage.aiScore = Math.round(scores[i]!)));
}

/** How many texts of each stage the detector takes for AI, or "" when it hasn't run. */
function aiScores({ results }: Run): string {
  const parts = (["claude", "raw", "final"] as const).flatMap((name) => {
    const scores = results.flatMap((r) => r.stages[name]?.aiScore ?? []);
    if (scores.length === 0) return [];
    const flagged = scores.filter((score) => score > AI_THRESHOLD).length;
    return [`${name} ${flagged} of ${scores.length} (average ${mean(scores)})`];
  });
  return parts.length ? `\nTaken for AI by the detector: ${parts.join(", ")}.` : "";
}

/** Average scores per stage, with the number of serious problems and the length. */
function summary({ results }: Run): string {
  const rows = (["claude", "raw", "final"] as const).flatMap((name) => {
    const stages = results.flatMap((r) => r.stages[name] ?? []);
    if (stages.length === 0) return [];
    const judged = stages.flatMap((s) => (s.judgement ? [s.judgement] : []));
    const serious = judged.flatMap((j) => j.problems.filter((p) => p.serious)).length;
    return `| ${name} | ${SCORES.map((s) => mean(judged.map((j) => j[s]))).join(" | ")} | ${serious} | ${mean(stages.map((s) => countWords(s.body)))} |`;
  });
  const humanized = results.filter((r) => r.stages.raw);
  const reviewed = humanized.flatMap(({ raw, stages: { claude, final } }) =>
    final ? [{ claude: claude.body, raw, final: final.body }] : [],
  );
  const before = mean(humanized.map((r) => copied(r.raw, r.stages.claude.body)));
  const table = [
    `| text | ${SCORES.join(" | ")} | serious problems | words |`,
    `|---|${"---|".repeat(SCORES.length + 2)}`,
    ...rows,
  ];
  if (humanized.length === 0) return table.join("\n");
  return [
    ...table,
    "",
    `Wording shared with Claude's draft: ${before}% before the review${reviewed.length ? `, ${mean(reviewed.map((t) => copied(t.final, t.claude)))}% after` : ""}.`,
    ...(reviewed.length
      ? [
          `Sentences left as Undetectable wrote them: ${mean(reviewed.map((t) => untouched(t.raw, t.final)))}%.`,
        ]
      : []),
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
      return `**${name}**${scores}\n\n${s.subject ? `Subject: ${s.subject}\n\n` : ""}${s.body}\n\n${s.linkLine ? `${s.linkLine}\n\n` : ""}${problems}`;
    });
    const fixes = r.fixes
      .map((f) => `  - [${f.part}, ${f.reason}] ${f.problem}: "${f.before}" -> "${f.after}"`)
      .join("\n");
    return `## ${r.id}\n\n${stages.join("\n\n")}\n\nFixes:\n${r.reviewError ?? (fixes || "  none")}\n\nSeconds: ${JSON.stringify(r.seconds)}`;
  });
  return `# ${run.label} (${run.date})\n\n${summary(run)}\n\n${parts.join("\n\n")}\n`;
}

/** The run's last texts against an earlier run's, case by case. */
async function comparisonWith(
  run: Run,
  before: Run,
  cases: QualityCase[],
  judgeModel: ClaudeModel,
): Promise<string> {
  const pairs = run.results.flatMap((r) => {
    const c = cases.find((x) => x.id === r.id);
    const old = before.results.find((x) => x.id === r.id)?.stages;
    if (!c || !old) return [];
    // Compare like with like: final texts, or drafts when either run has only those.
    const both = old.final && r.stages.final;
    return [
      { c, old: both ? old.final! : old.claude, next: both ? r.stages.final! : r.stages.claude },
    ];
  });
  const results = await Promise.all(
    pairs.map(async ({ c, old, next }) => ({
      id: c.id,
      ...(await compare(c, old, next, judgeModel)),
    })),
  );
  const details = results.map((r) => `- ${r.id}: overall ${r.result.overall}. ${r.why}`);
  return `${run.label} against ${before.label}:\n${comparisonSummary(results.map((r) => r.result))}\n\n${details.join("\n")}`;
}

export async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      local: { type: "boolean", default: false },
      only: { type: "string" },
      reuse: { type: "string" },
      drafts: { type: "string" },
      strength: { type: "string", default: DEFAULT_HUMANIZE.strength },
      humanizer: { type: "string", default: DEFAULT_HUMANIZE.model },
      model: { type: "string", default: DEFAULT_MODEL },
      effort: { type: "string", default: DEFAULT_EFFORT },
      "max-words": { type: "string" },
      "no-review": { type: "boolean", default: false },
      "drafts-only": { type: "boolean", default: false },
      times: { type: "string", default: "1" },
      detect: { type: "boolean", default: false },
      "no-judge": { type: "boolean", default: false },
      versus: { type: "string" },
      judge: { type: "string", default: "claude-opus-5-5" },
      show: { type: "boolean", default: false },
    },
  });
  const label = positionals[0];
  if (!label || !/^[\w-]+$/.test(label)) {
    console.log(HELP);
    process.exitCode = 1;
    return;
  }
  const load = (name: string) => JSON.parse(readFileSync(`${OUT_DIR}/${name}.json`, "utf8")) as Run;
  const save = (run: Run) => {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(`${OUT_DIR}/${run.label}.json`, JSON.stringify(run, null, 2));
    writeFileSync(`${OUT_DIR}/${run.label}.md`, report(run));
  };
  const only = values.only?.split(",");
  const times = Math.max(1, Number.parseInt(values.times, 10) || 1);
  const cases = [...CASES, ...(values.local ? localCases() : [])]
    .filter((c) => !only || only.includes(c.id))
    .flatMap((c) =>
      Array.from({ length: times }, (_, i) => (i === 0 ? c : { ...c, id: `${c.id}-${i + 1}` })),
    );
  const humanizer = HumanizeSettingsSchema.parse({
    ...DEFAULT_HUMANIZE,
    strength: values.strength,
    model: values.humanizer,
  });
  const options = {
    score: !values["no-judge"],
    draftsOnly: values["drafts-only"],
    review: !values["no-review"],
    humanizer,
    model: values.model,
    effort: values.effort as Effort,
    maxWords: values["max-words"] ? Number(values["max-words"]) : undefined,
  };
  countUsage();
  const versus = async (run: Run) => {
    if (!values.versus) return;
    const before = load(values.versus);
    const [text, cost] = await measured(() => comparisonWith(run, before, cases, values.judge));
    console.log(`\n${text}\n\nThe comparison cost $${cost.dollars.toFixed(2)}.`);
  };
  if (values.show) {
    const saved = load(label);
    const run = { ...saved, results: saved.results.filter((r) => !only || only.includes(r.id)) };
    if (values.detect) {
      await addAiScores(run);
      // `run` shares its texts with `saved`, so the scores of a selection are kept too.
      save(saved);
    }
    console.log(`${summary(run)}\n${factChanges(run, cases)}${aiScores(run)}${costSummary(run)}`);
    return versus(run);
  }
  const earlier: CaseResult[] = values.reuse
    ? load(values.reuse).results
    : values.drafts
      ? // Without the humanized text, runCase writes a new one.
        load(values.drafts).results.map(({ stages: { claude }, ...r }) => ({
          ...r,
          raw: "",
          stages: { claude },
        }))
      : [];

  const { strength, model } = humanizer;
  const run: Run = {
    label,
    date: new Date().toISOString().slice(0, 10),
    humanizer: { strength, model },
    claude: { model: options.model, effort: options.effort, maxWords: options.maxWords },
    results: [],
  };
  const queue = [...cases];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const current = c;
        try {
          const before = earlier.find((r) => r.id === current.id);
          run.results.push(await runCase(current, before, options));
          console.log(`done: ${current.id}`);
        } catch (error) {
          console.error(`failed: ${current.id}: ${error instanceof Error ? error.message : error}`);
          process.exitCode = 1;
        }
      }
    }),
  );
  run.results.sort((a, b) => a.id.localeCompare(b.id));
  save(run);
  if (values.detect) {
    // Saved first: a detector that fails must not lose texts that cost credits.
    await addAiScores(run);
    save(run);
  }
  console.log(
    `\n${summary(run)}\n${factChanges(run, cases)}${aiScores(run)}${costSummary(run)}\n\nTexts: ${OUT_DIR}/${label}.md`,
  );
  await versus(run);
}
