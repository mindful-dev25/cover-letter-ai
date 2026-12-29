import { expect, test, type Page } from "@playwright/test";
import {
  addResume,
  BODY,
  JOB,
  startAsGuest,
  queueClaude,
  queueUndetectable,
  resetTestData,
  undetectableRequests,
  useUniqueIp,
} from "./helpers";
import { TEST_UNDETECTABLE_KEY } from "./testEnv";

/** What the mock Undetectable returns by default (tidied to one paragraph by the app). */
const HUMANIZED =
  "At Brightpath Labs I rebuilt the customer dashboard in React and TypeScript, and pages now load 40% faster. I want to bring that same care for fast, accessible interfaces to your team. I'd love to help your customers feel the difference too.";
const PORTFOLIO = "You can see my work at https://alex.example.com.";

/** The first status check happens 5 s after submitting (FR-23), past Playwright's default wait. */
const HUMANIZE_WAIT = { timeout: 15_000 };

const letter = (page: Page) => page.getByLabel("Letter", { exact: true });
const badge = (page: Page) => page.getByTestId("limit-badge");
const versionButton = (page: Page, name: "Claude original" | "Humanized") =>
  page.getByRole("group", { name: "Version shown" }).getByRole("button", { name });
const humanizeError = (page: Page) => page.locator("#humanize-error");

async function generate(page: Page, { email = false, humanize = true } = {}) {
  await page.goto("/");
  await expect(badge(page)).toBeVisible();
  await page.getByLabel("Job description").fill(JOB);
  if (email) await page.getByRole("radio", { name: "Email" }).click();
  if (humanize) await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
}

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  // As a guest: the daily limit applies (the owner has none).
  await startAsGuest(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
  await addResume(page);
});

test("replaces only the body and can switch back (FR-21, FR-26, acceptance 4)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  // Modes as on undetectable.ai; Stealth (v11) is the default. No readability or strength.
  await expect(page.getByRole("radio", { name: /^Stealth/ })).toBeChecked();
  await expect(page.getByLabel("Readability")).toHaveCount(0);
  await page.getByRole("radio", { name: /^Undetectable/ }).click();
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: "Email" }).click();
  const generated = page.waitForResponse("**/api/generate");
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const draftId = (await (await generated).json()).draft.id as string;

  const subject = "Application for Senior Frontend Engineer – Acme";
  await expect(versionButton(page, "Humanized")).toHaveAttribute(
    "aria-pressed",
    "true",
    HUMANIZE_WAIT,
  );
  await expect(letter(page)).toHaveValue(
    ["Hi Jane,", HUMANIZED, PORTFOLIO, "Thank you,\nAlex Example"].join("\n\n"),
  );
  await expect(page.getByLabel("Subject")).toHaveValue(subject);

  await versionButton(page, "Claude original").click();
  await expect(versionButton(page, "Claude original")).toHaveAttribute("aria-pressed", "true");
  await expect(letter(page)).toHaveValue(
    ["Hi Jane,", BODY, PORTFOLIO, "Thank you,\nAlex Example"].join("\n\n"),
  );
  await expect(page.getByLabel("Subject")).toHaveValue(subject);
  await versionButton(page, "Humanized").click();
  await expect(letter(page)).toContainText(HUMANIZED);

  // Only the body went to Undetectable, with the chosen mode's model and the email purpose (FR-22).
  const requests = await undetectableRequests(page);
  const submit = requests.find((r) => r.path === "/submit");
  expect(submit?.headers.apikey).toBe(TEST_UNDETECTABLE_KEY);
  expect(submit?.body).toEqual({
    content: BODY,
    readability: "University",
    purpose: "Business Material",
    strength: "Balanced",
    model: "v11sr",
  });
  expect(requests.filter((r) => r.path === "/document").length).toBeGreaterThanOrEqual(1);

  // Saved as a second version, now the current one. Humanizing used no extra draft (FR-44).
  await expect(badge(page)).toHaveText("2 of 3 drafts left today");
  const { draft } = await (await page.request.get(`/api/drafts/${draftId}`)).json();
  const [original, humanized] = draft.versions;
  expect(draft.versions.map((v: { kind: string }) => v.kind)).toEqual(["generated", "humanized"]);
  expect(draft.currentVersionId).toBe(humanized.id);
  expect(humanized).toMatchObject({
    subject,
    body: HUMANIZED,
    sourceVersionId: original.id,
    undetectableDocumentId: expect.any(String),
  });
});

test("keeps the Claude draft when humanizing fails, and Retry humanize works (FR-25)", async ({
  page,
}) => {
  await queueUndetectable(page, [{ type: "error", status: 402, body: { error: "Out of words" } }]);
  await generate(page);

  await expect(humanizeError(page)).toContainText("out of credits");
  await expect(letter(page)).toContainText(BODY);
  await expect(page.getByRole("group", { name: "Version shown" })).toHaveCount(0);

  await humanizeError(page).getByRole("button", { name: "Retry humanize" }).click();
  await expect(versionButton(page, "Humanized")).toHaveAttribute(
    "aria-pressed",
    "true",
    HUMANIZE_WAIT,
  );
  await expect(letter(page)).toContainText(HUMANIZED);
  await expect(humanizeError(page)).toHaveCount(0);
  // Retrying doesn't use a draft (FR-44).
  await expect(badge(page)).toHaveText("2 of 3 drafts left today");
  const submits = (await undetectableRequests(page)).filter((r) => r.path === "/submit");
  expect(submits.map((r) => r.body.purpose)).toEqual(["Cover Letter", "Cover Letter"]);
});

test("rewrites only the sentences that make no sense (FR-59)", async ({ page }) => {
  await queueUndetectable(page, [
    { type: "ok", output: HUMANIZED.replace("in React and", "in Respond and") },
  ]);
  await queueClaude(page, [
    { type: "ok" }, // the draft
    {
      type: "ok",
      output: {
        replace: { 1: HUMANIZED.slice(0, HUMANIZED.indexOf(". ") + 1) },
      },
    },
  ]);
  await generate(page);
  await expect(versionButton(page, "Humanized")).toBeVisible(HUMANIZE_WAIT);
  await expect(letter(page)).toContainText(HUMANIZED);
});

test("repeats only the review when that failed, without humanizing again (FR-59)", async ({
  page,
}) => {
  await queueClaude(page, [{ type: "ok" }, { type: "max_tokens" }]);
  await generate(page);
  await expect(humanizeError(page)).toContainText("couldn't be reviewed", HUMANIZE_WAIT);
  await expect(letter(page)).toContainText(BODY);

  await humanizeError(page).getByRole("button", { name: "Retry review" }).click();
  await expect(versionButton(page, "Humanized")).toHaveAttribute("aria-pressed", "true");
  await expect(letter(page)).toContainText(HUMANIZED);
  await expect(humanizeError(page)).toHaveCount(0);
  const submits = (await undetectableRequests(page)).filter((r) => r.path === "/submit");
  expect(submits).toHaveLength(1);
});

test("keeps the Claude draft when the humanized text is still wrong (FR-59)", async ({ page }) => {
  const wrong = { type: "ok", output: { replace: { 1: "I made it 90% faster." } } };
  await queueClaude(page, [{ type: "ok" }, wrong, wrong]);
  await generate(page);
  await expect(humanizeError(page)).toContainText("still wrong after the review", HUMANIZE_WAIT);
  await expect(letter(page)).toContainText(BODY);
  await expect(humanizeError(page).getByRole("button", { name: "Retry humanize" })).toBeVisible();
});

test("treats “Insufficient credits” with HTTP 400 as out of credits (FR-25)", async ({ page }) => {
  await queueUndetectable(page, [
    { type: "error", status: 400, body: { error: "Insufficient credits" } },
  ]);
  await generate(page);
  await expect(humanizeError(page)).toContainText("out of credits");
  await expect(humanizeError(page).getByRole("button", { name: "Retry humanize" })).toBeVisible();
});

test("waits while Undetectable is still working", async ({ page }) => {
  await queueUndetectable(page, [{ type: "ok", pendingPolls: 1 }]);
  await generate(page);
  await expect(page.getByText("Humanizing with Undetectable AI…")).toBeVisible();
  await expect(letter(page)).toContainText(BODY);
  await expect(letter(page)).toContainText(HUMANIZED, { timeout: 20_000 }); // two polls
  // Two polls, then the review gets the finished text itself (FR-59).
  const reads = (await undetectableRequests(page)).filter((r) => r.path === "/document");
  expect(reads).toHaveLength(3);
});

test("gives up after 90 seconds (FR-23)", async ({ page }) => {
  await page.clock.install();
  await queueUndetectable(page, [{ type: "never" }]);
  await generate(page);
  await expect(page.getByText("Humanizing with Undetectable AI…")).toBeVisible();

  // Jump the page's clock ahead until the deadline has passed and the next poll gives up.
  await expect(async () => {
    await page.clock.fastForward(30_000);
    await expect(humanizeError(page)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(humanizeError(page)).toContainText("didn't finish within 90 seconds");
  await expect(letter(page)).toContainText(BODY);
  await expect(humanizeError(page).getByRole("button", { name: "Retry humanize" })).toBeVisible();
});

test("skips humanizing a body under 50 characters (FR-24)", async ({ page }) => {
  await queueClaude(page, [
    { type: "ok", output: { body: "I build UIs. They're fast. I'd love to help." } },
  ]);
  await generate(page);
  await expect(page.getByText(/Not humanized: Undetectable AI needs at least 50/)).toBeVisible();
  await expect(letter(page)).toContainText("I build UIs. They're fast. I'd love to help.");
  expect(await undetectableRequests(page)).toHaveLength(0);
});

test("sends nothing to Undetectable when the switch is off", async ({ page }) => {
  await generate(page, { humanize: false });
  await expect(letter(page)).toContainText(BODY);
  await expect(page.getByRole("group", { name: "Version shown" })).toHaveCount(0);
  expect(await undetectableRequests(page)).toHaveLength(0);
});
