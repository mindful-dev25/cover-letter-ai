import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { JOB, loginFromScratch, resetTestData, useUniqueIp } from "./helpers";
import { TEST_ANTHROPIC_KEY, TEST_PASSWORD, TEST_UNDETECTABLE_KEY } from "./testEnv";

const fixture = (name: string) => path.join(__dirname, "..", "fixtures", name);
const letter = (page: Page) => page.getByLabel("Letter", { exact: true });

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await loginFromScratch(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
});

test("pages and API answers carry the security headers", async ({ page, context }) => {
  for (const url of ["/", "/history", "/api/drafts", "/pdf.worker.min.mjs"]) {
    const response = await page.request.get(url);
    const headers = response.headers();
    expect(headers["content-security-policy"], url).toContain("default-src 'self'");
    expect(headers["content-security-policy"], url).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], url).not.toContain("unsafe-eval");
    expect(headers["x-frame-options"], url).toBe("DENY");
    expect(headers["x-content-type-options"], url).toBe("nosniff");
    expect(headers["referrer-policy"], url).toBe("strict-origin-when-cross-origin");
  }
  // The login page too, before logging in.
  await context.clearCookies();
  const login = await page.request.get("/login");
  expect(login.headers()["x-frame-options"]).toBe("DENY");
});

test("upload, generate, download and copy all work under the policy", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(
        `Content Security Policy violation: ${event.violatedDirective} ${event.blockedURI} at ${event.sourceFile}:${event.lineNumber}`,
      );
    });
  });

  // pdf.js reads the resume in the browser with its worker (FR-6).
  await page.goto("/resumes");
  await page.getByLabel("Upload resume PDFs").setInputFiles(fixture("resume-frontend.pdf"));
  const card = page.getByRole("region", { name: "New resume resume-frontend.pdf" });
  await card.getByLabel("Applicant name").fill("Alex Example");
  await card.getByLabel("Portfolio URL").fill("https://alex.example.com");
  await card.getByRole("button", { name: "Save resume" }).click();
  await expect(card).toHaveCount(0);

  await page.getByRole("link", { name: "Generator" }).click();
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(letter(page)).toHaveValue(/https:\/\/alex\.example\.com/);

  // pdf-lib builds the PDF in the browser and downloads it from a blob: URL (FR-35).
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await page.getByRole("button", { name: "Copy all" }).click();
  await expect(page.getByText("Copied", { exact: false }).first()).toBeVisible();

  expect(violations).toEqual([]);
});

test("secrets never reach the browser (NFR-1)", async ({ page }) => {
  const settings = await (await page.request.get("/api/settings")).text();
  await page.goto("/settings");
  await expect(page.getByTestId("credits")).toContainText("credits left");
  const html = await page.content();
  for (const secret of [TEST_ANTHROPIC_KEY, TEST_UNDETECTABLE_KEY, TEST_PASSWORD]) {
    expect(settings).not.toContain(secret);
    expect(html).not.toContain(secret);
  }
});

test("the site can't be framed by another page", async ({ page }) => {
  await page.setContent(`<iframe src="${new URL("/login", page.url()).href}"></iframe>`);
  const frame = page.frames()[1];
  // The browser refuses to show it, so the frame never gets the login form.
  await expect
    .poll(async () =>
      frame
        ?.locator("input")
        .count()
        .catch(() => 0),
    )
    .toBe(0);
});
