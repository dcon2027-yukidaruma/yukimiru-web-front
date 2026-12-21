import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores([
    "out/**",
    ".next/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "rust/roof-snow/target/**",
    "lib/generated/**",
    "next-env.d.ts",
  ]),
]);
