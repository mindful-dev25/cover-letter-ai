/** Runs once when a server instance starts: refuse unsafe settings, warn about open access. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertSafeRuntimeConfig, isAuthEnabled } = await import("@/lib/config");
    assertSafeRuntimeConfig();
    if (!isAuthEnabled()) {
      console.warn(
        "APP_PASSWORD is not set: login is turned off and anyone who can open this app can use " +
          "it and spend your API credits. Set APP_PASSWORD to require a password.",
      );
    }
  }
}
