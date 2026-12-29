import { markdownHome, prefersMarkdown, searchGuide } from "./agent-guide.js";

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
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
    if (path === "/mcp" || path === "/a2a") {
      const { handleAgentProtocol } = await import("./agent-protocols.js");
      return handleAgentProtocol(request, env.STATIC, path);
    }
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    if (path === "/")
      return prefersMarkdown(request.headers.get("Accept") ?? "")
        ? markdownHome(request, env.STATIC)
        : env.STATIC.fetch(request);
    if (path === "/.well-known/search") return searchGuide(request, env.STATIC);
    // Other matching assets are served without invoking this script. Preserve the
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
