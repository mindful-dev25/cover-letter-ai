import { expect, type BrowserContext, type Page } from "@playwright/test";
import { MOCK_URL, TEST_PASSWORD } from "./testEnv";

/**
 * Gives each test its own client IP (the app reads Netlify's x-nf-client-connection-ip
 * header), so per-IP limits in one test never affect another.
 */
export async function useUniqueIp(context: BrowserContext): Promise<string> {
  const octet = () => Math.floor(Math.random() * 254) + 1;
  const ip = `10.${octet()}.${octet()}.${octet()}`;
  await context.setExtraHTTPHeaders({ "x-nf-client-connection-ip": ip });
  return ip;
}

export async function login(page: Page, password = TEST_PASSWORD) {
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

export async function loginFromScratch(page: Page) {
  await page.goto("/login");
  await login(page);
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
}

/** The login form's error message (Next.js also renders an empty role="alert" route announcer). */
export const loginError = (page: Page) => page.locator("#login-error");

/** Empties the app's in-memory data and the mock server's queue and request log. */
export async function resetTestData(page: Page) {
  expect((await page.request.post("/api/test/reset")).status()).toBe(204);
  expect((await page.request.post(`${MOCK_URL}/__mock/reset`)).ok()).toBe(true);
}

/** Claude requests the mock server has received since the last reset. */
export async function claudeRequests(page: Page) {
  const response = await page.request.get(`${MOCK_URL}/__mock/claude/requests`);
  const { requests } = (await response.json()) as {
    requests: Array<{
      path: string;
      headers: Record<string, string>;
      body: Record<string, unknown>;
    }>;
  };
  return requests;
}

/** Makes the next Claude calls fail or answer differently. */
export async function queueClaude(page: Page, responses: unknown[]) {
  expect(
    (await page.request.post(`${MOCK_URL}/__mock/claude/queue`, { data: { responses } })).ok(),
  ).toBe(true);
}
