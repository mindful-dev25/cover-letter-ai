import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { readPdf } from "../support/readPdf";
import { addResume, BODY, JOB, startAsGuest, resetTestData, useUniqueIp } from "./helpers";

const SUBJECT = "Application for Senior Frontend Engineer – Acme";
const EMAIL = [
  "Hi Jane,",
  BODY,
  "You can see my work at https://alex.example.com.",
  "Thank you,\nAlex Example",
].join("\n\n");

const letter = (page: Page) => page.getByLabel("Letter", { exact: true });

async function generate(page: Page, outputType: "Email" | "Cover letter") {
  await page.goto("/");
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: outputType }).click();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(letter(page)).toHaveValue(/You can see my work at/);
}

async function downloadPdf(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const file = await download;
  const pdf = await readPdf(new Uint8Array(await readFile((await file.path())!)));
  return { name: file.suggestedFilename(), pdf };
}

/** The clipboard text; Windows hands it back with CRLF line endings. */
const clipboard = async (page: Page) =>
  (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // As a guest: the daily limit applies (the owner has none).
  await startAsGuest(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
  await addResume(page);
});

test("downloads a named PDF of the email with a clickable link (FR-35 – FR-37, acceptance 7)", async ({
  page,
}) => {
  await generate(page, "Email");
  const { name, pdf } = await downloadPdf(page);

  expect(name).toBe("Alex Example - Acme - Senior Frontend Engineer - Email.pdf");
  expect(pdf.pages).toHaveLength(1);
  // Playwright's browser reports en-US, so the page is US Letter.
  expect(pdf.pages[0]).toMatchObject({ width: 612, height: 792 });
  const text = pdf.pages[0]!.text;
  expect(text).toContain(`Subject: ${SUBJECT}`);
  expect(text).toContain("Hi Jane,");
  expect(text).toContain("You can see my work at https://alex.example.com.");
  expect(text).toContain("Alex Example");
  expect(text.replace(/\s+/g, " ")).toContain(BODY);
  expect(pdf.pages[0]!.links).toEqual([expect.stringMatching(/^https:\/\/alex\.example\.com\/?$/)]);
});

test("exports what's on screen, including an unsaved edit", async ({ page }) => {
  await generate(page, "Cover letter");
  await letter(page).fill((await letter(page).inputValue()).replace("Sincerely,", "With thanks,"));
  const { name, pdf } = await downloadPdf(page);
  expect(name).toBe("Alex Example - Acme - Senior Frontend Engineer - Cover Letter.pdf");
  expect(pdf.pages[0]!.text).toContain("With thanks,");
  expect(pdf.pages[0]!.text).not.toContain("Subject:");
});

test("copies the subject, the body and everything (FR-38)", async ({ page }) => {
  await generate(page, "Email");
  await page.getByRole("button", { name: "Copy subject" }).click();
  await expect(page.getByText("Copied the subject.")).toBeVisible();
  expect(await clipboard(page)).toBe(SUBJECT);

  await page.getByRole("button", { name: "Copy body" }).click();
  expect(await clipboard(page)).toBe(EMAIL);

  await page.getByRole("button", { name: "Copy all" }).click();
  expect(await clipboard(page)).toBe(`Subject: ${SUBJECT}\n\n${EMAIL}`);
  // Copying uses no daily draft.
  await expect(page.getByTestId("limit-badge")).toHaveText("2 of 3 drafts left today");
});

test("offers only Copy all for a cover letter", async ({ page }) => {
  await generate(page, "Cover letter");
  await expect(page.getByRole("button", { name: "Copy subject" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy body" })).toHaveCount(0);
  await page.getByRole("button", { name: "Copy all" }).click();
  expect(await clipboard(page)).toBe(await letter(page).inputValue());
});

test.describe("outside the US", () => {
  test.use({ locale: "en-GB" });

  test("uses A4 paper", async ({ page }) => {
    await generate(page, "Cover letter");
    const { pdf } = await downloadPdf(page);
    expect(pdf.pages[0]!.width).toBeCloseTo(595.28, 1);
    expect(pdf.pages[0]!.height).toBeCloseTo(841.89, 1);
  });
});
