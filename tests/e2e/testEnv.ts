/** Test-only password used by the Playwright web server and the specs. Never a real secret. */
export const TEST_PASSWORD = "e2e-test-password";

/** Port of the fake Claude API (tests/e2e/mock-server.ts). */
export const MOCK_PORT = 3199;
export const MOCK_URL = `http://localhost:${MOCK_PORT}`;

/** Fake key the app sends to the mock server. Never a real key. */
export const TEST_ANTHROPIC_KEY = "test-anthropic-key";
