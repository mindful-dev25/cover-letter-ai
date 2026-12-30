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

/**
 * Opens the app as a guest (no login): the proxy gives this browser its own guest space, with
 * the daily limit on new drafts and revisions.
 */
export async function startAsGuest(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
}

/** The login form's error message (Next.js also renders an empty role="alert" route announcer). */
export const loginError = (page: Page) => page.locator("#login-error");

/** Empties the app's in-memory data and the mock server's queue and request log. */
export async function resetTestData(page: Page) {
  expect((await page.request.post("/api/test/reset")).status()).toBe(204);
  expect((await page.request.post(`${MOCK_URL}/__mock/reset`)).ok()).toBe(true);
}

type MockRequest = { path: string; headers: Record<string, string>; body: Record<string, unknown> };

async function mockRequests(page: Page): Promise<MockRequest[]> {
  const response = await page.request.get(`${MOCK_URL}/__mock/requests`);
  return ((await response.json()) as { requests: MockRequest[] }).requests;
}

/** Claude requests the mock server has received since the last reset. */
export async function claudeRequests(page: Page) {
  return (await mockRequests(page)).filter((r) => r.path.startsWith("/v1/messages"));
}

/** Undetectable AI requests (`/submit`, `/document`, …) since the last reset. */
export async function undetectableRequests(page: Page) {
  return (await mockRequests(page)).filter((r) => !r.path.startsWith("/v1/"));
}

/** Makes the next Undetectable submissions fail, finish later, or never finish. */
export async function queueUndetectable(page: Page, responses: unknown[]) {
  expect(
    (
      await page.request.post(`${MOCK_URL}/__mock/undetectable/queue`, { data: { responses } })
    ).ok(),
  ).toBe(true);
}

/** Makes the next Claude calls fail or answer differently. */
export async function queueClaude(page: Page, responses: unknown[]) {
  expect(
    (await page.request.post(`${MOCK_URL}/__mock/claude/queue`, { data: { responses } })).ok(),
  ).toBe(true);
}

/** A job description that names a hiring manager. */
export const JOB = `Acme is hiring a Senior Frontend Engineer to lead work on our customer dashboard.
You will build fast, accessible interfaces in React and TypeScript and mentor other engineers.
Hiring manager: Jane Doe`;
/** The body the mock Claude writes. */
export const BODY =
  "I led the rebuild of Brightpath Labs' customer dashboard in React and TypeScript, cutting page load time by 40%. I'd bring the same focus on fast, accessible interfaces to this role. I'd love to help your customers feel that difference.";

/** The body the mock Claude writes for a revision. */
export const REVISED_BODY =
  "I led the rebuild of Brightpath Labs' customer dashboard and shipped its React Native companion app. I'd bring that same mix of web and mobile work to this role. I'd love to help your customers feel that difference.";

/** The sentence with the link the mock Claude writes, with the address of `addResume`. */
export const PORTFOLIO_LINE =
  "If you'd like to see more of my work before we talk, it's at https://alex.example.com.";

/** Saves a resume through the API and returns its id. */
export async function addResume(page: Page, label = "Frontend") {
  const response = await page.request.post("/api/resumes", {
    data: {
      label,
      fileName: `${label.toLowerCase()}.pdf`,
      extractedText:
        "Alex Example. Senior Frontend Engineer, Brightpath Labs. Rebuilt the customer dashboard in React and TypeScript; cut page load time by 40%.",
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).resume.id as string;
}
