import { existsSync, readdirSync, readFileSync } from "node:fs";
import { DraftSchema, type Draft } from "@/lib/schemas/draft";
import type { QualityCase } from "./cases";

type Named = { id: string; extractedText: string };

function readRecords<T>(dir: string): T[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.includes("_index"))
    .flatMap((f) => {
      const raw = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
      return [(raw.value ?? raw) as T];
    });
}

/**
 * The jobs of drafts saved on this computer (`.data/`), newest draft per job. They hold a real
 * resume, so they are used only with `--local`, and results stay in `.data/`, outside git.
 */
export function localCases(dataDir = ".data"): QualityCase[] {
  const resumes = new Map(readRecords<Named>(`${dataDir}/resumes`).map((r) => [r.id, r]));
  const drafts = readRecords<unknown>(`${dataDir}/drafts`)
    .flatMap((raw): Draft[] => {
      const parsed = DraftSchema.safeParse(raw);
      return parsed.success ? [parsed.data] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const seen = new Set<string>();
  return drafts.flatMap((d) => {
    const resume = d.resumeId ? resumes.get(d.resumeId) : undefined;
    if (!resume || seen.has(d.jobDescription)) return [];
    seen.add(d.jobDescription);
    return [
      {
        id: `local-${(d.company ?? "job").toLowerCase().replace(/\W+/g, "-")}`,
        outputType: d.outputType,
        resumeText: resume.extractedText,
        jobDescription: d.jobDescription,
      },
    ];
  });
}
