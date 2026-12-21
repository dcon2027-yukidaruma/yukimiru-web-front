// Hash the complete display window. Its first key alone cannot detect an
// observation uploaded late into a page the client has already displayed.
export const windowSize = 1000;

export async function historyRevision(list, prefix, range, objects, truncated) {
  const keys = objects.map(({ key, etag }) => [key, etag]);
  const { olderBoundary } = range;
  // R2 may truncate a list before its requested limit. At exactly 1,000
  // objects a date filter also needs one lookahead to detect older results.
  while (truncated && (keys.length < windowSize || olderBoundary)) {
    const page = await list({
      prefix,
      startAfter: keys.at(-1)[0],
      limit: Math.max(1, windowSize - keys.length),
    });
    if (page.truncated && !page.objects.length)
      throw new Error("Empty truncated history");
    const eligible = page.objects.filter(
      ({ key }) => !olderBoundary || key <= olderBoundary,
    );
    if (keys.length === windowSize) {
      truncated = eligible.length > 0;
      break;
    }
    keys.push(...eligible.map(({ key, etag }) => [key, etag]));
    truncated = page.truncated && eligible.length === page.objects.length;
  }
  const metadata = JSON.stringify([prefix, range, keys, truncated]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(metadata),
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}
