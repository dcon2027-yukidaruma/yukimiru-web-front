const worker = {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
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
    const key = path === "/" ? "index.html" : path.slice(1);
    const prefix = key.startsWith("_next/static/") ? "assets" : env.RELEASE;
    const object = await env.ASSETS.get(`${prefix}/${key}`);
    if (!object) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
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
