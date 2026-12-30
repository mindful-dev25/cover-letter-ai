import { z } from "zod";
import { getUndetectableApiKey } from "@/lib/config";

/**
 * Undetectable's own AI detector: https://help.undetectable.ai/en/article/detector-api-1cf74il/
 * It costs a tenth of humanizing the same text. It recommends 200 words, and a letter's body has
 * about 60, so one score says little; compare the averages of several jobs.
 */
const BASE_URL = "https://ai-detect.undetectable.ai";

/** Scores run from 0 (human) to 100 (AI); the docs call anything over 50 possibly AI. */
export const AI_THRESHOLD = 50;

const SubmittedSchema = z.object({ id: z.string() });
const ResultSchema = z.object({ status: z.string(), result: z.number().nullish() });

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function post<T>(path: string, schema: z.ZodType<T>, body: unknown): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`The AI detector answered ${path} with ${response.status}.`);
  return schema.parse(await response.json());
}

async function detectOne(text: string): Promise<number> {
  const key = getUndetectableApiKey();
  const model = "xlm_ud_detector";
  const { id } = await post("/detect", SubmittedSchema, { text, key, model, retry_count: 0 });
  for (let i = 0; i < 20; i++) {
    await pause(2_500);
    const { status, result } = await post("/query", ResultSchema, { id });
    if (status === "done" && typeof result === "number") return result;
    if (status === "failed") break;
  }
  throw new Error("The AI detector didn't finish.");
}

/** The AI score of each text. Starts are spread out: the API takes 3 requests a second. */
export const detectAll = (texts: readonly string[]): Promise<number[]> =>
  Promise.all(
    texts.map(async (text, i) => {
      await pause(i * 700);
      return detectOne(text);
    }),
  );
