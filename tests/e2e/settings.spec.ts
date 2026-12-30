import { expect, test } from "@playwright/test";
import {
  addResume,
  claudeRequests,
  JOB,
  loginFromScratch,
  resetTestData,
  startAsGuest,
  useUniqueIp,
} from "./helpers";

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await loginFromScratch(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
});

test("shows the owner credits, no limit and which keys are set (FR-42, FR-43)", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByTestId("credits")).toContainText("1,500 credits left");
  await expect(page.getByTestId("credits")).toContainText("1,000 base + 500 boost");
  await expect(page.getByTestId("limit-badge")).toHaveText("Unlimited drafts");
  await expect(page.getByText("ANTHROPIC_API_KEY")).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: /^Set$/ })).toHaveCount(2);
  await expect(
    page.getByText(/^Set: logging in gives unlimited drafts; guests get 3 a day\.$/),
  ).toBeVisible();
  // No field takes an API key.
  await expect(page.getByLabel(/api key/i)).toHaveCount(0);
});

test("defaults set here are used by the Generator (FR-42, FR-14)", async ({ page }) => {
  await addResume(page);
  await page.goto("/settings");
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByLabel("Claude model").selectOption({ label: "Haiku 5.5" });
  await page.getByLabel("Effort").selectOption({ label: "High (slower)" });
  await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  await page.getByRole("radio", { name: /^Undetectable/ }).click();

  await page.goto("/");
  await expect(page.getByRole("radio", { name: "Email" })).toBeChecked();
  await expect(page.getByLabel("Claude model")).toHaveValue("claude-haiku-5-5");
  await expect(page.getByLabel("Effort")).toHaveValue("high");
  await expect(page.getByRole("switch", { name: "Humanize with Undetectable AI" })).toBeChecked();
  await expect(page.getByRole("radio", { name: /^Undetectable/ })).toBeChecked();
  await expect(page.getByLabel("Resume")).toHaveValue(/[0-9a-f-]{36}/);
});

test("a writing sample set here shapes new drafts and their revisions (FR-63)", async ({
  page,
}) => {
  await addResume(page);
  const inUse = page.getByText("in the style of your writing sample");
  const generate = page.getByRole("button", { name: "Generate", exact: true });
  const letter = page.getByLabel("Letter", { exact: true });
  const lastMessage = async () => {
    const last = (await claudeRequests(page)).at(-1);
    return (last?.body.messages as Array<{ content: string }>)[0]!.content;
  };

  await page.goto("/settings");
  await page.getByLabel("Writing sample").fill("Hey team, quick one from me.");
  await expect(page.getByText(/^28 \/ 3,000 characters/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Writing sample")).toHaveValue("Hey team, quick one from me.");

  await page.goto("/");
  await expect(inUse).toBeVisible();
  // Changing another option here keeps the sample.
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByLabel("Job description").fill(JOB);
  await generate.click();
  await expect(letter).toHaveValue(/^Hi Jane,/);
  const sample = "<writing_sample>\nHey team, quick one from me.\n</writing_sample>";
  expect(await lastMessage()).toContain(sample);

  // The draft keeps its sample: a revision matches it even after it is cleared in Settings.
  await page.goto("/settings");
  await page.getByLabel("Writing sample").fill("");
  await page.goBack();
  await expect(letter).toHaveValue(/^Hi Jane,/);
  await page.getByLabel("Feedback").fill("Less formal");
  await page.getByRole("button", { name: "Revise" }).click();
  await expect(page.getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(2);
  expect(await lastMessage()).toContain("<feedback>\nLess formal\n</feedback>");
  expect(await lastMessage()).toContain(sample);

  await page.goto("/");
  await expect(page.getByLabel("Resume")).toHaveValue(/[0-9a-f-]{36}/);
  await expect(inUse).toHaveCount(0);
  await page.getByLabel("Job description").fill(JOB);
  await generate.click();
  await expect(letter).toHaveValue(/^Hi Jane,/);
  expect(await lastMessage()).not.toContain("writing_sample");
});

test("shows a guest only the limit and defaults, with a way to log in", async ({ browser }) => {
  const context = await browser.newContext();
  await useUniqueIp(context);
  const page = await context.newPage();
  await startAsGuest(page);
  await page.goto("/settings");
  await expect(page.getByTestId("limit-badge")).toHaveText("3 of 3 drafts left today");
  await expect(page.getByRole("heading", { name: "Defaults" })).toBeVisible();
  await expect(page.getByTestId("credits")).toHaveCount(0);
  await expect(page.getByText("ANTHROPIC_API_KEY")).toHaveCount(0);
  expect((await page.request.get("/api/settings")).status()).toBe(403);
  expect((await page.request.get("/api/undetectable/credits")).status()).toBe(403);

  await page.getByRole("main").getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL("/login?next=/settings");
  await context.close();
});
