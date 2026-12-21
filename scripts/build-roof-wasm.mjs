import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const crate = fileURLToPath(new URL("../rust/roof-snow/", import.meta.url));
const output = fileURLToPath(new URL("../public/wasm/", import.meta.url));
const result = spawnSync(
  "cargo",
  [
    "build",
    "--locked",
    "--release",
    "--target",
    "wasm32-unknown-unknown",
    "--target-dir",
    `${crate}/target`,
  ],
  { cwd: crate, stdio: "inherit" },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

mkdirSync(output, { recursive: true });
copyFileSync(
  `${crate}/target/wasm32-unknown-unknown/release/roof_snow.wasm`,
  `${output}/roof_snow.wasm`,
);
