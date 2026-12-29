import { afterEach, describe, expect, test, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());
import worker from "../../worker/index.js";

const object = {
  body: "static content",
  httpEtag: '"object-etag"',
  writeHttpMetadata(headers: Headers) {
    headers.set("Content-Type", "text/html; charset=utf-8");
  },
};

function setup() {
  const get = vi.fn(async (key: string) =>
    key.includes("missing") ? null : object,
  );
  const fetch = vi.fn<(request: Request) => Promise<Response>>(
    async () =>
      new Response("static content", {
        headers: { "Content-Type": "text/html", "X-Robots-Tag": "noindex" },
      }),
  );
  const env = { LEGACY_ASSETS: { get }, STATIC: { fetch } };
  const request = (path: string, options?: RequestInit) =>
    worker.fetch(
      new Request(`https://yukimiru.iy0306.com${path}`, options),
      env,
    );
  return { request, get, fetch };
}

describe("Static Assets fallbacks", () => {
  test("leaves current asset matches to the platform and never reads R2 for missing ordinary files", async () => {
    const { request, get, fetch } = setup();
    for (const path of [
      "/settings/",
      "/history/",
      "/index.txt",
      "/wasm/roof_snow.wasm",
    ])
      expect((await request(path)).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  test("serves HTML at the home URL by default", async () => {
    const { request, fetch } = setup();
    expect((await request("/?view=all")).status).toBe(200);
    expect(fetch.mock.calls[0][0].url).toBe(
      "https://yukimiru.iy0306.com/?view=all",
    );
  });

  test("retains shared immutable chunks across releases", async () => {
    const { request, get } = setup();
    const chunk = await request("/_next/static/chunks/app.js");
    expect(get).toHaveBeenLastCalledWith("assets/_next/static/chunks/app.js");
    expect(chunk.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(chunk.headers.has("X-Robots-Tag")).toBe(false);
  });

  test("preserves slashless page URLs using the platform binding", async () => {
    const { request, get, fetch } = setup();
    for (const route of ["settings", "history"]) {
      const page = await request(`/${route}?view=all`);
      expect(page.status).toBe(200);
      expect(fetch.mock.calls.at(-1)?.[0].url).toBe(
        `https://yukimiru.iy0306.com/${route}/?view=all`,
      );
    }
    expect(get).not.toHaveBeenCalled();
  });

  test("supports HEAD and matching ETag with no response body", async () => {
    const { request } = setup();
    const head = await request("/_next/static/chunks/app.js", {
      method: "HEAD",
    });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("ETag")).toBe(object.httpEtag);
    const cached = await request("/_next/static/chunks/app.js", {
      headers: { "If-None-Match": object.httpEtag },
    });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe("");
    expect(
      (
        await request("/_next/static/chunks/app.js", {
          headers: { "If-None-Match": '"stale"' },
        })
      ).status,
    ).toBe(200);
  });

  test("rejects missing files, mutation methods and malformed or unsafe paths", async () => {
    const { request, get } = setup();
    expect((await request("/missing.html")).status).toBe(404);
    get.mockClear();
    const method = await request("/", { method: "POST" });
    expect(method.status).toBe(405);
    expect(method.headers.get("Allow")).toBe("GET, HEAD");
    for (const path of ["/%E0%A4%A", "/%2E%2E%2Fother", "/directory%5Cother"]) {
      expect((await request(path)).status).toBe(400);
    }
    expect(get).not.toHaveBeenCalled();
  });
});

test("does not proxy API routes or access readings from the static Worker", async () => {
  const { request, get, fetch: staticFetch } = setup();
  const upstream = vi.fn();
  vi.stubGlobal("fetch", upstream);
  for (const path of ["/api/v1/history", "/api/v1/dashboard", "/healthz"]) {
    expect((await request(path)).status).toBe(404);
  }
  expect((await request("/api/v1/readings", { method: "POST" })).status).toBe(
    405,
  );
  expect(upstream).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  expect(staticFetch).not.toHaveBeenCalled();
});
