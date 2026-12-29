// @vitest-environment node
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, vi } from "vitest";
import worker from "../../worker/index.js";
import index from "../../public/.well-known/agent-skills/index.json";

const site = "https://yukimiru.iy0306.com";
const guide =
  "# ユキミル\n\n## 履歴\n\n観測値を確認できます。\n\n## 設定\n\n基準距離を設定できます。";

function setup() {
  const fetch = vi.fn((request: Request) =>
    Promise.resolve(
      new URL(request.url).pathname === "/agent-guide.md"
        ? new Response(request.method === "HEAD" ? null : guide, {
            headers: {
              "Content-Type": "text/markdown",
              Vary: "Accept",
              "X-Robots-Tag": "noindex",
            },
          })
        : new Response("<h1>ユキミル</h1>", {
            headers: { "Content-Type": "text/html" },
          }),
    ),
  );
  const request = (path: string, options?: RequestInit) =>
    worker.fetch(new Request(new URL(path, site), options), {
      STATIC: { fetch },
    });
  const rpc = (path: string, method: string, params?: object) =>
    request(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  return { request, rpc, fetch };
}

test.each([
  ["text/markdown", "text/markdown"],
  ["text/html;q=0.7, text/markdown;q=0.9", "text/markdown"],
  ["text/html;q=1, text/markdown;q=0.9", "text/html"],
  ["text/markdown;q=0,*/*;q=1", "text/html"],
  ["text/markdown;q=invalid", "text/html"],
  ["text/*", "text/html"],
])("negotiates %s as %s", async (accept, expected) => {
  const { request } = setup();
  const response = await request("/", { headers: { Accept: accept } });
  expect(response.headers.get("Content-Type")).toBe(expected);
});

test("keeps the Markdown response out of search and negotiates HEAD without a body", async () => {
  const { request, fetch } = setup();
  const response = await request("/", {
    method: "HEAD",
    headers: { Accept: "text/markdown", Range: "bytes=1-4" },
  });
  expect(fetch.mock.calls[0][0].headers.has("Range")).toBe(false);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(response.headers.get("Vary")).toBe("Accept");
  expect(await response.text()).toBe("");
});

test("searches the guide without echoing arbitrary queries or returning unrelated sections", async () => {
  const { request } = setup();
  const found = await request("/.well-known/search?q=履歴");
  expect(found.headers.get("Content-Type")).toContain("text/markdown");
  expect(await found.text()).toMatch(/^# Search results\n\n## 履歴/);
  expect(
    await (await request("/.well-known/search?q=wrong")).text(),
  ).not.toContain("wrong");
  expect(
    (await request("/.well-known/search", { method: "HEAD" })).status,
  ).toBe(400);
});

test("initializes and calls the MCP guide with the stateless HTTP transport", async () => {
  const { rpc } = setup();
  const initialized = await rpc("/mcp", "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "test-client", version: "1.0.0" },
  });
  expect((await initialized.json()).result.capabilities.tools).toBeDefined();
  expect(initialized.headers.get("Mcp-Session-Id")).toBeNull();
  const listed = await rpc("/mcp", "tools/list");
  expect((await listed.json()).result.tools[0].name).toBe(
    "lookup_yukimiru_guide",
  );
  const called = await rpc("/mcp", "tools/call", {
    name: "lookup_yukimiru_guide",
    arguments: { query: "設定" },
  });
  expect((await called.json()).result.content[0].text).toContain("基準距離");
  const failed = await rpc("/mcp", "tools/call", {
    name: "lookup_yukimiru_guide",
    arguments: { query: "z".repeat(201) },
  });
  expect((await failed.json()).result.isError).toBe(true);
});

test("returns an A2A reply for a valid text message", async () => {
  const { rpc } = setup();
  const response = await rpc("/a2a", "SendMessage", {
    message: {
      role: "ROLE_USER",
      messageId: "input",
      parts: [{ text: "履歴" }],
    },
  });
  const { result } = await response.json();
  expect(result.message).toMatchObject({
    role: "ROLE_AGENT",
    parts: [{ text: expect.stringContaining("観測値") }],
  });
  const failed = await rpc("/a2a", "SendMessage", {
    message: { role: "ROLE_USER", messageId: "bad", parts: [] },
  });
  expect((await failed.json()).error.code).toBe(-32602);
  const unknown = await rpc("/a2a", "GetTask", { id: "missing" });
  expect((await unknown.json()).error.code).toBe(-32601);
});

test("validates protocol request methods, origin, encoding and size", async () => {
  const { request, fetch } = setup();
  expect((await request("/mcp")).status).toBe(405);
  expect(
    (
      await request("/a2a", {
        method: "POST",
        headers: { Origin: "https://example.org" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await request("/mcp", { method: "POST", body: "bad type" })).status,
  ).toBe(415);
  const post = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  };
  expect(
    (await request("/mcp", { ...post, body: "x".repeat(32_769) })).status,
  ).toBe(413);
  expect(
    (await (await request("/mcp", { ...post, body: "{" })).json()).error.code,
  ).toBe(-32700);
  expect(fetch).not.toHaveBeenCalled();
});

test("publishes the same skill bytes that its discovery digest describes", async () => {
  const skill = index.skills[0];
  const bytes = await readFile(`public${skill.url}`);
  expect(skill.digest).toBe(
    `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
  );
});
