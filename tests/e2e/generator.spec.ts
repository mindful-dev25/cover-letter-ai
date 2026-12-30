import { expect, test, type Page } from "@playwright/test";
import {
  addResume,
  BODY,
  claudeRequests,
  JOB,
  startAsGuest,
  queueClaude,
  resetTestData,
  useUniqueIp,
} from "./helpers";
import { TEST_ANTHROPIC_KEY } from "./testEnv";

const generateButton = (page: Page) => page.getByRole("button", { name: "Generate", exact: true });
const letter = (page: Page) => page.getByLabel("Letter", { exact: true });
const badge = (page: Page) => page.getByTestId("limit-badge");

async function openGenerator(page: Page) {
  await page.goto("/");
  await expect(badge(page)).toBeVisible();
}

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  // As a guest: the daily limit applies (the owner has none).
  await startAsGuest(page);
  await resetTestData(page);
  // Settings are remembered per browser; each test starts from the defaults.
  await page.evaluate(() => window.localStorage.clear());
});

test("writes an email in the required format (FR-17, acceptance 2 and 10)", async ({ page }) => {
  await addResume(page);
  await openGenerator(page);
  await expect(badge(page)).toHaveText("3 of 3 drafts left today");

  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: "Email" }).click();
  await generateButton(page).click();

  await expect(page.getByLabel("Subject")).toHaveValue(
    "Application for Senior Frontend Engineer – Acme",
  );
  await expect(letter(page)).toHaveValue(
    [
      "Hi Jane,",
      BODY,
      "You can see my work at https://alex.example.com.",
      "Thank you,\nAlex Example",
    ].join("\n\n"),
  );
  await expect(page.getByText("Senior Frontend Engineer at Acme")).toBeVisible();
  await expect(badge(page)).toHaveText("2 of 3 drafts left today");

  // The request Claude got: structured output, medium effort, refusal fallback, the right key.
  const [request] = await claudeRequests(page);
  const { authorization, "x-api-key": apiKey } = request?.headers ?? {};
  expect(apiKey ?? authorization?.replace(/^Bearer /, "")).toBe(TEST_ANTHROPIC_KEY);
  expect(request?.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
  expect(request?.body).toMatchObject({
    model: "claude-opus-5-6",
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema" } },
  });
});

test("writes a cover letter with no subject (FR-18, acceptance 3)", async ({ page }) => {
  await addResume(page);
  await openGenerator(page);
  await page.getByLabel("Job description").fill(JOB.replace("Hiring manager: Jane Doe", ""));
  await page.getByLabel("Claude model").selectOption({ label: "Haiku 5.5" });
  await generateButton(page).click();

  await expect(letter(page)).toHaveValue(
    [
      "Dear Hiring Manager,",
      BODY,
      "You can see my work at https://alex.example.com.",
      "Sincerely,\nAlex Example",
    ].join("\n\n"),
  );
  await expect(page.getByLabel("Subject")).toHaveCount(0);
  const [request] = await claudeRequests(page);
  expect(request?.body).toMatchObject({ model: "claude-haiku-5-5" });
});

test("offers only the newest models, also one newer than the app, and any effort (FR-13, CL-2)", async ({
  page,
}) => {
  await addResume(page);
  await openGenerator(page);
  const model = page.getByLabel("Claude model");
  const effort = page.getByLabel("Effort");
  await expect(model.getByRole("option")).toHaveText(["Sonnet 9", "Opus 5.6", "Haiku 5.5"]);
  await expect(model).toHaveValue("claude-opus-5-6");
  await expect(effort).toHaveValue("medium");

  await page.getByLabel("Job description").fill(JOB);
  await model.selectOption({ label: "Sonnet 9" });
  await effort.selectOption({ label: "High (slower)" });
  await generateButton(page).click();
  await expect(letter(page)).toHaveValue(new RegExp(BODY.slice(0, 40)));
  await expect(page.getByText("Sonnet 9", { exact: true }).last()).toBeVisible();

  // A revision uses the same model and effort, also after other ones are picked.
  await model.selectOption({ label: "Haiku 5.5" });
  await effort.selectOption({ label: "Low (faster)" });
  await page.getByLabel("Feedback", { exact: true }).fill("Mention mobile work.");
  await page.getByRole("button", { name: "Revise", exact: true }).click();
  await expect(letter(page)).toHaveValue(/React Native/);
  const requests = await claudeRequests(page);
  expect(requests).toHaveLength(2);
  for (const { body } of requests) {
    expect(body).toMatchObject({ model: "claude-sonnet-9", output_config: { effort: "high" } });
  }
});

test("moves a remembered model that is gone to the newest of its family", async ({ page }) => {
  await page.evaluate(() =>
    window.localStorage.setItem(
      "cover-letter-ai:generator",
      JSON.stringify({ model: "claude-sonnet-3-9", effort: "extreme" }),
    ),
  );
  await openGenerator(page);
  await expect(page.getByLabel("Claude model")).toHaveValue("claude-sonnet-9");
  await expect(page.getByLabel("Effort")).toHaveValue("medium");
});

test("stops at 3 drafts per IP and makes no Claude call after that (FR-44 – FR-48, acceptance 11)", async ({
  page,
  context,
}) => {
  const resumeId = await addResume(page);
  const body = {
    resumeId,
    jobDescription: JOB,
    outputType: "email",
    model: "claude-opus-5-5",
    humanize: { enabled: false, readability: "University", strength: "Balanced", model: "v11" },
  };
  for (let i = 0; i < 3; i++) {
    expect((await page.request.post("/api/generate", { data: body })).status()).toBe(201);
  }

  await openGenerator(page);
  await expect(badge(page)).toContainText("0 of 3 drafts left today");
  await expect(badge(page)).toContainText(/Next draft available tomorrow at \d{1,2}:\d{2}/);
  await expect(generateButton(page)).toBeDisabled();

  const refused = await page.request.post("/api/generate", { data: body });
  expect(refused.status()).toBe(429);
  expect(await refused.json()).toMatchObject({ error: "daily_limit_reached", remaining: 0 });
  expect(await claudeRequests(page)).toHaveLength(3);

  // Another IP still has its own 3 drafts.
  await useUniqueIp(context);
  expect((await page.request.post("/api/generate", { data: body })).status()).toBe(201);
});

test("keeps the inputs and offers a retry when Claude fails (CL-6, NFR-6)", async ({ page }) => {
  await addResume(page);
  await openGenerator(page);
  await queueClaude(page, [{ type: "refusal" }]);
  await page.getByLabel("Job description").fill(JOB);
  await generateButton(page).click();

  const error = page.locator("#generate-error");
  await expect(error).toContainText("Claude declined");
  await expect(page.getByLabel("Job description")).toHaveValue(JOB);
  await expect(badge(page)).toHaveText("3 of 3 drafts left today");

  await error.getByRole("button", { name: "Try again" }).click();
  await expect(letter(page)).toHaveValue(/^Dear Jane Doe,/);
  await expect(error).toHaveCount(0);
  await expect(badge(page)).toHaveText("2 of 3 drafts left today");
});

test("checks the inputs before calling Claude (FR-13)", async ({ page }) => {
  await addResume(page);
  await openGenerator(page);
  await page.getByLabel("Job description").fill("Too short.");
  await generateButton(page).click();
  await expect(page.getByText(/at least 100 characters/)).toBeVisible();
  expect(await claudeRequests(page)).toHaveLength(0);
});

test("remembers output type, model, effort and humanizer settings (FR-14)", async ({ page }) => {
  await addResume(page, "Frontend");
  await addResume(page, "Backend");
  await openGenerator(page);
  await page.getByLabel("Resume").selectOption({ label: "Frontend" });
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByLabel("Claude model").selectOption({ label: "Haiku 5.5" });
  await page.getByLabel("Effort").selectOption({ label: "Low (faster)" });
  await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  await page.getByRole("radio", { name: /^Stealth/ }).click();

  await page.reload();
  await expect(badge(page)).toBeVisible();
  await expect(page.getByLabel("Resume").locator("option:checked")).toHaveText("Frontend");
  await expect(page.getByRole("radio", { name: "Email" })).toBeChecked();
  await expect(page.getByLabel("Claude model")).toHaveValue("claude-haiku-5-5");
  await expect(page.getByLabel("Effort")).toHaveValue("low");
  await expect(page.getByRole("switch", { name: "Humanize with Undetectable AI" })).toBeChecked();
  await expect(page.getByRole("radio", { name: /^Stealth/ })).toBeChecked();
});

test("keeps a saved humanizer mode but resets older readability and strength", async ({ page }) => {
  await addResume(page);
  await page.evaluate(() =>
    window.localStorage.setItem(
      "cover-letter-ai:generator",
      JSON.stringify({
        humanize: {
          enabled: true,
          readability: "Journalist",
          strength: "More Human",
          model: "v11",
        },
      }),
    ),
  );
  await openGenerator(page);
  await expect(page.getByRole("switch", { name: "Humanize with Undetectable AI" })).toBeChecked();
  await expect(page.getByRole("radio", { name: /^Stealth/ })).toBeChecked();
  await page.getByLabel("Job description").fill(JOB);
  const request = page.waitForRequest("**/api/generate");
  await generateButton(page).click();
  expect((await request).postDataJSON().humanize).toEqual({
    enabled: true,
    readability: "University",
    strength: "Quality",
    model: "v11",
  });
});

test("points to the Resumes page when there are no resumes", async ({ page }) => {
  await openGenerator(page);
  await expect(page.getByRole("link", { name: "Upload one" })).toHaveAttribute("href", "/resumes");
  await expect(generateButton(page)).toBeDisabled();
});
