import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { loginFromScratch, resetTestData, useUniqueIp } from "./helpers";

const fixture = (name: string) => path.join(__dirname, "..", "fixtures", name);
const RESUME_KEYS = [
  "applicantName",
  "createdAt",
  "extractedText",
  "fileName",
  "id",
  "label",
  "portfolioUrl",
  "updatedAt",
];

const uploadInput = (page: Page) => page.getByLabel("Upload resume PDFs");
const pendingCard = (page: Page, fileName: string) =>
  page.getByRole("region", { name: `New resume ${fileName}` });
const savedList = (page: Page) => page.getByRole("list", { name: "Saved resumes" });
const savedCard = (page: Page, label: string) =>
  savedList(page).getByRole("article", { name: label, exact: true });

async function fillAndSave(page: Page, fileName: string, label?: string) {
  const card = pendingCard(page, fileName);
  if (label) await card.getByLabel("Label").fill(label);
  await card.getByLabel("Applicant name").fill("Alex Example");
  await card.getByLabel("Portfolio URL").fill("https://alex.example.com");
  await card.getByRole("button", { name: "Save resume" }).click();
  await expect(card).toHaveCount(0);
}

/** Uploads one fixture and saves it with the given label. */
async function addResume(page: Page, fileName: string, label: string) {
  await uploadInput(page).setInputFiles(fixture(fileName));
  await fillAndSave(page, fileName, label);
  await expect(savedCard(page, label)).toBeVisible();
}

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await loginFromScratch(page);
  // The e2e servers keep data in memory; start each test with no resumes.
  await resetTestData(page);
  await page.getByRole("link", { name: "Resumes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumes" })).toBeVisible();
  await expect(page.getByText("No resumes yet. Upload a PDF to get started.")).toBeVisible();
});

test("uploads several PDFs at once and saves them (FR-5 – FR-9)", async ({ page }) => {
  const files = ["resume-frontend.pdf", "resume-backend.pdf", "resume-design.pdf"];
  await uploadInput(page).setInputFiles(files.map(fixture));

  for (const name of files) await expect(pendingCard(page, name)).toBeVisible();
  // Text from both pages of the two-page PDF was extracted.
  const frontend = pendingCard(page, "resume-frontend.pdf");
  await frontend.getByText("Show extracted text").click();
  await expect(frontend.getByText(/Brightpath Labs/)).toBeVisible();
  await expect(frontend.getByText(/Testing Library, Playwright/)).toBeVisible();

  // Saving without name and URL shows field errors.
  await frontend.getByLabel("Applicant name").fill("");
  await frontend.getByLabel("Portfolio URL").fill("");
  await frontend.getByRole("button", { name: "Save resume" }).click();
  await expect(
    frontend.getByText(/name/i).and(frontend.locator(".text-destructive")).first(),
  ).toBeVisible();

  await fillAndSave(page, "resume-frontend.pdf");
  // The next cards were filled when the files were read, before anything was saved.
  await fillAndSave(page, "resume-backend.pdf");
  await fillAndSave(page, "resume-design.pdf");

  await expect(savedList(page).getByRole("article")).toHaveCount(3);
  for (const label of ["resume-frontend", "resume-backend", "resume-design"]) {
    await expect(savedCard(page, label)).toBeVisible();
  }

  // Still there after a reload.
  await page.reload();
  await expect(savedList(page).getByRole("article")).toHaveCount(3);
});

test("fills in the name and portfolio URL when the resume makes them obvious", async ({ page }) => {
  await uploadInput(page).setInputFiles(
    ["resume-frontend.pdf", "resume-backend.pdf", "resume-design.pdf"].map(fixture),
  );
  const values = async (fileName: string) => {
    const card = pendingCard(page, fileName);
    await expect(card).toBeVisible();
    return [
      await card.getByLabel("Applicant name").inputValue(),
      await card.getByLabel("Portfolio URL").inputValue(),
    ];
  };
  // Written in the header.
  expect(await values("resume-frontend.pdf")).toEqual(["Alex Example", "https://alex.example.com"]);
  await expect(pendingCard(page, "resume-frontend.pdf")).toContainText(
    "The name and portfolio URL came from the resume",
  );
  // No address anywhere: only the name.
  expect(await values("resume-backend.pdf")).toEqual(["Alex Example", ""]);
  // A "Portfolio" link in the PDF.
  expect(await values("resume-design.pdf")).toEqual([
    "Alex Example",
    "https://alex-designs.example.com",
  ]);

  // Saved as filled in.
  await pendingCard(page, "resume-frontend.pdf")
    .getByRole("button", { name: "Save resume" })
    .click();
  await expect(savedCard(page, "resume-frontend")).toContainText("https://alex.example.com");
});

test("a resume uploaded here shows up in the Generator straight away", async ({ page }) => {
  // Visit the Generator first, so its earlier "no resumes" answer could be reused.
  await page.goto("/");
  await expect(page.getByText("No resumes yet.")).toBeVisible();
  const list = await page.request.get("/api/resumes");
  // API answers depend on the visitor: no browser or CDN may cache them.
  expect(list.headers()["cache-control"]).toBe("private, no-store");

  await page.getByRole("link", { name: "Upload one" }).click();
  await uploadInput(page).setInputFiles(fixture("resume-frontend.pdf"));
  await pendingCard(page, "resume-frontend.pdf")
    .getByRole("button", { name: "Save resume" })
    .click();
  await expect(savedCard(page, "resume-frontend")).toBeVisible();

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Generator" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
  // The earlier Resumes page stays in the document, hidden, so look only at what's shown.
  await expect(page.getByRole("combobox", { name: "Resume", exact: true })).toHaveValue(
    /[0-9a-f-]{36}/,
  );
  await expect(page.getByText("No resumes yet.")).toBeHidden();
});

test("stores only the extracted text and file name, never the PDF (FR-6)", async ({ page }) => {
  await addResume(page, "resume-backend.pdf", "Backend");
  const { resumes } = await (await page.request.get("/api/resumes")).json();
  expect(resumes).toHaveLength(1);

  const response = await page.request.get(`/api/resumes/${resumes[0].id}`);
  const { resume } = await response.json();
  expect(Object.keys(resume).sort()).toEqual(RESUME_KEYS);
  expect(resume).toMatchObject({
    label: "Backend",
    fileName: "resume-backend.pdf",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
  });
  expect(resume.extractedText).toContain("Ledgerly");
  expect(resume.extractedText).not.toContain("%PDF");
});

test("explains why a scanned PDF or a non-PDF can't be used (FR-7)", async ({ page }) => {
  await uploadInput(page).setInputFiles([
    {
      name: "scanned.pdf",
      mimeType: "application/pdf",
      buffer: readFileSync(fixture("scanned.pdf")),
    },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("plain text") },
  ]);
  const failures = page.getByRole("list", { name: "Files that could not be read" });
  await expect(failures.getByRole("listitem")).toHaveCount(2);
  await expect(failures.getByText(/scanned\.pdf.*No text found/)).toBeVisible();
  await expect(failures.getByText(/notes\.txt/)).toBeVisible();
  await expect(page.getByRole("region", { name: /^New resume/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Dismiss message about scanned.pdf" }).click();
  await expect(failures.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("No resumes yet. Upload a PDF to get started.")).toBeVisible();
});

test("edits a resume's label and text (FR-10)", async ({ page }) => {
  await addResume(page, "resume-design.pdf", "Design");
  await savedCard(page, "Design").getByRole("button", { name: "Edit" }).click();

  const dialog = page.getByRole("dialog", { name: "Edit resume" });
  await dialog.getByLabel("Label").fill("Product design");
  await dialog
    .getByLabel("Extracted text")
    .fill("Alex Example, Product Designer at Fieldnote. Figma, prototyping and user research.");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(savedCard(page, "Product design")).toBeVisible();

  await page.reload();
  await expect(savedCard(page, "Product design")).toBeVisible();
  const { resumes } = await (await page.request.get("/api/resumes")).json();
  expect(resumes[0].extractedText).toBe(
    "Alex Example, Product Designer at Fieldnote. Figma, prototyping and user research.",
  );
});

test("deletes a resume after confirmation (FR-11)", async ({ page }) => {
  await addResume(page, "resume-backend.pdf", "Backend");
  await savedCard(page, "Backend").getByRole("button", { name: "Delete" }).click();

  const confirm = page.getByRole("alertdialog", { name: "Delete “Backend”?" });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(savedCard(page, "Backend")).toBeVisible();

  await savedCard(page, "Backend").getByRole("button", { name: "Delete" }).click();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No resumes yet. Upload a PDF to get started.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No resumes yet. Upload a PDF to get started.")).toBeVisible();
});

test("asks what to do when the same file is uploaded again (FR-12)", async ({ page }) => {
  await addResume(page, "resume-frontend.pdf", "Frontend");
  const dialog = page.getByRole("dialog", { name: "This file is already uploaded" });

  // Replace text: still one resume, same label.
  await uploadInput(page).setInputFiles(fixture("resume-frontend.pdf"));
  await pendingCard(page, "resume-frontend.pdf").getByLabel("Label").fill("Frontend copy");
  await pendingCard(page, "resume-frontend.pdf")
    .getByRole("button", { name: "Save resume" })
    .click();
  await dialog.getByRole("button", { name: "Replace text" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pendingCard(page, "resume-frontend.pdf")).toHaveCount(0);
  await expect(savedList(page).getByRole("article")).toHaveCount(1);
  await expect(savedCard(page, "Frontend")).toBeVisible();

  // Keep both: a second resume with the same file name.
  await uploadInput(page).setInputFiles(fixture("resume-frontend.pdf"));
  await pendingCard(page, "resume-frontend.pdf").getByLabel("Label").fill("Frontend copy");
  await pendingCard(page, "resume-frontend.pdf")
    .getByRole("button", { name: "Save resume" })
    .click();
  await dialog.getByRole("button", { name: "Keep both" }).click();
  await expect(savedList(page).getByRole("article")).toHaveCount(2);
  await expect(savedCard(page, "Frontend copy")).toBeVisible();
});

test("rejects invalid data at the API (FR-8)", async ({ page }) => {
  const response = await page.request.post("/api/resumes", {
    data: {
      label: "Bad",
      fileName: "bad.pdf",
      extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
      applicantName: "Alex Example",
      portfolioUrl: "not a url",
    },
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).fieldErrors).toHaveProperty("portfolioUrl");
});
