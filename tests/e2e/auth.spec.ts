import { expect, test } from "@playwright/test";
import { login, loginError, loginFromScratch, useUniqueIp } from "./helpers";

test.beforeEach(async ({ context }) => {
  await useUniqueIp(context);
});

test("logged-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/login");
  await expect(page.getByLabel("Password")).toBeVisible();

  await page.goto("/history");
  await expect(page).toHaveURL("/login?next=%2Fhistory");
});

test("API routes return 401 without a session and 200 with one", async ({ page }) => {
  const anonymous = await page.request.get("/api/auth/session");
  expect(anonymous.status()).toBe(401);
  expect(await anonymous.json()).toMatchObject({ error: "unauthorized" });

  await loginFromScratch(page);
  const authed = await page.request.get("/api/auth/session");
  expect(authed.status()).toBe(200);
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
  await expect(page).toHaveURL("/login");
  await page.goto("/settings");
  await expect(page).toHaveURL("/login?next=%2Fsettings");
});

test("after logging in, the user lands on the page they asked for", async ({ page }) => {
  await page.goto("/history");
  await login(page);
  await expect(page).toHaveURL("/history");
  await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
});

test("a crafted next parameter can't redirect to another site", async ({ page }) => {
  await page.goto("/login?next=https://evil.example");
  await login(page);
  await expect(page).toHaveURL("/");
});
