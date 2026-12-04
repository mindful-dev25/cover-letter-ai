// Copies pdf.js's worker into public/ so the browser can load it from /pdf.worker.min.mjs.
// Runs on `npm install` (postinstall), locally and on Netlify. The copy is git-ignored.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const source = path.join(
  path.dirname(require.resolve("pdfjs-dist/package.json")),
  "build",
  "pdf.worker.min.mjs",
);
mkdirSync("public", { recursive: true });
copyFileSync(source, path.join("public", "pdf.worker.min.mjs"));
console.log("Copied pdf.js worker to public/pdf.worker.min.mjs");
