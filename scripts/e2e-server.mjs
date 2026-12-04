// Builds the app into NEXT_DIST_DIR and starts it, for Playwright's webServer.
// Each build starts from an empty folder. On Windows, files that were just written are
// sometimes locked by another process ("os error 32"), so a failed build is retried.
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

const distDir = process.env.NEXT_DIST_DIR;
const port = process.argv[2] ?? "3100";
if (!distDir) throw new Error("NEXT_DIST_DIR must be set.");

const MAX_ATTEMPTS = 3;
let built = false;
for (let attempt = 1; attempt <= MAX_ATTEMPTS && !built; attempt++) {
  rmSync(distDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const result = spawnSync("npx", ["next", "build"], { stdio: "inherit", shell: true });
  built = result.status === 0;
  if (!built && attempt < MAX_ATTEMPTS) console.warn(`Build failed, retrying (${attempt}).`);
}
if (!built) process.exit(1);

const server = spawn("npx", ["next", "start", "--port", port], { stdio: "inherit", shell: true });
const stop = () => server.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => process.exit(code ?? 0));
