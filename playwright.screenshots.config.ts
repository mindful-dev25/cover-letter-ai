import { defineConfig, devices } from "@playwright/test";
import {
  MOCK_PORT,
  MOCK_URL,
  TEST_ANTHROPIC_KEY,
  TEST_PASSWORD,
  TEST_UNDETECTABLE_KEY,
} from "./tests/e2e/testEnv";

// Takes the README screenshots (docs/screenshots/). Run: npm run docs:screenshots
// Like the end-to-end tests, it uses the fake Claude and Undetectable AI APIs, so no credits are
// spent, and keeps data in memory. Don't run it at the same time as `npm run test:e2e`: they
// share ports and the build folder.
const PORT = 3100;

export default defineConfig({
  testDir: "./scripts/screenshots",
  testMatch: /\.shots\.ts$/,
  workers: 1,
  reporter: "list",
  timeout: 180_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 860 },
    deviceScaleFactor: 1,
    colorScheme: "light",
  },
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
      env: {
        ALLOW_TEST_SETTINGS: "1",
        STORAGE_DRIVER: "memory",
        DAILY_DRAFT_LIMIT: "6",
        SESSION_SECRET: "",
        CLAUDE_API_BASE_URL: MOCK_URL,
        ANTHROPIC_API_KEY: TEST_ANTHROPIC_KEY,
        UNDETECTABLE_BASE_URL: MOCK_URL,
        UNDETECTABLE_API_KEY: TEST_UNDETECTABLE_KEY,
        NEXT_DIST_DIR: ".next-e2e",
        APP_PASSWORD: TEST_PASSWORD,
      },
    },
  ],
});
