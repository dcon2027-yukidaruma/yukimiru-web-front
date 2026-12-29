const guidePath = "/agent-guide.md";
const segmenter = new Intl.Segmenter(["ja", "en"], { granularity: "word" });

function quality(value) {
  const q = value.find((parameter) => /^q\s*=/i.test(parameter.trim()));
  if (!q) return 1;
  const weight = Number(q.split("=")[1]);
  return weight >= 0 && weight <= 1 ? weight : 0;
}

export function prefersMarkdown(accept = "") {
  let markdown = 0;
  let html = 0;
  for (const type of accept.split(",")) {
    const [mediaType, ...parameters] = type.trim().toLowerCase().split(";");
    if (mediaType.trim() === "text/markdown")
      markdown = Math.max(markdown, quality(parameters));
    if (mediaType.trim() === "text/html")
      html = Math.max(html, quality(parameters));
  }
  return markdown > 0 && markdown >= html;
}

export function markdownHome(request, assets) {
  // Only the Markdown variant uses this asset's cache validators.
  const headers = new Headers(request.headers);
  headers.delete("Range");
  return assets.fetch(
    new Request(new URL(guidePath, request.url), {
      method: request.method,
      headers,
    }),
  );
}

async function readGuide(request, assets) {
  const response = await assets.fetch(
    new Request(new URL(guidePath, request.url)),
  );
  if (!response.ok) throw new Error("Yukimiru guide is unavailable");
  return (await response.text())
    .split(/^---\s*$/m)
    .at(-1)
    .trim();
}

export async function lookupGuide(request, assets, query) {
  const guide = await readGuide(request, assets);
  if (!query?.trim()) return guide;
  const terms = new Set(
    [...segmenter.segment(query.normalize("NFKC").toLowerCase())]
      .filter(({ isWordLike, segment }) => isWordLike && segment.length > 1)
      .map(({ segment }) => segment),
  );

  const matches = guide
    .split(/(?=^## )/m)
    .slice(1)
    .map((section) => {
      const [heading] = section.split("\n");
      const title = heading.toLowerCase();
      const text = section.toLowerCase();
      let relevance = 0;
      for (const term of terms) {
        if (title.includes(term)) relevance += 2;
        else if (text.includes(term)) relevance += 1;
      }
      return { section: section.trim(), relevance };
    })
    .filter(({ relevance }) => relevance > 0)
    .sort((left, right) => right.relevance - left.relevance);

  return (
    matches
      .slice(0, 3)
      .map(({ section }) => section)
      .join("\n\n") ||
    "一致する項目がありません。[ユキミルの利用案内](https://yukimiru.iy0306.com/agent-guide.md)を参照してください。"
  );
}

export async function searchGuide(request, assets) {
  const query = new URL(request.url).searchParams.get("q")?.trim();
  const headers = {
    "Content-Type": "text/markdown; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
    "Accept-Query": "q",
  };
  if (!query || query.length > 200) {
    return new Response(
      request.method === "HEAD"
        ? null
        : "Provide a query of 1 to 200 characters.",
      { status: 400, headers },
    );
  }
  const results = await lookupGuide(request, assets, query);
  return new Response(
    request.method === "HEAD" ? null : `# Search results\n\n${results}\n`,
    { headers },
  );
}
