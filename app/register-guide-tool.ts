const name = "lookup_yukimiru_guide";
const description = "Read or search the public Yukimiru usage guide.";
const inputSchema = {
  type: "object",
  properties: { query: { type: "string", maxLength: 200 } },
  additionalProperties: false,
};

async function readGuide({ query }: { query?: string }) {
  const path = query?.trim()
    ? `/.well-known/search?${new URLSearchParams({ q: query })}`
    : "/agent-guide.md";
  const response = await fetch(path);
  if (!response.ok) throw new Error("Yukimiru guide is unavailable");
  return { content: [{ type: "text", text: await response.text() }] };
}

export function registerGuideTool() {
  const { toolManager } = window as Window & {
    toolManager?: {
      registerTool(tool: {
        name: string;
        naturalLanguageProperties: {
          description: string;
          inputSchema: typeof inputSchema;
        };
        execute: typeof readGuide;
      }): Promise<void>;
    };
  };
  const { modelContext } = document as Document & {
    modelContext?: {
      registerTool(tool: {
        name: string;
        description: string;
        inputSchema: typeof inputSchema;
        execute: typeof readGuide;
      }): void;
    };
  };

  if (toolManager?.registerTool) {
    void Promise.resolve(
      toolManager.registerTool({
        name,
        naturalLanguageProperties: { description, inputSchema },
        execute: readGuide,
      }),
    ).catch(() => {
      // Registration is optional on browsers with restricted tool access.
    });
  } else {
    modelContext?.registerTool({
      name,
      description,
      inputSchema,
      execute: readGuide,
    });
  }
}
