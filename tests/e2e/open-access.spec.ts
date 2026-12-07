import { expect, test } from "@playwright/test";

// Runs against the server started without APP_PASSWORD (see playwright.config.ts).

test("with no APP_PASSWORD, everyone is a guest with the daily limit", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
  await page.getByRole("link", { name: "Resumes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumes" })).toBeVisible();
  // Nobody can log in, so there's no Log in or Log out.
  await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Log in" })).toHaveCount(0);
  expect(await (await page.request.get("/api/usage")).json()).toMatchObject({
    unlimited: false,
    limit: 3,
  });
});

test("with no APP_PASSWORD, /login goes to the app and Settings shows the keys", async ({
  page,
}) => {
  await page.goto("/login");
  await expect(page).toHaveURL("/");
  const session = await page.request.get("/api/auth/session");
  expect(session.status()).toBe(200);
  expect(await session.json()).toEqual({ role: "guest", authEnabled: false });

  await page.goto("/settings");
  await expect(page.getByText("ANTHROPIC_API_KEY")).toBeVisible();
  await expect(
    page.getByText("Not set: everyone uses the app as a guest, with 3 drafts a day."),
  ).toBeVisible();
});
