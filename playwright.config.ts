import { defineConfig, devices } from "@playwright/test";
import {
  MOCK_PORT,
  MOCK_URL,
  TEST_ANTHROPIC_KEY,
  TEST_PASSWORD,
  TEST_UNDETECTABLE_KEY,
} from "./tests/e2e/testEnv";

// Two servers: one with a password (most tests) and one without (login turned off).
const PORT = 3100;
const OPEN_PORT = 3101;

const sharedEnv = {
  ALLOW_TEST_SETTINGS: "1",
  STORAGE_DRIVER: "memory",
  DAILY_DRAFT_LIMIT: "3",
  // SESSION_SECRET is left unset on purpose: the app generates and stores one.
  SESSION_SECRET: "",
  // Claude and Undetectable calls go to the local mock server, never the real APIs.
  CLAUDE_API_BASE_URL: MOCK_URL,
  ANTHROPIC_API_KEY: TEST_ANTHROPIC_KEY,
  UNDETECTABLE_BASE_URL: MOCK_URL,
  UNDETECTABLE_API_KEY: TEST_UNDETECTABLE_KEY,
};

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      testIgnore: /open-access\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${PORT}` },
    },
    {
      name: "open-access",
      testMatch: /open-access\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${OPEN_PORT}` },
    },
  ],
  webServer: [
    {
      command: `node tests/e2e/mock-server.ts ${MOCK_PORT}`,
      url: `${MOCK_URL}/__mock/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `node scripts/e2e-server.mjs ${PORT}`,
      url: `http://localhost:${PORT}/login`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: { ...sharedEnv, NEXT_DIST_DIR: ".next-e2e", APP_PASSWORD: TEST_PASSWORD },
    },
    {
      command: `node scripts/e2e-server.mjs ${OPEN_PORT}`,
      url: `http://localhost:${OPEN_PORT}/`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: { ...sharedEnv, NEXT_DIST_DIR: ".next-e2e-open", APP_PASSWORD: "" },
    },
  ],
});
