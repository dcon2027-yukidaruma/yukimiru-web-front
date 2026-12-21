import { describe, expect, test, vi } from "vitest";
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
  const env = { RELEASE: "releases/example-sha", ASSETS: { get } };
  const request = (path: string, options?: RequestInit) =>
    worker.fetch(
      new Request(`https://yukimiru.iy0306.com${path}`, options),
      env,
    );
  return { request, get };
}

describe("R2 static Worker", () => {
  test("serves root and other release-specific objects with correct metadata", async () => {
    const { request, get } = setup();
    const root = await request("/");
    expect(get).toHaveBeenLastCalledWith("releases/example-sha/index.html");
    expect(root.status).toBe(200);
    expect(await root.text()).toBe("static content");
    expect(root.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(root.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(root.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(root.headers.get("Cache-Control")).toBe("no-cache");
    await request("/index.txt?cache=1");
    expect(get).toHaveBeenLastCalledWith("releases/example-sha/index.txt");
  });

  test("retains shared immutable chunks across releases", async () => {
    const { request, get } = setup();
    const chunk = await request("/_next/static/chunks/app.js");
    expect(get).toHaveBeenLastCalledWith("assets/_next/static/chunks/app.js");
    expect(chunk.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
  });

  test("supports HEAD and matching ETag with no response body", async () => {
    const { request } = setup();
    const head = await request("/", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("ETag")).toBe(object.httpEtag);
    const cached = await request("/", {
      headers: { "If-None-Match": object.httpEtag },
    });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe("");
    expect(
      (await request("/", { headers: { "If-None-Match": '"stale"' } })).status,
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
