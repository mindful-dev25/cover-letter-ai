/**
 * Starts the quality test (scripts/quality/main.ts) with the app's own TypeScript modules.
 * Uses the real Claude and Undetectable AI APIs, so every run costs a little credit.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
for (const file of [".env.local", ".env"]) {
  if (existsSync(`${root}/${file}`)) process.loadEnvFile(`${root}/${file}`);
}
const { module } = await runnerImport(`${root}/scripts/quality/main.ts`, {
  root,
  configFile: false,
  logLevel: "error",
  resolve: { tsconfigPaths: true },
});
await module.main(process.argv.slice(2));
