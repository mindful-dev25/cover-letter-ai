/** Runs once when a server instance starts: refuse unsafe settings, warn when nobody can log in. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertSafeRuntimeConfig, isAuthEnabled } = await import("@/lib/config");
    assertSafeRuntimeConfig();
    if (!isAuthEnabled()) {
      console.warn(
        "APP_PASSWORD is not set: nobody can log in, so everyone uses the app as a guest with " +
          "the daily limit (DAILY_DRAFT_LIMIT). Set APP_PASSWORD to get unlimited use yourself.",
      );
    }
  }
}
