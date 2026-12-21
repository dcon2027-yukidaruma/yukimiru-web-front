import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createTestHarness } from "wrangler";

export const worker = createTestHarness({
  workers: [{ configPath: "wrangler.jsonc", vars: { HISTORY_BACKEND: "r2" } }],
});

export async function seedReadings(directory: string) {
  const backend = resolve(process.env.BACKEND_DIR || "../yukimiru-web-sv");
  const overlay = resolve(directory, "overlay.json");
  const objects = resolve(directory, "objects.json");
  // Keep the backend checkout read-only while using its actual R2Store.Save.
  await writeFile(
    overlay,
    JSON.stringify({
      Replace: {
        [resolve(backend, "internal/cloudflare/browser_history_test.go")]:
          resolve("tests/history/browser_history_test.go"),
      },
    }),
  );
  await promisify(execFile)(
    "go",
    [
      "test",
      "-count=1",
      "-overlay",
      overlay,
      "-run",
      "^TestExportBrowserHistory$",
      "./internal/cloudflare",
    ],
    { cwd: backend, env: { ...process.env, HISTORY_OBJECTS: objects } },
  );
  const entries: Record<string, string> = JSON.parse(
    await readFile(objects, "utf8"),
  );
  const { READINGS } = await worker.getWorker().getEnv();
  for (const [key, value] of Object.entries(entries)) {
    await READINGS.put(key, Buffer.from(value, "base64"));
  }
}
