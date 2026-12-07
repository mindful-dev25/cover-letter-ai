import { expect, test, type Page } from "@playwright/test";
import {
  addResume,
  BODY,
  JOB,
  startAsGuest,
  queueClaude,
  resetTestData,
  REVISED_BODY,
  useUniqueIp,
} from "./helpers";

const letter = (page: Page) => page.getByLabel("Letter", { exact: true });
const draftList = (page: Page) => page.getByRole("list", { name: "Drafts" }).getByRole("listitem");

/** Creates a draft through the API with the company and role Claude "finds". */
async function createDraft(page: Page, resumeId: string, company: string, role: string) {
  await queueClaude(page, [{ type: "ok", output: { company, role } }]);
  const response = await page.request.post("/api/generate", {
    data: {
      resumeId,
      jobDescription: `${JOB}\nCompany: ${company}`,
      outputType: "cover_letter",
      model: "claude-opus-5-5",
      humanize: { enabled: false, readability: "University", strength: "Balanced", model: "v11" },
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).draft.id as string;
}

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  // As a guest: the daily limit applies (the owner has none).
  await startAsGuest(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
});

test("lists drafts newest first and searches by company or role (FR-40)", async ({ page }) => {
  const resumeId = await addResume(page);
  await createDraft(page, resumeId, "Acme", "Senior Frontend Engineer");
  await createDraft(page, resumeId, "Globex", "Data Analyst");
  await createDraft(page, resumeId, "Initech", "Frontend Developer");

  await page.goto("/history");
  await expect(draftList(page)).toHaveCount(3);
  await expect(draftList(page).nth(0)).toContainText("Frontend Developer at Initech");
  await expect(draftList(page).nth(1)).toContainText("Data Analyst at Globex");
  await expect(draftList(page).nth(2)).toContainText("Senior Frontend Engineer at Acme");
  await expect(draftList(page).nth(0)).toContainText("Cover letter");
  await expect(draftList(page).nth(0)).toContainText("Resume: Frontend");

  const search = page.getByLabel("Search by company or role");
  await search.fill("frontend");
  await expect(draftList(page)).toHaveCount(2);
  await expect(page.getByText("2 of 3 drafts match.")).toBeVisible();
  await search.fill("globex");
  await expect(draftList(page)).toHaveCount(1);
  await expect(draftList(page)).toContainText("Data Analyst at Globex");
  await search.fill("nothing like this");
  await expect(page.getByText("No drafts match “nothing like this”.")).toBeVisible();
});

test("opens a draft in the Generator, ready for feedback and edits (FR-40)", async ({ page }) => {
  const resumeId = await addResume(page);
  const id = await createDraft(page, resumeId, "Acme", "Senior Frontend Engineer");

  await page.goto("/history");
  await page.getByRole("link", { name: "Senior Frontend Engineer at Acme" }).click();
  await expect(page).toHaveURL(`/?draft=${id}`);
  await expect(letter(page)).toHaveValue(new RegExp(BODY.slice(0, 40)));
  await expect(page.getByLabel("Job description")).toHaveValue(/Company: Acme/);
  // Opening a draft uses no daily draft.
  await expect(page.getByTestId("limit-badge")).toHaveText("2 of 3 drafts left today");

  await page.getByLabel("Feedback").fill("Mention my React Native experience");
  await page.getByRole("button", { name: "Revise" }).click();
  await expect(letter(page)).toHaveValue(new RegExp(REVISED_BODY.slice(0, 40)));

  // Reloading keeps the draft, with its versions.
  await page.reload();
  await expect(letter(page)).toHaveValue(new RegExp(REVISED_BODY.slice(0, 40)));
  await expect(page.getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(2);

  // The Generator link starts fresh.
  await page.getByRole("link", { name: "Generator" }).click();
  await expect(page).toHaveURL("/");
  await expect(letter(page)).toHaveCount(0);
  await expect(page.getByText("Your draft will appear here after you generate it.")).toBeVisible();
});

test("a new draft gets its own address, so a reload keeps it", async ({ page }) => {
  await addResume(page);
  await page.goto("/");
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(letter(page)).toHaveValue(new RegExp(BODY.slice(0, 40)));
  await expect(page).toHaveURL(/\/\?draft=[0-9a-f-]{36}$/);
  await page.reload();
  await expect(letter(page)).toHaveValue(new RegExp(BODY.slice(0, 40)));
});

test("explains a draft that no longer exists", async ({ page }) => {
  await page.goto(`/?draft=${crypto.randomUUID()}`);
  await expect(page.getByRole("alert").filter({ hasText: "no longer exists" })).toBeVisible();
});

test("deletes a draft after confirming (FR-41)", async ({ page }) => {
  const resumeId = await addResume(page);
  const keep = await createDraft(page, resumeId, "Acme", "Engineer");
  const gone = await createDraft(page, resumeId, "Globex", "Analyst");

  await page.goto("/history");
  await page.getByRole("button", { name: "Delete Analyst at Globex" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete “Analyst at Globex”?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(draftList(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Delete Analyst at Globex" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Deleted “Analyst at Globex”.")).toBeVisible();
  await expect(draftList(page)).toHaveCount(1);
  await expect(draftList(page)).toContainText("Engineer at Acme");

  // Gone from storage and the index, and the other draft is untouched.
  expect((await page.request.get(`/api/drafts/${gone}`)).status()).toBe(404);
  expect((await page.request.get(`/api/drafts/${keep}`)).status()).toBe(200);
  const { drafts } = await (await page.request.get("/api/drafts")).json();
  expect(drafts.map((d: { id: string }) => d.id)).toEqual([keep]);
  await page.reload();
  await expect(draftList(page)).toHaveCount(1);
});

test("shows an empty History with a way to start", async ({ page }) => {
  await page.goto("/history");
  await expect(page.getByText("No drafts yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Generate one" })).toHaveAttribute("href", "/");
});
