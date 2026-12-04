import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-e2e/**",
    ".next-e2e-open/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Test output
    "playwright-report/**",
    "test-results/**",
    "coverage/**",
    "public/pdf.worker.min.mjs",
  ]),
]);

export default eslintConfig;
