const pageSize = 100;
const maxTimestamp = (1n << 63n) - 1n;
const dayMilliseconds = 86_400_000;

function dateStart(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const utc = Date.parse(`${date}T00:00:00Z`);
  if (
    !Number.isFinite(utc) ||
    new Date(utc).toISOString().slice(0, 10) !== date
  )
    return NaN;
  return utc - 9 * 60 * 60 * 1000;
}

function reverseKey(prefix, milliseconds) {
  return `${prefix}${(maxTimestamp - BigInt(milliseconds) * 1000n).toString().padStart(20, "0")}.json`;
}

async function readSamples(bucket, objects, device, source) {
  const samples = [];
  for (let index = 0; index < objects.length; index += 6) {
    const group = objects.slice(index, index + 6);
    samples.push(
      ...(await Promise.all(
        group.map(async ({ key, etag }) => {
          const cache = globalThis.caches?.default;
          const cacheKey =
            etag &&
            new Request(
              `https://api.yukimiru.iy0306.com/_reading-cache/${encodeURIComponent(key)}?etag=${encodeURIComponent(etag)}`,
            );
          const cached =
            cache && cacheKey
              ? await cache.match(cacheKey).catch(() => undefined)
              : undefined;
          const object = cached || (await bucket.get(key));
          if (!object) throw new Error("Missing reading object");
          const sample = await object.json();
          if (
            sample.device_id !== device ||
            sample.source !== source ||
            !Number.isFinite(Date.parse(sample.observed_at))
          )
            throw new Error("Invalid reading object");
          if (!cached && cache && cacheKey) {
            await cache
              .put(
                cacheKey,
                Response.json(sample, {
                  headers: { "Cache-Control": "public, max-age=86400" },
                }),
              )
              .catch(() => {});
          }
          return sample;
        }),
      )),
    );
  }
  return samples;
}

export async function serveHistory(request, url, bucket) {
  const headers = {
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "https://yukimiru.iy0306.com",
    "X-Content-Type-Options": "nosniff",
  };
  const respond = (body, status = 200) =>
    Response.json(body, { status, headers });
  if (request.method !== "GET")
    return respond({ error: "Method not allowed" }, 405);
  if (!bucket)
    return respond({ error: "Readings storage is unavailable" }, 503);
  const device = url.searchParams.get("device_id") || "roof-01";
  const source = url.searchParams.get("source") || "simulation";
  if (
    !/^[a-zA-Z0-9._-]{1,64}$/.test(device) ||
    !["measured", "simulation"].includes(source)
  )
    return respond({ error: "Invalid selection" }, 400);
  const prefix = `readings/v1/${source}/${btoa(device).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}/`;
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  const cursor = url.searchParams.get("cursor");
  const startTime = start ? dateStart(start) : null;
  const endTime = end ? dateStart(end) : null;
  if (
    (start && !Number.isFinite(startTime)) ||
    (end && !Number.isFinite(endTime)) ||
    (start && end && startTime > endTime)
  )
    return respond({ error: "Invalid observation period" }, 400);
  if (
    cursor &&
    (!cursor.startsWith(prefix) ||
      !/^\d{20}\.json$/.test(cursor.slice(prefix.length)))
  )
    return respond({ error: "Invalid history cursor" }, 400);
  const newerBoundary = end
    ? reverseKey(prefix, endTime + dayMilliseconds)
    : null;
  const olderBoundary = start ? reverseKey(prefix, startTime) : null;
  if (
    cursor &&
    ((newerBoundary && cursor <= newerBoundary) ||
      (olderBoundary && cursor > olderBoundary))
  )
    return respond({ error: "Cursor outside observation period" }, 400);
  try {
    const page = await bucket.list({
      prefix,
      limit: pageSize,
      ...(cursor || newerBoundary
        ? { startAfter: cursor || newerBoundary }
        : {}),
    });
    const eligible = page.objects.filter(
      ({ key }) => !olderBoundary || key <= olderBoundary,
    );
    const selected = [];
    let bytes = 0;
    for (const object of eligible) {
      if (selected.length && bytes + object.size > 4 * 1024 * 1024) break;
      selected.push(object);
      bytes += object.size;
    }
    const samples = await readSamples(bucket, selected, device, source);
    const hasMore =
      selected.length < eligible.length ||
      (page.truncated && eligible.length === page.objects.length);
    const next = hasMore && selected.length ? selected.at(-1).key : null;
    let latest = cursor ? null : samples[0] || null;
    if (!cursor && (start || end)) {
      const recent = await bucket.list({ prefix, limit: 1 });
      [latest = null] = await readSamples(
        bucket,
        recent.objects,
        device,
        source,
      );
    }
    return respond({ samples, next, latest });
  } catch {
    return respond({ error: "Readings storage is unavailable" }, 503);
  }
}
