# Auth.md

## Anonymous access

Yukimiru provides public, read-only access to the rooftop snow dashboard and its usage guide. Use the anonymous method. No agent registration, account, bearer token, or API key is required.

- [API catalog](https://yukimiru.iy0306.com/.well-known/api-catalog) describes the public read endpoints.
- [MCP endpoint](https://yukimiru.iy0306.com/mcp) accepts Streamable HTTP. Initialize the client and call the guide tool.
- [A2A agent card](https://yukimiru.iy0306.com/.well-known/agent-card.json) describes the anonymous guide lookup endpoint.

The agent integrations return usage instructions. They do not change settings, write measurements, or determine whether snow removal is safe.

## Initialize an anonymous MCP client

Send `POST /mcp` with `Content-Type: application/json` and `Accept: application/json, text/event-stream`. The initialization request needs no credentials.

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2025-11-25",
    "capabilities": {},
    "clientInfo": { "name": "example-client", "version": "1.0.0" }
  }
}
```

Use the returned protocol version for subsequent requests. The server uses stateless HTTP, so it does not issue a session ID. After initialization, use `tools/list` and call `lookup_yukimiru_guide` with an optional `query`.
