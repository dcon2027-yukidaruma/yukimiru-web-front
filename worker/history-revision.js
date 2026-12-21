// Hash the complete display window. Its first key alone cannot detect an
// observation uploaded late into a page the client has already displayed.
export const windowSize = 1000;

export async function historyRevision(list, prefix, range, objects, truncated) {
  const window = [...objects];
  const { olderBoundary } = range;
  // R2 may truncate a list before its requested limit. At exactly 1,000
  // objects a date filter also needs one lookahead to detect older results.
  while (truncated && (window.length < windowSize || olderBoundary)) {
    const page = await list({
      prefix,
      startAfter: window.at(-1).key,
      limit: Math.max(1, windowSize - window.length),
    });
    if (page.truncated && !page.objects.length)
      throw new Error("Empty truncated history");
    const eligible = page.objects.filter(
      ({ key }) => !olderBoundary || key <= olderBoundary,
    );
    if (window.length === windowSize) {
      truncated = eligible.length > 0;
      break;
    }
    window.push(...eligible);
    truncated = page.truncated && eligible.length === page.objects.length;
  }
  const keys = window.map(({ key, etag }) => [key, etag]);
  const metadata = JSON.stringify([prefix, range, keys, truncated]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(metadata),
  );
  return {
    revision: btoa(String.fromCharCode(...new Uint8Array(digest))),
    objects: window,
    truncated,
  };
}
