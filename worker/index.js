import { serveHistory } from "./history.js";

const apiHost = "api.yukimiru.iy0306.com";
const tunnelOrigin = "https://api-yukimiru.iy0306.com";

async function forwardApi(request, url) {
  const target = new URL(tunnelOrigin);
  target.pathname = url.pathname;
  target.search = url.search;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("Host");
  const upstream = new Request(target, {
    method: request.method,
    headers: requestHeaders,
    body: request.body,
    duplex: "half",
    signal: request.signal,
  });
  try {
    const response = await fetch(upstream, {
      redirect: "manual",
      cache: "no-store",
    });
    const headers = new Headers(response.headers);
    headers.set(
      "Cache-Control",
      headers.get("Content-Type")?.startsWith("text/event-stream")
        ? "no-store, no-transform"
        : "no-store",
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return new Response("Upstream unavailable", {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/history") {
      if (env.HISTORY_BACKEND === "mariadb") {
        const response = await forwardApi(request, url);
        // During the coordinated migration, the Go API explicitly identifies
        // the active R2 backend. Never serve stale R2 history on a SQL error.
        if (
          response.status !== 404 ||
          response.headers.get("X-Yukimiru-History-Backend") !== "r2"
        )
          return response;
        await response.body?.cancel();
      }
      return serveHistory(request, url, env.READINGS);
    }
    if (url.hostname === apiHost) return forwardApi(request, url);
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return new Response("Invalid path", { status: 400 });
    }
    if (
      path.split("/").some((part) => part === ".." || part === ".") ||
      path.includes("\\")
    )
      return new Response("Invalid path", { status: 400 });
    // Normal assets are served without invoking this script. Preserve the
    // two previously supported slashless URLs and old content-hashed chunks.
    if (path === "/settings" || path === "/history") {
      url.pathname = path + "/";
      return env.STATIC.fetch(new Request(url, request));
    }
    if (!path.startsWith("/_next/static/"))
      return new Response("Not found", { status: 404 });
    const object = await env.LEGACY_ASSETS.get(`assets${path}`);
    if (!object) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("ETag", object.httpEtag);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
    if (request.headers.get("If-None-Match") === object.httpEtag)
      return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : object.body, {
      headers,
    });
  },
};

export default worker;
