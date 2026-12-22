// Hash the complete display window. Its first key alone cannot detect an
// observation uploaded late into a page the client has already displayed.
export const windowSize = 1000;

export async function historyWindow(
  list,
  prefix,
  range,
  objects,
  truncated,
  full = false,
) {
  const window = [...objects];
  const { olderBoundary } = range;
  // R2 may truncate a list before its requested limit. At exactly 1,000
  // objects a date filter also needs one lookahead to detect older results.
  while (truncated && (full || window.length < windowSize || olderBoundary)) {
    const page = await list({
      prefix,
      startAfter: window.at(-1).key,
      limit: full ? windowSize : Math.max(1, windowSize - window.length),
    });
    if (page.truncated && !page.objects.length)
      throw new Error("Empty truncated history");
    const eligible = page.objects.filter(
      ({ key }) => !olderBoundary || key <= olderBoundary,
    );
    if (!full && window.length === windowSize) {
      truncated = eligible.length > 0;
      break;
    }
    window.push(...eligible);
    truncated = page.truncated && eligible.length === page.objects.length;
  }
  return { objects: window, truncated };
}

export async function historyRevision(prefix, range, { objects, truncated }) {
  const keys = objects.map(({ key, etag }) => [key, etag]);
  return digestMetadata([prefix, range, keys, truncated]);
}

// Compare the actual entries downloaded by the browser, including late
// arrivals, replacements and changes to the window boundary.
export function historySyncRevision(entries, truncated) {
  return digestMetadata([entries, truncated]);
}

async function digestMetadata(value) {
  const metadata = JSON.stringify(value);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(metadata),
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}
