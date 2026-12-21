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
    if (url.pathname === "/api/v1/history")
      return serveHistory(request, url, env.READINGS);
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
    const key =
      path === "/settings" || path === "/history"
        ? `${path.slice(1)}/index.html`
        : path.endsWith("/")
          ? `${path.slice(1)}index.html`
          : path.slice(1);
    const prefix = key.startsWith("_next/static/") ? "assets" : env.RELEASE;
    const object = await env.ASSETS.get(`${prefix}/${key}`);
    if (!object) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    // Next's static App Router requests Flight payloads and prefetch segments
    // as .txt objects. They must be served as text, not as the page HTML.
    if (key.endsWith(".txt"))
      headers.set("Content-Type", "text/plain; charset=utf-8");
    if (key.endsWith(".html")) headers.set("X-Robots-Tag", "noindex");
    headers.set("ETag", object.httpEtag);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set(
      "Cache-Control",
      key.startsWith("_next/static/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    );
    if (request.headers.get("If-None-Match") === object.httpEtag)
      return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : object.body, {
      headers,
    });
  },
};

export default worker;
