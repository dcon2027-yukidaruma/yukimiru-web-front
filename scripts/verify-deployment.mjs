import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

const robotsMeta = '<meta name="robots" content="noindex"';
const pages = [
  {
    path: "/",
    file: "index.html",
    requiredText: [
      "ユキミル",
      '<meta property="og:image" content="https://yukimiru.iy0306.com/social-card.png?v=lucide"',
      '<meta name="twitter:card" content="summary_large_image"',
    ],
  },
  ...["/settings", "/settings/"].map((path) => ({
    path,
    file: "settings/index.html",
    requiredText: ["積雪深の設定"],
  })),
  ...["/history", "/history/"].map((path) => ({
    path,
    file: "history/index.html",
    requiredText: [],
  })),
];

const checks = [
  ...pages.map((page) => ({
    ...page,
    contentType: "text/html",
    noindex: true,
    requiredText: [...page.requiredText, robotsMeta],
  })),
  ...[
    "index.txt",
    "settings/index.txt",
    "history/index.txt",
    "settings/__next._tree.txt",
    "history/__next._tree.txt",
  ].map((file) => ({
    path: `/${file}?_rsc=verify`,
    file,
    contentType: "text/plain",
    headers: { RSC: "1" },
  })),
  {
    path: "/",
    file: "agent-guide.md",
    headers: { Accept: "text/markdown" },
    contentType: "text/markdown",
    noindex: true,
    varyAccept: true,
  },
  {
    path: "/social-card.png?v=lucide",
    file: "social-card.png",
    contentType: "image/png",
  },
];

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function verifyFile(origin, check) {
  const response = await fetch(new URL(check.path, origin), {
    headers: check.headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const ray = response.headers.get("cf-ray") ?? "unavailable";
  const context = `HTTP ${response.status}, CF-Ray ${ray}`;
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error(context);
  }
  const actual = Buffer.from(await response.arrayBuffer());
  if (!actual.equals(check.expected)) {
    throw new Error(
      `${context}: SHA-256 mismatch (expected ${digest(check.expected)}, received ${digest(actual)})`,
    );
  }
  const contentType = response.headers.get("content-type")?.split(";")[0];
  if (contentType !== check.contentType) {
    throw new Error(`${context}: unexpected content type ${contentType}`);
  }
  if (check.noindex && response.headers.get("x-robots-tag") !== "noindex") {
    throw new Error(`${context}: missing X-Robots-Tag: noindex`);
  }
  if (
    check.varyAccept &&
    !response.headers
      .get("vary")
      ?.toLowerCase()
      .split(",")
      .some((name) => name.trim() === "accept")
  ) {
    throw new Error(`${context}: missing Vary: Accept`);
  }
  for (const required of check.requiredText ?? []) {
    if (!actual.includes(required)) {
      throw new Error(`${context}: missing ${required}`);
    }
  }
}

export async function verifyDeployment({
  origin = "https://yukimiru.iy0306.com",
  directory = "out",
  attempts = 12,
  retryDelay = 5_000,
} = {}) {
  const wasmDirectory = "_next/static/media";
  const wasmAssets = (await readdir(join(directory, wasmDirectory))).filter(
    (file) => /^roof_renderer_bg\.[a-f0-9]+\.wasm$/.test(file),
  );
  if (wasmAssets.length !== 1) {
    throw new Error(
      "Expected exactly one hashed roof renderer WebAssembly asset",
    );
  }
  const wasmFile = `${wasmDirectory}/${wasmAssets[0]}`;
  const files = await Promise.all(
    [
      ...checks,
      { path: `/${wasmFile}`, file: wasmFile, contentType: "application/wasm" },
    ].map(async (check) => ({
      ...check,
      expected: await readFile(join(directory, check.file)),
    })),
  );
  // Different edge locations can briefly serve the previous Worker version.
  // Retry the entire verification, including HTTP 200 responses with stale bytes.
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const results = await Promise.allSettled(
      files.map((check) => verifyFile(origin, check)),
    );
    const failures = results.flatMap((result, index) =>
      result.status === "rejected"
        ? [`${files[index].path}: ${result.reason.message}`]
        : [],
    );
    if (!failures.length) {
      console.log(
        `Verified all ${files.length} public release files (attempt ${attempt}).`,
      );
      return;
    }
    console.warn(
      `Release verification attempt ${attempt}/${attempts} failed:\n${failures.join("\n")}`,
    );
    if (attempt < attempts) await setTimeout(retryDelay);
  }
  throw new Error(
    "Public release did not pass verification within the retry limit.",
  );
}

if (import.meta.main) await verifyDeployment();
