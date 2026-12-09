/**
 * Walks through the app and saves the screenshots used in README.md to docs/screenshots/.
 * Run with `npm run docs:screenshots` (see playwright.screenshots.config.ts). The people,
 * companies and letters are made up; Claude and Undetectable AI are the fake test APIs.
 */
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  login,
  queueClaude,
  queueUndetectable,
  resetTestData,
  useUniqueIp,
} from "../../tests/e2e/helpers";

const OUT = path.join(__dirname, "..", "..", "docs", "screenshots");
const fixture = (name: string) => path.join(__dirname, "..", "..", "tests", "fixtures", name);

const JOB = `Acme is hiring a Senior Frontend Engineer to lead work on our customer dashboard.
You will build fast, accessible interfaces in React and TypeScript and mentor other engineers.
Hiring manager: Jane Doe

Application questions:
- Why do you want to work at Acme? (max 100 words)
- What is your notice period?`;

const shot = (target: Page | Locator, name: string, fullPage = false) =>
  "goto" in target
    ? target.screenshot({ path: path.join(OUT, name), fullPage, animations: "disabled" })
    : // Hide the sticky site header, which would otherwise cover the top of the element.
      target.screenshot({
        path: path.join(OUT, name),
        animations: "disabled",
        style: "header.sticky { visibility: hidden !important; }",
      });

/**
 * Gets the page ready for a clean shot: no focus ring, no toasts, entrance animations done.
 * With `top`, it also scrolls to the top, so full-page shots don't draw the sticky header midway.
 */
const settle = async (page: Page, top = false) => {
  await page.evaluate((toTop) => {
    (document.activeElement as HTMLElement | null)?.blur();
    if (toTop) window.scrollTo(0, 0);
  }, top);
  await page.mouse.move(0, 0);
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(700);
};

/** Scrolls so an element sits just under the sticky header. */
const scrollUnderHeader = (target: Locator) =>
  target.evaluate((el) => {
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - header - 16);
  });

test("README screenshots", async ({ page, context, browser }) => {
  await useUniqueIp(context);

  // --- Login page ---
  await page.goto("/login");
  await resetTestData(page);
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await settle(page);
  await shot(page, "login.png");

  // --- Guest view: the badge and the daily limit ---
  const guestContext = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    extraHTTPHeaders: { "x-nf-client-connection-ip": "10.9.9.9" },
  });
  const guest = await guestContext.newPage();
  await guest.goto("/");
  await expect(guest.getByText("6 of 6 drafts left today")).toBeVisible();
  await settle(guest);
  await shot(guest, "guest-generator.png");
  await guestContext.close();

  // --- Log in as the owner ---
  await login(page);
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();

  // --- Resumes: upload, check the prefilled details, save ---
  await page.getByRole("link", { name: "Resumes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumes" })).toBeVisible();
  await page
    .getByLabel("Upload resume PDFs")
    .setInputFiles([fixture("resume-frontend.pdf"), fixture("resume-design.pdf")]);
  const frontend = page.getByRole("region", { name: "New resume resume-frontend.pdf" });
  const design = page.getByRole("region", { name: "New resume resume-design.pdf" });
  await expect(frontend.getByLabel("Applicant name")).toHaveValue("Alex Example");
  await expect(design.getByLabel("Portfolio URL")).not.toHaveValue("");
  await frontend.getByLabel("Label").fill("Frontend");
  await design.getByLabel("Label").fill("Product design");
  await settle(page, true);
  await shot(page, "resumes-upload.png", true);
  await frontend.getByRole("button", { name: "Save resume" }).click();
  await design.getByRole("button", { name: "Save resume" }).click();
  const saved = page.getByRole("list", { name: "Saved resumes" });
  await expect(saved.getByRole("article")).toHaveCount(2);
  await settle(page, true);
  await shot(page, "resumes-saved.png", true);

  // --- Generator: inputs ---
  await page.getByRole("link", { name: "Generator" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
  const resume = page.getByRole("combobox", { name: "Resume", exact: true });
  await expect(resume).toBeEnabled();
  await resume.selectOption({ label: "Frontend" });
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  await expect(page.getByRole("radio", { name: /^Stealth/ })).toBeChecked();
  await settle(page, true);
  await shot(page, "generator-inputs.png", true);

  // --- Result: generated, then humanized ---
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const result = page.getByRole("region", { name: "Result" });
  const shown = result.getByRole("group", { name: "Version shown" });
  await expect(shown.getByRole("button", { name: "Humanized" })).toBeVisible({ timeout: 60_000 });
  await settle(page);
  await scrollUnderHeader(result);
  await page.waitForTimeout(300);
  await shot(page, "generator-result.png");

  // --- Feedback revision and version history ---
  await page.getByLabel("Feedback").fill("Make it a little less formal.");
  await page.getByRole("button", { name: "Revise" }).click();
  await expect(result.getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(
    4,
    { timeout: 60_000 },
  );
  await expect(shown.getByRole("button", { name: "Humanized" })).toBeEnabled({ timeout: 60_000 });
  await settle(page);
  await page.getByLabel("Feedback").fill("Mention my accessibility work.");
  await shot(page.locator("form", { has: page.locator("#feedback") }), "feedback.png");
  await page.getByLabel("Feedback").fill("");
  await shot(result.locator("section[aria-labelledby=history-heading]"), "versions.png");

  // --- Application questions ---
  const questions = result.locator("section[aria-labelledby=questions-heading]");
  await questions.scrollIntoViewIfNeeded();
  await settle(page);
  await shot(questions, "questions-found.png");
  // Answers that read like real ones (the fake API's default text is made for tests).
  await queueClaude(page, [
    {
      type: "ok",
      output: {
        answers: [
          "Acme's focus on fast, accessible dashboards matches the work I enjoy most, like rebuilding Brightpath Labs' customer dashboard so pages load 40% faster. I'd love to bring that care to your customers.",
          "My notice period is [your notice period].",
        ],
      },
    },
  ]);
  // The humanizer is on, so the first answer is humanized too; the second is too short to send.
  await queueUndetectable(page, [
    {
      type: "ok",
      output:
        "Acme's focus on fast, accessible dashboards is the kind of work I enjoy most. At Brightpath Labs I rebuilt the customer dashboard so pages load 40% faster, and I'd love to bring that care to your customers.",
    },
  ]);
  await questions.getByRole("button", { name: "Answer 2 questions" }).click();
  await expect(questions.getByText("Humanized by Undetectable AI.")).toBeVisible({
    timeout: 30_000,
  });
  await settle(page);
  await shot(questions, "questions-answered.png");

  // --- Feedback on one answer ---
  await questions.getByRole("button", { name: "Give feedback on answer 1" }).click();
  await questions
    .getByLabel("Feedback on answer 1", { exact: true })
    .fill("Mention that I mentor other engineers.");
  await settle(page);
  await page.getByLabel("Feedback on answer 1", { exact: true }).focus();
  await shot(questions.getByRole("listitem").first(), "answer-feedback.png");
  await questions.getByRole("button", { name: "Cancel" }).click();

  // --- Export buttons ---
  await shot(result.getByRole("group", { name: "Export" }), "export.png");

  // --- History ---
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("list", { name: "Drafts" }).getByRole("listitem")).toHaveCount(1);
  await settle(page);
  await shot(page, "history.png");

  // --- Settings ---
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("ANTHROPIC_API_KEY")).toBeVisible();
  await settle(page, true);
  await shot(page, "settings.png", true);

  // --- Phone layout ---
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Generator" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
  await settle(page);
  await shot(page, "mobile.png");
});
