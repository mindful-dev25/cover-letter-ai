import { AsyncLocalStorage } from "node:async_hooks";
import { getClaudeClient } from "@/lib/claude/client";

/** Dollars per million tokens, input and output (platform.claude.com, December 2026). */
const PRICES: Record<string, readonly [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-opus-5-6": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** What a piece of work cost: time, money and how many requests Claude needed for it. */
export type Cost = { seconds: number; dollars: number; requests: number };

const current = new AsyncLocalStorage<Cost>();

/** Counts the tokens of every request the app's own client makes from now on. */
export function countUsage(): void {
  const messages = getClaudeClient().beta.messages;
  const create = messages.create.bind(messages) as (...args: unknown[]) => Promise<unknown>;
  const counted = async (...args: unknown[]) => {
    const response = (await create(...args)) as {
      model: string;
      usage: { input_tokens: number; output_tokens: number };
    };
    const cost = current.getStore();
    const [input, output] = PRICES[response.model] ?? [0, 0];
    if (cost) {
      cost.requests++;
      cost.dollars +=
        (response.usage.input_tokens * input + response.usage.output_tokens * output) / 1e6;
    }
    return response;
  };
  messages.create = counted as unknown as typeof messages.create;
}

/** Does the work and measures it. Work done side by side is measured separately. */
export async function measured<T>(work: () => Promise<T>): Promise<[T, Cost]> {
  const cost: Cost = { seconds: 0, dollars: 0, requests: 0 };
  const start = performance.now();
  const value = await current.run(cost, work);
  cost.seconds = Math.round((performance.now() - start) / 100) / 10;
  return [value, cost];
}
