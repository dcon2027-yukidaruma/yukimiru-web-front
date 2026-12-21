import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const crate = fileURLToPath(new URL("../rust/roof-snow/", import.meta.url));
const bindings = fileURLToPath(new URL("../lib/generated/", import.meta.url));
const output = fileURLToPath(new URL("../public/wasm/", import.meta.url));

function run(command, args) {
  const result = spawnSync(command, args, { cwd: crate, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("cargo", [
  "build",
  "--locked",
  "--release",
  "--target",
  "wasm32-unknown-unknown",
  "--target-dir",
  `${crate}/target`,
]);
mkdirSync(bindings, { recursive: true });
run("wasm-bindgen", [
  "--target",
  "web",
  "--omit-default-module-path",
  "--out-dir",
  bindings,
  "--out-name",
  "roof_renderer",
  `${crate}/target/wasm32-unknown-unknown/release/roof_snow.wasm`,
]);
mkdirSync(output, { recursive: true });
copyFileSync(
  `${bindings}/roof_renderer_bg.wasm`,
  `${output}/roof_renderer.wasm`,
);
