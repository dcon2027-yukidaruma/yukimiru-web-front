import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { lookupGuide } from "./agent-guide.js";

const tool = {
  name: "lookup_yukimiru_guide",
  description: "Read or search the public Yukimiru usage guide.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", maxLength: 200 },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

const jsonOptions = {
  headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
};

export async function handleAgentProtocol(request, assets, path) {
  if (request.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST", ...jsonOptions.headers },
    });
  }
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response(null, { status: 403, ...jsonOptions });
  }
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return new Response(null, { status: 415, ...jsonOptions });
  }

  // The protocols only accept short text queries. Bound parsing even for streamed bodies.
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 32_768) {
        void reader.cancel().catch(() => {});
        return new Response(null, { status: 413, ...jsonOptions });
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  }

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return Response.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      jsonOptions,
    );
  }
  return path === "/mcp"
    ? handleMcp(request, assets, payload)
    : handleA2a(request, assets, payload);
}

async function handleMcp(request, assets, payload) {
  const server = new Server(
    { name: "com.iy0306.yukimiru/guide", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [tool] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {};
    if (
      params.name !== tool.name ||
      Object.keys(args).some((name) => name !== "query") ||
      (args.query !== undefined &&
        (typeof args.query !== "string" || args.query.length > 200))
    ) {
      return {
        isError: true,
        content: [{ type: "text", text: "Unknown tool or invalid query." }],
      };
    }
    const text = await lookupGuide(request, assets, args.query);
    return { content: [{ type: "text", text }] };
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request, {
      parsedBody: payload,
    });
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(jsonOptions.headers))
      headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  } finally {
    await server.close();
  }
}

async function handleA2a(request, assets, payload) {
  const id = payload?.id;
  const validId =
    typeof id === "string" || (typeof id === "number" && Number.isInteger(id));
  const reply = (data) =>
    Response.json(
      { jsonrpc: "2.0", id: validId ? id : null, ...data },
      jsonOptions,
    );
  const error = (code, message) => reply({ error: { code, message } });

  if (
    payload?.jsonrpc !== "2.0" ||
    !validId ||
    typeof payload.method !== "string"
  )
    return error(-32600, "Invalid request");
  if (payload.method !== "SendMessage")
    return error(-32601, "Method not found");

  const message = payload.params?.message;
  if (
    message?.role !== "ROLE_USER" ||
    typeof message.messageId !== "string" ||
    !message.messageId ||
    !Array.isArray(message.parts) ||
    message.parts.some((part) => typeof part?.text !== "string")
  )
    return error(-32602, "Expected a user message with text parts");

  const query = message.parts
    .map(({ text }) => text)
    .join(" ")
    .trim();
  if (!query || query.length > 200)
    return error(-32602, "Provide 1 to 200 characters");

  const text = await lookupGuide(request, assets, query);
  return reply({
    result: {
      message: {
        messageId: crypto.randomUUID(),
        role: "ROLE_AGENT",
        parts: [{ text }],
      },
    },
  });
}
