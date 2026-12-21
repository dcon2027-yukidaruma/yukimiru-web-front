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
    expect(root.headers.get("X-Robots-Tag")).toBe("noindex");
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
    expect(chunk.headers.has("X-Robots-Tag")).toBe(false);
  });

  test("serves the independent static pages via both URL forms", async () => {
    const { request, get } = setup();
    for (const route of ["settings", "history"]) {
      for (const path of [`/${route}`, `/${route}/`, `/${route}/?view=all`]) {
        const page = await request(path);
        expect(page.status).toBe(200);
        expect(page.headers.get("Content-Type")).toContain("text/html");
        expect(page.headers.get("X-Robots-Tag")).toBe("noindex");
        expect(page.headers.get("Cache-Control")).toBe("no-cache");
        expect(get).toHaveBeenLastCalledWith(
          `releases/example-sha/${route}/index.html`,
        );
      }
      const head = await request(`/${route}/`, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe("");
    }
  });

  test("serves the current release's Flight and prefetch payloads as text", async () => {
    const { request, get } = setup();
    for (const path of [
      "index.txt",
      "settings/index.txt",
      "settings/__next._tree.txt",
      "history/index.txt",
      "history/__next._tree.txt",
    ]) {
      const payload = await request(`/${path}?_rsc=cache-key`, {
        headers: { RSC: "1" },
      });
      expect(payload.status).toBe(200);
      expect(await payload.text()).toBe("static content");
      expect(payload.headers.get("Content-Type")).toBe(
        "text/plain; charset=utf-8",
      );
      expect(payload.headers.get("Cache-Control")).toBe("no-cache");
      expect(payload.headers.has("X-Robots-Tag")).toBe(false);
      expect(get).toHaveBeenLastCalledWith(`releases/example-sha/${path}`);
    }
    expect((await request("/missing/index.txt?_rsc=cache-key")).status).toBe(
      404,
    );
  });

  test("supports HEAD and matching ETag with no response body", async () => {
    const { request } = setup();
    const head = await request("/", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("ETag")).toBe(object.httpEtag);
    expect(head.headers.get("X-Robots-Tag")).toBe("noindex");
    const cached = await request("/", {
      headers: { "If-None-Match": object.httpEtag },
    });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe("");
    expect(cached.headers.get("X-Robots-Tag")).toBe("noindex");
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

describe("API host proxy", () => {
  const apiOrigin = "https://api.yukimiru.iy0306.com";
  const tunnelOrigin = "https://api-yukimiru.iy0306.com";
  const frontOrigin = "https://yukimiru.iy0306.com";
  const env = { ASSETS: { get: vi.fn() }, RELEASE: "releases/test" };

  test("forwards ingestion method, escaped path, query, body and authentication to the fixed tunnel", async () => {
    const fetchMock = vi
      .fn<(request: Request, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(
        new Response("created", {
          status: 201,
          headers: {
            "Access-Control-Allow-Origin": frontOrigin,
            "Cache-Control": "public, max-age=300",
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const request = new Request(
      `${apiOrigin}/api/v1/readings?source=test%2Fvalue`,
      {
        method: "POST",
        headers: {
          host: "unexpected.example",
          authorization: "Bearer example-test-token",
          origin: frontOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ readings: {} }),
      },
    );
    const result = await worker.fetch(request, env);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [forwarded, init] = fetchMock.mock.calls[0];
    expect(forwarded.url).toBe(
      `${tunnelOrigin}/api/v1/readings?source=test%2Fvalue`,
    );
    expect(forwarded.method).toBe("POST");
    expect(forwarded.headers.get("host")).toBeNull();
    expect(forwarded.headers.get("authorization")).toBe(
      "Bearer example-test-token",
    );
    expect(forwarded.headers.get("origin")).toBe(frontOrigin);
    expect(forwarded.headers.get("content-type")).toBe("application/json");
    expect(await forwarded.json()).toEqual({ readings: {} });
    expect(init).toEqual({ redirect: "manual", cache: "no-store" });

    expect(result.status).toBe(201);
    expect(await result.text()).toBe("created");
    expect(result.headers.get("Access-Control-Allow-Origin")).toBe(frontOrigin);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(env.ASSETS.get).not.toHaveBeenCalled();
  });

  test("forwards preflight and preserves CORS response headers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        expect(request.method).toBe("OPTIONS");
        expect(request.headers.get("Access-Control-Request-Method")).toBe(
          "POST",
        );
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": frontOrigin,
            "Access-Control-Allow-Methods": "POST, GET",
          },
        });
      }),
    );
    const result = await worker.fetch(
      new Request(`${apiOrigin}/api/v1/readings`, {
        method: "OPTIONS",
        headers: {
          origin: frontOrigin,
          "Access-Control-Request-Method": "POST",
        },
      }),
      env,
    );
    expect(result.status).toBe(204);
    expect(result.headers.get("Access-Control-Allow-Methods")).toBe(
      "POST, GET",
    );
    expect(result.headers.get("Cache-Control")).toBe("no-store");
  });

  test("streams SSE immediately, preserving its media type and disabling cache transformations", async () => {
    const encoder = new TextEncoder();
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const upstreamBody = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        controller.enqueue(encoder.encode("data: refresh\n\n"));
      },
    });
    const fetchMock = vi.fn(async (request: Request) => {
      expect(request.url).toBe(`${tunnelOrigin}/api/v1/events?source=measured`);
      return new Response(upstreamBody, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Access-Control-Allow-Origin": frontOrigin,
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const disconnect = new AbortController();
    const result = await worker.fetch(
      new Request(`${apiOrigin}/api/v1/events?source=measured`, {
        signal: disconnect.signal,
      }),
      env,
    );
    expect(result.headers.get("Content-Type")).toBe(
      "text/event-stream; charset=utf-8",
    );
    expect(result.headers.get("Cache-Control")).toBe("no-store, no-transform");
    expect(result.headers.get("Access-Control-Allow-Origin")).toBe(frontOrigin);
    const reader = result.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      "data: refresh\n\n",
    );
    streamController.enqueue(encoder.encode(": heartbeat\n\n"));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      ": heartbeat\n\n",
    );
    streamController.close();
    expect((await reader.read()).done).toBe(true);
    disconnect.abort();
    expect(fetchMock.mock.calls[0][0].signal.aborted).toBe(true);
  });

  test("does not follow upstream redirects or cache upstream failures", async () => {
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 307, headers: { location: "/healthz" } }),
      )
      .mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", upstream);
    const request = () => new Request(`${apiOrigin}/healthz`);
    const redirect = await worker.fetch(request(), env);
    expect(redirect.status).toBe(307);
    expect(redirect.headers.get("location")).toBe("/healthz");
    const failure = await worker.fetch(request(), env);
    expect(failure.status).toBe(502);
    expect(failure.headers.get("Cache-Control")).toBe("no-store");
  });
});
