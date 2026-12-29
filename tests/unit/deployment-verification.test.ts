// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { verifyDeployment } from "../../scripts/verify-deployment.mjs";

const robots = '<meta name="robots" content="noindex"/>';
const fixtures: Record<string, string> = {
  "index.html":
    `ユキミル${robots}` +
    '<meta property="og:image" content="https://yukimiru.iy0306.com/social-card.png?v=lucide"/>' +
    '<meta name="twitter:card" content="summary_large_image"/>',
  "settings/index.html": `積雪深の設定${robots}`,
  "history/index.html": `計測の履歴${robots}`,
  "agent-guide.md": "# ユキミル",
  "index.txt": "root payload",
  "settings/index.txt": "settings payload",
  "history/index.txt": "history payload",
  "settings/__next._tree.txt": "settings tree",
  "history/__next._tree.txt": "history tree",
  "_next/static/media/roof_renderer_bg.a1b2c3d4.wasm": "wasm bytes",
  "social-card.png": "image bytes",
};

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "yukimiru-release-"));
  for (const [file, body] of Object.entries(fixtures)) {
    const path = join(directory, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

function publishedFile(url: URL, init: RequestInit) {
  const path = url.pathname;
  const file =
    path === "/" && new Headers(init.headers).get("Accept") === "text/markdown"
      ? "agent-guide.md"
      : path === "/history" || path === "/settings"
        ? `${path.slice(1)}/index.html`
        : path.endsWith("/")
          ? `${path.slice(1)}index.html`
          : path.slice(1);
  const headers = new Headers({ "CF-Ray": "test-ray" });
  if (file.endsWith(".html")) {
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("X-Robots-Tag", "noindex");
  } else if (file.endsWith(".md")) {
    headers.set("Content-Type", "text/markdown; charset=utf-8");
    headers.set("X-Robots-Tag", "noindex");
    headers.set("Vary", "Accept");
  } else if (file.endsWith(".txt")) {
    expect(new Headers(init.headers).get("RSC")).toBe("1");
    expect(url.searchParams.get("_rsc")).toBe("verify");
    headers.set("Content-Type", "text/plain; charset=utf-8");
  } else if (file.endsWith(".wasm")) {
    headers.set("Content-Type", "application/wasm");
  } else {
    headers.set("Content-Type", "image/png");
  }
  return { body: fixtures[file], headers };
}

test("retries all checks when a public HTTP 200 still contains the previous release", async () => {
  let historyRequests = 0;
  let imageRequests = 0;
  const fetchMock = vi.fn(async (url: URL, init: RequestInit) => {
    const file = publishedFile(url, init);
    if (url.pathname === "/history/" && historyRequests++ === 0) {
      return new Response("previous release", { headers: file.headers });
    }
    if (url.pathname === "/social-card.png" && imageRequests++ === 0) {
      return new Response("unavailable", {
        status: 503,
        headers: file.headers,
      });
    }
    return new Response(file.body, { headers: file.headers });
  });
  vi.stubGlobal("fetch", fetchMock);

  await verifyDeployment({ directory, attempts: 2, retryDelay: 0 });

  expect(fetchMock).toHaveBeenCalledTimes(26);
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining(
      "/history/: HTTP 200, CF-Ray test-ray: SHA-256 mismatch",
    ),
  );
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("/social-card.png?v=lucide: HTTP 503"),
  );
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining("attempt 2"),
  );
});

test("fails if any navigation payload still mismatches after the final attempt", async () => {
  const fetchMock = vi.fn(async (url: URL, init: RequestInit) => {
    const file = publishedFile(url, init);
    return new Response(
      url.pathname === "/settings/__next._tree.txt" ? "old tree" : file.body,
      { headers: file.headers },
    );
  });
  vi.stubGlobal("fetch", fetchMock);

  await expect(
    verifyDeployment({ directory, attempts: 2, retryDelay: 0 }),
  ).rejects.toThrow("retry limit");
  expect(fetchMock).toHaveBeenCalledTimes(26);
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("/settings/__next._tree.txt?_rsc=verify"),
  );
});

test("rejects matching files with invalid response headers", async () => {
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    const file = publishedFile(url, init);
    if (url.pathname === "/history/") file.headers.delete("X-Robots-Tag");
    if (new Headers(init.headers).get("Accept") === "text/markdown")
      file.headers.delete("Vary");
    if (url.pathname === "/_next/static/media/roof_renderer_bg.a1b2c3d4.wasm") {
      file.headers.set("Content-Type", "text/plain");
    }
    return new Response(file.body, { headers: file.headers });
  });

  await expect(verifyDeployment({ directory, attempts: 1 })).rejects.toThrow(
    "retry limit",
  );
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("missing X-Robots-Tag: noindex"),
  );
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("unexpected content type text/plain"),
  );
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("missing Vary: Accept"),
  );
});
