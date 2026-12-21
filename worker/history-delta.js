import { isHistoryManifest } from "../lib/history-manifest.ts";

// A full manifest contains at most 1,000 keys and ETags. Bound the
// untrusted request body even when Content-Length is missing.
const maxManifestBytes = 192 * 1024;

export async function readKnownManifest(request) {
  try {
    if (
      !request.body ||
      Number(request.headers.get("Content-Length")) > maxManifestBytes
    )
      return null;
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxManifestBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const manifest = JSON.parse(text + decoder.decode());
    return isHistoryManifest(manifest) ? new Map(manifest) : null;
  } catch {
    return null;
  }
}
