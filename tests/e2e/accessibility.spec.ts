import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addResume, JOB, loginFromScratch, resetTestData, useUniqueIp } from "./helpers";

/**
 * Automated accessibility checks on every page and dialog (NFR-7): WCAG 2.1 A and AA plus
 * axe's best practices. Axe can't judge everything, so keyboard use and focus are tested
 * separately below.
 */
async function expectNoViolations(page: Page, label: string) {
  // Dialogs fade in; colours measured mid-animation would be wrong.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  const summary = results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.slice(0, 5).map((n) => `${n.target.join(" ")}: ${n.failureSummary}`),
  }));
  expect(summary, `${label}: ${JSON.stringify(summary, null, 2)}`).toEqual([]);
}

const letter = (page: Page) => page.getByLabel("Letter", { exact: true });

async function generate(page: Page) {
  await page.goto("/");
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(letter(page)).toHaveValue(/https:\/\/alex\.example\.com/);
}

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await loginFromScratch(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
});

test("the login page", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/login");
  await expect(page.getByLabel("Password")).toBeVisible();
  await expectNoViolations(page, "login");
  await page.getByLabel("Password").fill("wrong password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.locator("#login-error")).toBeVisible();
  await expectNoViolations(page, "login with an error");
});

test("guest pages: the header's Log in, the limit and Settings", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await expect(page.getByTestId("limit-badge")).toBeVisible();
  await expectNoViolations(page, "generator as a guest");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Defaults" })).toBeVisible();
  await expectNoViolations(page, "settings as a guest");
});

test("the Generator, empty and with a draft", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Job description")).toBeVisible();
  await expectNoViolations(page, "generator without resumes");
  const humanize = page.getByRole("switch", { name: "Humanize with Undetectable AI" });
  await humanize.click();
  await expect(page.getByRole("radio", { name: /^Basic/ })).toBeChecked();
  await expectNoViolations(page, "humanizer modes");
  await humanize.click();

  await addResume(page);
  await generate(page);
  await expectNoViolations(page, "generator with a draft");

  await page.getByRole("button", { name: "View version 1" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoViolations(page, "version dialog");
});

test("Resumes, History and Settings", async ({ page }) => {
  await addResume(page);
  await page.goto("/resumes");
  await expect(page.getByRole("heading", { level: 1, name: "Resumes" })).toBeVisible();
  await expectNoViolations(page, "resumes");

  await generate(page);
  await page.goto("/history");
  await expect(page.getByRole("list", { name: "Drafts" })).toBeVisible();
  await expectNoViolations(page, "history");
  await page.getByRole("button", { name: /^Delete / }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoViolations(page, "delete dialog");
  await page.keyboard.press("Escape");

  await page.goto("/settings");
  await expect(page.getByTestId("credits")).toContainText("credits left");
  await expectNoViolations(page, "settings");
});

test("the not-found page", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expectNoViolations(page, "not found");
});

/** True when the focused element shows an outline or a focus ring. */
const focusIsVisible = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { ok: false, what: "nothing focused" };
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
    const ring = style.boxShadow !== "none";
    const name =
      el.getAttribute("aria-label") ||
      (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) ||
      el.textContent?.trim().slice(0, 40) ||
      el.tagName;
    return { ok: outline || ring, what: `${el.tagName.toLowerCase()} "${name}"` };
  });

test("the Generator works from the keyboard, with visible focus on every stop (NFR-7)", async ({
  page,
}) => {
  await addResume(page);
  await page.goto("/");
  await expect(page.getByLabel("Job description")).toBeVisible();

  // The first Tab stop skips the menu.
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();

  // Tab through the form to Generate, checking every stop shows where focus is.
  const generateButton = page.getByRole("button", { name: "Generate", exact: true });
  const noFocusRing: string[] = [];
  for (
    let i = 0;
    i < 30 && !(await generateButton.evaluate((b) => b === document.activeElement));
    i++
  ) {
    await page.keyboard.press("Tab");
    const focus = await focusIsVisible(page);
    if (!focus.ok) noFocusRing.push(focus.what);
    if (await page.getByLabel("Job description").evaluate((t) => t === document.activeElement)) {
      await page.keyboard.insertText(JOB);
    }
  }
  expect(noFocusRing).toEqual([]);
  await expect(generateButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(letter(page)).toHaveValue(/https:\/\/alex\.example\.com/);

  // The draft's controls (export, feedback, versions) show focus too, to the end of the page.
  await letter(page).focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const focus = await focusIsVisible(page);
    if (!focus.ok && focus.what !== "nothing focused") noFocusRing.push(focus.what);
  }
  expect(noFocusRing).toEqual([]);
});

test("History and Settings show focus on every stop (NFR-7)", async ({ page }) => {
  await addResume(page);
  await generate(page);
  for (const path of ["/history", "/settings", "/resumes"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const noFocusRing: string[] = [];
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press("Tab");
      const focus = await focusIsVisible(page);
      if (!focus.ok && focus.what !== "nothing focused") noFocusRing.push(focus.what);
    }
    expect(noFocusRing, path).toEqual([]);
  }
});
