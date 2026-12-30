import { expect, test, type Page } from "@playwright/test";
import { addResume, JOB, loginFromScratch, resetTestData, useUniqueIp } from "./helpers";

/** Phone and desktop widths from plan.md Phase 8: one column below 768 px, two above. */
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 800 };

const letter = (page: Page) => page.getByLabel("Letter", { exact: true });

/** Nothing on the page is wider than the window, so there is no sideways scrolling. */
async function expectNoSidewaysScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 1)
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join(".")}`);
    return { scroll: document.documentElement.scrollWidth - width, wide: wide.slice(0, 5) };
  });
  expect(overflow, label).toEqual({ scroll: 0, wide: [] });
}

/** Where a card heading sits once the cards have finished their entrance animation. */
async function box(page: Page, name: string) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  return (await page.getByRole("heading", { level: 2, name, exact: true }).boundingBox())!;
}

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await loginFromScratch(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
  await addResume(page);
});

test("at 375 px every page fits the screen and the Generator is one column", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await page.getByLabel("Job description").fill(JOB);
  await page.getByRole("radio", { name: "Email" }).click();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(letter(page)).toHaveValue(/https:\/\/alex\.example\.com/);
  await expectNoSidewaysScroll(page, "generator with a draft");

  // The result sits below the form, not beside it.
  const form = await box(page, "Inputs");
  const result = await box(page, "Result");
  expect(result.y).toBeGreaterThan(form.y);
  expect(Math.abs(result.x - form.x)).toBeLessThan(2);

  for (const path of ["/resumes", "/history", "/settings"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page, path);
  }
});

test("at 1280 px the Generator shows the form and the result side by side", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await expect(page.getByLabel("Job description")).toBeVisible();
  const form = await box(page, "Inputs");
  const result = await box(page, "Result");
  expect(result.x).toBeGreaterThan(form.x + 300);
  expect(Math.abs(result.y - form.y)).toBeLessThan(2);
  await expectNoSidewaysScroll(page, "generator");
});
