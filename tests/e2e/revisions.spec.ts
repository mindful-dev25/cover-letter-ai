import { expect, test, type Page } from "@playwright/test";
import {
  PORTFOLIO_LINE,
  addResume,
  BODY,
  claudeRequests,
  JOB,
  startAsGuest,
  queueClaude,
  resetTestData,
  REVISED_BODY,
  undetectableRequests,
  useUniqueIp,
} from "./helpers";

const HUMANIZED =
  "At Brightpath Labs I rebuilt the customer dashboard in React and TypeScript, and pages now load 40% faster. I want to bring that same care for fast, accessible interfaces to your team. I'd love to help your customers feel the difference too.";
const coverLetter = (body: string) =>
  ["Dear Jane Doe,", body, PORTFOLIO_LINE, "Sincerely,\nAlex Example"].join("\n\n");

const letter = (page: Page) => page.getByLabel("Letter", { exact: true });
const badge = (page: Page) => page.getByTestId("limit-badge");
const saveStatus = (page: Page) => page.getByTestId("save-status");
const versions = (page: Page) => page.getByRole("list", { name: "Versions" }).getByRole("listitem");
/** The first status check of humanizing happens after 5 s (FR-23). */
const HUMANIZE_WAIT = { timeout: 15_000 };

/** Generates a cover letter through the UI and returns the draft id. */
async function generate(page: Page, { humanize = false } = {}) {
  await page.goto("/");
  await expect(badge(page)).toBeVisible();
  await page.getByLabel("Job description").fill(JOB);
  if (humanize) await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  const response = page.waitForResponse("**/api/generate");
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const id = (await (await response).json()).draft.id as string;
  await expect(letter(page)).toHaveValue(coverLetter(BODY));
  return id;
}

async function reviseWith(page: Page, feedback: string) {
  await page.getByLabel("Feedback").fill(feedback);
  await page.getByRole("button", { name: "Revise" }).click();
}

const storedDraft = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/drafts/${id}`)).json()).draft as {
    currentVersionId: string;
    versions: Array<{ id: string; kind: string; fullText: string; feedback: string | null }>;
  };

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  // As a guest: the daily limit applies (the owner has none).
  await startAsGuest(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
  await addResume(page);
});

test("revises the draft with feedback as a new version (FR-28 – FR-31, acceptance 5)", async ({
  page,
}) => {
  const id = await generate(page);
  await reviseWith(page, "Mention my React Native experience");

  await expect(letter(page)).toHaveValue(coverLetter(REVISED_BODY));
  await expect(page.getByLabel("Feedback")).toHaveValue("");
  await expect(versions(page)).toHaveCount(2);
  await expect(versions(page).first()).toContainText("2. Revised");
  await expect(versions(page).first()).toContainText("“Mention my React Native experience”");
  await expect(versions(page).first()).toContainText("Current");

  // Claude got the current letter, with {link} for the address (FR-16), and the feedback (FR-29).
  const [, revision] = await claudeRequests(page);
  const message = (revision?.body.messages as Array<{ content: string }>)[0]!.content;
  const current = coverLetter(BODY).replace("https://alex.example.com", "{link}");
  expect(message).toContain(`<current_letter>\n${current}\n</current_letter>`);
  expect(message).toContain("<feedback>\nMention my React Native experience\n</feedback>");

  // Any number of times (FR-31); a guest's revisions use daily drafts too (FR-44).
  await reviseWith(page, "Less formal");
  await expect(versions(page)).toHaveCount(3);
  await expect(badge(page)).toContainText("0 of 3 drafts left today");
  const draft = await storedDraft(page, id);
  expect(draft.versions.map((v) => v.feedback)).toEqual([
    null,
    "Mention my React Native experience",
    "Less formal",
  ]);
});

test("a guest can't revise once the daily limit is used up (acceptance 11)", async ({ page }) => {
  await generate(page);
  for (let i = 0; i < 1; i++) {
    const response = await page.request.post("/api/generate", {
      data: {
        resumeId: (await (await page.request.get("/api/resumes")).json()).resumes[0].id,
        jobDescription: JOB.repeat(2),
        outputType: "email",
        model: "claude-haiku-5-5",
        humanize: { enabled: false, readability: "University", strength: "Balanced", model: "v11" },
      },
    });
    expect(response.status()).toBe(201);
  }
  // The third use of the day: a revision.
  await reviseWith(page, "Mention my React Native experience");
  await expect(letter(page)).toHaveValue(coverLetter(REVISED_BODY));
  await expect(badge(page)).toContainText("0 of 3 drafts left today");
  await expect(page.getByText(/so revising is paused until one frees up/)).toBeVisible();
  await page.getByLabel("Feedback").fill("Less formal");
  await expect(page.getByRole("button", { name: "Revise" })).toBeDisabled();

  // The API refuses too, without calling Claude.
  const before = (await claudeRequests(page)).length;
  const draftId = new URL(page.url()).searchParams.get("draft");
  const { draft } = await (await page.request.get(`/api/drafts/${draftId}`)).json();
  const refused = await page.request.post(`/api/drafts/${draft.id}/revise`, {
    data: { versionId: draft.currentVersionId, feedback: "Less formal" },
  });
  expect(refused.status()).toBe(429);
  expect(await refused.json()).toMatchObject({ error: "daily_limit_reached", remaining: 0 });
  expect(await claudeRequests(page)).toHaveLength(before);
});

test("shows Claude's error and keeps the feedback for Try again", async ({ page }) => {
  await generate(page);
  await queueClaude(page, [{ type: "refusal" }]);
  await reviseWith(page, "Make it funnier");
  await expect(page.locator("#revise-error")).toContainText("Claude declined");
  await expect(page.getByLabel("Feedback")).toHaveValue("Make it funnier");
  await expect(letter(page)).toHaveValue(coverLetter(BODY));

  await page.locator("#revise-error").getByRole("button", { name: "Try again" }).click();
  await expect(letter(page)).toHaveValue(coverLetter(REVISED_BODY));
  await expect(page.locator("#revise-error")).toHaveCount(0);
});

test("saves manual edits automatically as one version (FR-32, FR-33, acceptance 6)", async ({
  page,
}) => {
  const id = await generate(page);
  const edited = coverLetter(BODY).replace("Sincerely,", "With thanks,");
  await letter(page).fill(edited);
  await expect(saveStatus(page)).toHaveText(/Unsaved changes/);
  await expect(saveStatus(page)).toHaveText("Saved", { timeout: 5_000 });

  // Keep typing: the same "Manual edit" version is updated, not a new one per pause.
  await letter(page).fill(`${edited} Extra line.`);
  await expect(saveStatus(page)).toHaveText(/Unsaved changes/);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saveStatus(page)).toHaveText("Saved");

  const draft = await storedDraft(page, id);
  expect(draft.versions.map((v) => v.kind)).toEqual(["generated", "edited"]);
  expect(draft.versions[1]?.fullText).toBe(`${edited} Extra line.`);
  expect(draft.currentVersionId).toBe(draft.versions[1]?.id);
  await expect(versions(page).first()).toContainText("2. Manual edit");

  // A revision is sent the edited text, and the app assembles the revised letter with its own
  // sign-off. The next edit after it is a new version.
  await reviseWith(page, "Shorter");
  await expect(letter(page)).toHaveValue(coverLetter(REVISED_BODY));
  const [, revision] = await claudeRequests(page);
  expect((revision?.body.messages as Array<{ content: string }>)[0]!.content).toContain(
    "With thanks,",
  );
  await letter(page).fill(coverLetter(REVISED_BODY).replace("Sincerely,", "Best,"));
  await expect(saveStatus(page)).toHaveText("Saved", { timeout: 5_000 });
  expect((await storedDraft(page, id)).versions.map((v) => v.kind)).toEqual([
    "generated",
    "edited",
    "revised",
    "edited",
  ]);
});

test("offers other subjects for an email and saves the one picked (FR-62)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const subject = page.getByLabel("Subject", { exact: true });
  await expect(subject).toHaveValue("Application for Senior Frontend Engineer – Acme");
  const others = page.getByRole("group", { name: "Or use one of these:" });
  await expect(others.getByRole("button")).toHaveCount(2);

  const picked = "Senior Frontend Engineer: pages 40% faster";
  await others.getByRole("button", { name: picked }).click();
  await expect(subject).toHaveValue(picked);
  // The first subject is now among the others, so nothing is lost.
  await expect(
    others.getByRole("button", { name: "Application for Senior Frontend Engineer – Acme" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.reload();
  await expect(subject).toHaveValue(picked);
  await expect(others.getByRole("button")).toHaveCount(2);
});

test("views and restores an older version (FR-34, acceptance 6)", async ({ page }) => {
  await generate(page);
  await reviseWith(page, "Mention my React Native experience");
  await expect(letter(page)).toHaveValue(coverLetter(REVISED_BODY));

  await page.getByRole("button", { name: "View version 1" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("version-text")).toHaveText(coverLetter(BODY));
  await dialog.getByRole("button", { name: "Restore this version" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(letter(page)).toHaveValue(coverLetter(BODY));
  await expect(versions(page)).toHaveCount(3);
  await expect(versions(page).first()).toContainText("3. Restored");
  await expect(versions(page).first()).toContainText("Current");

  // The current version has no Restore button.
  await page.getByRole("button", { name: "View version 3" }).click();
  await expect(dialog.getByRole("button", { name: "Restore this version" })).toHaveCount(0);
});

test("humanizes the revised body again when the humanizer is on (FR-30)", async ({ page }) => {
  await generate(page, { humanize: true });
  await expect(letter(page)).toHaveValue(coverLetter(HUMANIZED), HUMANIZE_WAIT);
  await reviseWith(page, "Mention my React Native experience");
  await expect(page.getByText("Humanizing with Undetectable AI…")).toBeVisible();
  await expect(letter(page)).toHaveValue(coverLetter(HUMANIZED), HUMANIZE_WAIT);
  await expect(page.getByText("Humanizing with Undetectable AI…")).toHaveCount(0);

  const submits = (await undetectableRequests(page)).filter((r) => r.path === "/submit");
  expect(submits.map((r) => r.body.content)).toEqual([BODY, REVISED_BODY]);
});

test("humanizes a hand-edited letter but keeps the edits around the body", async ({ page }) => {
  await generate(page);
  const humanizeButton = page.getByRole("button", { name: "Humanize", exact: true });

  // Without the greeting the body can't be found, so Humanize is turned off.
  await letter(page).fill(BODY);
  await expect(humanizeButton).toBeDisabled();
  await expect(page.locator("#humanize-unavailable")).toBeVisible();

  const edited = coverLetter(BODY).replace("Sincerely,", "Warmly,");
  await letter(page).fill(edited);
  await expect(humanizeButton).toBeEnabled();
  await humanizeButton.click();
  await expect(letter(page)).toHaveValue(
    coverLetter(HUMANIZED).replace("Sincerely,", "Warmly,"),
    HUMANIZE_WAIT,
  );
  const [submit] = (await undetectableRequests(page)).filter((r) => r.path === "/submit");
  expect(submit?.body.content).toBe(BODY);
  await page.getByRole("button", { name: "Claude original" }).click();
  await expect(letter(page)).toHaveValue(edited);
});
