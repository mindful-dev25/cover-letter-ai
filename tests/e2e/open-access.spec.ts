import { expect, test } from "@playwright/test";

// Runs against the server started without APP_PASSWORD (see playwright.config.ts).

test("with no APP_PASSWORD, the app opens without a login", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
  await page.getByRole("link", { name: "Resumes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumes" })).toBeVisible();
  // Nothing to log out of.
  await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(0);
});

test("with no APP_PASSWORD, /login goes to the app and the API is open", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveURL("/");
  const session = await page.request.get("/api/auth/session");
  expect(session.status()).toBe(200);
  expect(await session.json()).toEqual({ authenticated: true, authEnabled: false });
});
