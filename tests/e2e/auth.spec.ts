import { expect, test } from "@playwright/test";
import { login, loginError, loginFromScratch, useUniqueIp } from "./helpers";

test.beforeEach(async ({ context }) => {
  await useUniqueIp(context);
});

test("logging in is optional: visitors use the app as guests (FR-1)", async ({ page }) => {
  await page.goto("/history");
  await expect(page).toHaveURL("/history");
  await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
  await expect(page.getByText("Guest", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL("/login?next=%2Fhistory");
  await expect(page.getByLabel("Password")).toBeVisible();
  await page.getByRole("link", { name: "Continue as a guest" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
});

test("the session API says guest or owner; owner-only APIs refuse guests", async ({ page }) => {
  const guest = await page.request.get("/api/auth/session");
  expect(guest.status()).toBe(200);
  expect(await guest.json()).toEqual({ role: "guest", authEnabled: true });
  expect((await page.request.get("/api/settings")).status()).toBe(403);

  await loginFromScratch(page);
  expect(await (await page.request.get("/api/auth/session")).json()).toEqual({
    role: "owner",
    authEnabled: true,
  });
  expect((await page.request.get("/api/settings")).status()).toBe(200);
  expect(await (await page.request.get("/api/usage")).json()).toMatchObject({ unlimited: true });
});

test("a wrong password shows an error", async ({ page }) => {
  await page.goto("/login");
  await login(page, "wrong-password");
  await expect(loginError(page)).toHaveText(/Wrong password/);
  await expect(page).toHaveURL("/login");
});

test("the 6th attempt after 5 failures is blocked, even with the right password", async ({
  page,
}) => {
  await page.goto("/login");
  for (let i = 0; i < 5; i++) {
    await login(page, `wrong-${i}`);
    await expect(loginError(page)).toHaveText(/Wrong password/);
  }
  await login(page);
  await expect(loginError(page)).toHaveText(/Too many failed attempts/);
  await expect(page).toHaveURL("/login");
});

test("log in, navigate, log out", async ({ page }) => {
  await loginFromScratch(page);
  await expect(page).toHaveURL("/");

  await page.getByRole("link", { name: "Resumes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumes" })).toBeVisible();

  // Logged-in users skip the login page.
  await page.goto("/login");
  await expect(page).toHaveURL("/");

  await page.getByRole("button", { name: "Log out" }).click();
  // Back to this browser's guest space.
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await page.goto("/settings");
  await expect(page).toHaveURL("/settings");
  await expect(page.getByTestId("limit-badge")).toContainText("drafts left today");
});

test("after logging in, the user lands on the page they asked for", async ({ page }) => {
  await page.goto("/login?next=%2Fhistory");
  await login(page);
  await expect(page).toHaveURL("/history");
  await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
});

test("a crafted next parameter can't redirect to another site", async ({ page }) => {
  await page.goto("/login?next=https://evil.example");
  await login(page);
  await expect(page).toHaveURL("/");
});
