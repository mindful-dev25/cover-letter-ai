import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  addResume,
  JOB,
  loginFromScratch,
  resetTestData,
  startAsGuest,
  useUniqueIp,
} from "./helpers";

// Logging in is optional. The owner (with the password) has no limit; each guest browser has
// its own separate resumes and drafts, and a daily limit on new drafts and revisions.

async function newVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  // eslint-disable-next-line react-hooks/rules-of-hooks -- a Playwright helper, not a React hook
  await useUniqueIp(context);
  return context.newPage();
}

const resumeLabels = async (page: Page) =>
  ((await (await page.request.get("/api/resumes")).json()).resumes as Array<{ label: string }>).map(
    (r) => r.label,
  );

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await startAsGuest(page);
  await resetTestData(page);
});

test("each guest and the owner have separate resumes and drafts", async ({ page, browser }) => {
  await addResume(page, "Guest one");
  const draftId = (
    await (
      await page.request.post("/api/generate", {
        data: {
          resumeId: (await (await page.request.get("/api/resumes")).json()).resumes[0].id,
          jobDescription: JOB,
          outputType: "email",
          model: "claude-haiku-5-5",
          humanize: {
            enabled: false,
            readability: "University",
            strength: "Balanced",
            model: "v11",
          },
        },
      })
    ).json()
  ).draft.id as string;

  const other = await newVisitor(browser);
  await startAsGuest(other);
  await addResume(other, "Guest two");
  expect(await resumeLabels(other)).toEqual(["Guest two"]);
  expect((await other.request.get(`/api/drafts/${draftId}`)).status()).toBe(404);

  const owner = await newVisitor(browser);
  await loginFromScratch(owner);
  await addResume(owner, "Owner");
  expect(await resumeLabels(owner)).toEqual(["Owner"]);
  expect((await owner.request.get(`/api/drafts/${draftId}`)).status()).toBe(404);
  await owner.goto("/history");
  await expect(owner.getByText("No drafts yet")).toBeVisible();

  // The first guest still sees only their own.
  expect(await resumeLabels(page)).toEqual(["Guest one"]);
  await page.goto("/history");
  await expect(page.getByRole("listitem")).toHaveCount(1);

  await other.context().close();
  await owner.context().close();
});

test("logging in gives unlimited drafts; logging out returns to the guest space", async ({
  page,
}) => {
  await addResume(page, "Guest resume");
  await page.goto("/");
  await expect(page.getByTestId("limit-badge")).toHaveText("3 of 3 drafts left today");

  await page.getByRole("link", { name: "Log in" }).click();
  await loginFromScratch(page);
  await expect(page.getByTestId("limit-badge")).toHaveText("Unlimited drafts");
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
  expect(await resumeLabels(page)).not.toContain("Guest resume");

  // The owner can keep generating past the guest limit.
  const resumeId = await addResume(page, "Owner resume");
  for (let i = 0; i < 4; i++) {
    const response = await page.request.post("/api/generate", {
      data: {
        resumeId,
        jobDescription: JOB,
        outputType: "email",
        model: "claude-haiku-5-5",
        humanize: { enabled: false, readability: "University", strength: "Balanced", model: "v11" },
      },
    });
    expect(response.status()).toBe(201);
  }

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await expect(page.getByTestId("limit-badge")).toHaveText("3 of 3 drafts left today");
  expect(await resumeLabels(page)).toEqual(["Guest resume"]);
});

test("a stale guest cookie from an older version still loads the Generator", async ({
  page,
  context,
}) => {
  await context.clearCookies();
  // The signed format an earlier version used: no longer a valid guest id.
  await context.addCookies([
    { name: "cla_guest", value: "eyJhbGciOiJIUzI1NiJ9.eyJnaWQiOiJ4In0.sig", url: page.url() },
  ]);
  await page.goto("/");
  await expect(page.getByText("No resumes yet.")).toBeVisible();
  await expect(page.getByTestId("limit-badge")).toHaveText("3 of 3 drafts left today");
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  const cookie = (await context.cookies()).find((c) => c.name === "cla_guest");
  expect(cookie?.value).toMatch(/^[0-9a-f-]{36}$/);
});

test("only the owner can see and use Fable, also in the same browser (FR-13)", async ({ page }) => {
  const model = page.getByLabel("Claude model");
  const options = model.getByRole("option");
  await page.goto("/");
  await expect(options).toHaveText(["Sonnet 9", "Opus 5.6", "Haiku 5.5"]);

  await loginFromScratch(page);
  await page.goto("/");
  await model.selectOption({ label: "Fable 5.2" });
  await page.reload();
  await expect(model).toHaveValue("claude-fable-5-2");

  // The browser still remembers Fable after logging out; it doesn't show, not even while the
  // list loads or when it can't be loaded.
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await page.route("**/api/models", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByTestId("limit-badge")).toContainText("drafts left today");
  await expect(options).toHaveText(["Opus 5.6", "Sonnet 5.6", "Haiku 5.5"]);
  await expect(model).toHaveValue("claude-opus-5-6");
  await page.unroute("**/api/models");
  await page.goto("/settings");
  await expect(options).toHaveText(["Sonnet 9", "Opus 5.6", "Haiku 5.5"]);
  await expect(model).toHaveValue("claude-opus-5-6");

  await addResume(page, "Guest");
  const { resumes } = await (await page.request.get("/api/resumes")).json();
  const response = await page.request.post("/api/generate", {
    data: {
      resumeId: resumes[0].id,
      jobDescription: JOB,
      outputType: "email",
      model: "claude-fable-5-2",
      humanize: { enabled: false, readability: "University", strength: "Balanced", model: "v11" },
    },
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toBe("model_not_offered");
});
