# Auth.md

## Anonymous access

Yukimiru provides public, read-only access to the rooftop snow dashboard and its usage guide. Use the anonymous method. No agent registration, account, bearer token, or API key is required.

- [API catalog](https://yukimiru.iy0306.com/.well-known/api-catalog) describes the public read endpoints.
- [MCP endpoint](https://yukimiru.iy0306.com/mcp) accepts Streamable HTTP. Initialize the client and call the guide tool.
- [A2A agent card](https://yukimiru.iy0306.com/.well-known/agent-card.json) describes the anonymous guide lookup endpoint.

The agent integrations return usage instructions. They do not change settings, write measurements, or determine whether snow removal is safe.
