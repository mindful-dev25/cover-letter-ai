import { expect, type BrowserContext, type Page } from "@playwright/test";
import { TEST_PASSWORD } from "./testEnv";

/**
 * Gives each test its own client IP (the app reads Netlify's x-nf-client-connection-ip
 * header), so per-IP limits in one test never affect another.
 */
export async function useUniqueIp(context: BrowserContext): Promise<string> {
  const octet = () => Math.floor(Math.random() * 254) + 1;
  const ip = `10.${octet()}.${octet()}.${octet()}`;
  await context.setExtraHTTPHeaders({ "x-nf-client-connection-ip": ip });
  return ip;
}

export async function login(page: Page, password = TEST_PASSWORD) {
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

export async function loginFromScratch(page: Page) {
  await page.goto("/login");
  await login(page);
  await expect(page.getByRole("heading", { level: 1, name: "Generator" })).toBeVisible();
}

/** The login form's error message (Next.js also renders an empty role="alert" route announcer). */
export const loginError = (page: Page) => page.locator("#login-error");
