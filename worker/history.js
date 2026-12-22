import {
  historyRevision,
  historySyncRevision,
  historyWindow,
  windowSize,
} from "./history-revision.js";

const pageSize = 100;
const pageBytes = 4 * 1024 * 1024;
const maxTimestamp = (1n << 63n) - 1n;
const dayMilliseconds = 86_400_000;

class HistoryFailure extends Error {
  constructor(stage, reason) {
    super(reason);
    this.stage = stage;
    this.reason = reason;
  }
}

async function readR2(reason, operation) {
  try {
    return await operation();
  } catch {
    throw new HistoryFailure("r2", reason);
  }
}

async function readSample(bucket, key, cached) {
  const object = cached || (await readR2("get_failed", () => bucket.get(key)));
  if (!object) throw new HistoryFailure("r2", "missing_object");
  try {
    return await object.json();
  } catch (error) {
    throw new HistoryFailure(
      "decode",
      error instanceof SyntaxError ? "invalid_json" : "body_read_failed",
    );
  }
}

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

function reverseKey(prefix, milliseconds, subMilliseconds = 0n) {
  return `${prefix}${(maxTimestamp - BigInt(milliseconds) * 1000n - subMilliseconds).toString().padStart(20, "0")}.json`;
}

function observationKey(prefix, timestamp) {
  const match =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,9}))?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      timestamp,
    );
  if (!match || !Number.isFinite(dateStart(match[1]))) return null;
  // R2 keys use UnixMicro. Date.parse alone would skip earlier samples in the same millisecond.
  const micros = (match[2] ?? "").padEnd(6, "0").slice(3, 6);
  return reverseKey(prefix, Date.parse(timestamp), BigInt(micros));
}

function entry(prefix, { key, etag }) {
  return [key.slice(prefix.length), etag ?? null];
}

function validateSample(sample, key, device, source, prefix) {
  if (
    sample?.device_id !== device ||
    sample.source !== source ||
    typeof sample.observed_at !== "string" ||
    observationKey(prefix, sample.observed_at) !== key
  )
    throw new HistoryFailure("validate", "invalid_reading");
}

// The client supplies only key suffixes. ETags always come from R2, so
// caller-supplied metadata cannot influence the object cache.
async function readKeys(bucket, keys, device, source, prefix) {
  const samples = [];
  const entries = [];
  let bytes = 0;
  for (let index = 0; index < keys.length; index += 6) {
    const group = await Promise.all(
      keys.slice(index, index + 6).map(async (suffix) => {
        const key = prefix + suffix;
        const object = await readR2("get_failed", () => bucket.get(key));
        if (!object) throw new HistoryFailure("r2", "missing_object");
        const sample = await readSample(bucket, key, object);
        validateSample(sample, key, device, source, prefix);
        return {
          sample,
          version: entry(prefix, { key, etag: object.etag }),
          size: object.size ?? 0,
        };
      }),
    );
    for (const { sample, version, size } of group) {
      if (samples.length && bytes + size > pageBytes)
        return { samples, entries };
      samples.push(sample);
      entries.push(version);
      bytes += size;
    }
  }
  return { samples, entries };
}

async function readSamples(bucket, objects, device, source, prefix) {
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
          const sample = await readSample(bucket, key, cached);
          validateSample(sample, key, device, source, prefix);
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
    "Access-Control-Expose-Headers": "X-Server-Time",
  };
  const respond = (body, status, stage, reason) => {
    const response = Response.json(body, {
      status,
      headers: { ...headers, "X-Server-Time": new Date().toISOString() },
    });
    const ray = request.headers
      .get("CF-Ray")
      ?.match(/^([0-9a-f]{16})(?:-[A-Z]{3})?$/i);
    // Log only the final outcome, even when several parallel reads fail.
    const entry = {
      event: "history_request",
      requestId: ray?.[1] ?? crypto.randomUUID(),
      status,
      stage,
      reason,
    };
    if (status === 503) console.error(entry);
    else console.log(entry);
    return response;
  };
  const invalid = (error) =>
    respond({ error }, 400, "request", "invalid_input");
  const unavailable = (stage, reason) =>
    respond({ error: "Readings storage is unavailable" }, 503, stage, reason);
  if (request.method !== "GET")
    return respond(
      { error: "Method not allowed" },
      405,
      "request",
      "method_not_allowed",
    );
  if (!bucket) return unavailable("config", "missing_binding");
  const device = url.searchParams.get("device_id") || "roof-01";
  const source = url.searchParams.get("source") || "simulation";
  if (
    !/^[a-zA-Z0-9._-]{1,64}$/.test(device) ||
    !["measured", "simulation"].includes(source)
  )
    return invalid("Invalid selection");
  const prefix = `readings/v1/${source}/${btoa(device).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}/`;
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  const cursor = url.searchParams.get("cursor");
  const before = url.searchParams.get("before");
  const keys = url.searchParams.get("keys")?.split(",");
  const sync = url.searchParams.get("sync") === "1";
  if (
    keys &&
    (cursor ||
      before ||
      start ||
      end ||
      sync ||
      url.searchParams.has("revision") ||
      url.searchParams.has("limit") ||
      keys.length > pageSize ||
      new Set(keys).size !== keys.length ||
      keys.some((key) => !/^\d{20}\.json$/.test(key)))
  )
    return invalid("Invalid history keys");
  const limit = Number(url.searchParams.get("limit") ?? pageSize);
  if (!Number.isInteger(limit) || limit < 1 || limit > pageSize)
    return invalid("Invalid history limit");
  const startTime = start ? dateStart(start) : null;
  const endTime = end ? dateStart(end) : null;
  if (
    (start && !Number.isFinite(startTime)) ||
    (end && !Number.isFinite(endTime)) ||
    (start && end && startTime > endTime)
  )
    return invalid("Invalid observation period");
  if (
    cursor &&
    (!cursor.startsWith(prefix) ||
      !/^\d{20}\.json$/.test(cursor.slice(prefix.length)))
  )
    return invalid("Invalid history cursor");
  const newerBoundary = end
    ? reverseKey(prefix, endTime + dayMilliseconds)
    : null;
  const olderBoundary = start ? reverseKey(prefix, startTime) : null;
  const beforeKey = before ? observationKey(prefix, before) : null;
  if (
    before !== null &&
    (!beforeKey ||
      (newerBoundary && beforeKey <= newerBoundary) ||
      (olderBoundary && beforeKey > olderBoundary))
  )
    return invalid("Invalid history boundary");
  const boundary = beforeKey || newerBoundary;
  if (
    cursor &&
    ((boundary && cursor <= boundary) ||
      (olderBoundary && cursor > olderBoundary))
  )
    return invalid("Cursor outside observation period");
  const list = (options) => readR2("list_failed", () => bucket.list(options));
  try {
    if (keys)
      return respond(
        await readKeys(bucket, keys, device, source, prefix),
        200,
        "response",
        "ok",
      );
    const known = !cursor ? url.searchParams.get("revision") : null;
    if (sync && (cursor || before || known === null))
      return invalid("Invalid history sync");
    const page = await list({
      prefix,
      limit: known !== null ? windowSize : olderBoundary ? limit + 1 : limit,
      ...(cursor || boundary ? { startAfter: cursor || boundary } : {}),
    });
    const eligible = page.objects.filter(
      ({ key }) => !olderBoundary || key <= olderBoundary,
    );
    const truncated = page.truncated && eligible.length === page.objects.length;
    const range = { newerBoundary: boundary, olderBoundary };
    const full = sync && url.searchParams.get("full") === "1";
    const window =
      known === null
        ? null
        : await historyWindow(list, prefix, range, eligible, truncated, full);
    if (sync) {
      const entries = window.objects.map((object) => entry(prefix, object));
      const limited = Boolean(window.truncated);
      const revision = await historySyncRevision(entries, limited);
      const latestObject =
        start || end
          ? (await list({ prefix, limit: 1 })).objects[0]
          : window.objects[0];
      return respond(
        {
          sync: true,
          ...(revision === known ? { unchanged: true } : { entries }),
          history_limited: limited,
          latest_entry: latestObject ? entry(prefix, latestObject) : null,
        },
        200,
        "response",
        "ok",
      );
    }
    const revision = window
      ? await historyRevision(prefix, range, window)
      : undefined;
    const unchanged = revision === known;
    const selected = [];
    let bytes = 0;
    for (const object of eligible.slice(0, limit)) {
      if (selected.length && bytes + object.size > pageBytes) break;
      selected.push(object);
      bytes += object.size;
    }
    const samples = unchanged
      ? []
      : await readSamples(bucket, selected, device, source, prefix);
    const hasMore = selected.length < eligible.length || truncated;
    const next = hasMore && selected.length ? selected.at(-1).key : null;
    let latest = cursor ? null : samples[0] || null;
    let latestObject = !cursor && selected[0];
    if (!cursor && (start || end || before)) {
      const recent = await list({ prefix, limit: 1 });
      latestObject = recent.objects[0];
      [latest = null] = await readSamples(
        bucket,
        recent.objects,
        device,
        source,
        prefix,
      );
    }
    return respond(
      unchanged
        ? { unchanged, latest }
        : {
            samples,
            next,
            latest,
            revision,
            entries: selected.map((object) => entry(prefix, object)),
            latest_entry: latestObject ? entry(prefix, latestObject) : null,
          },
      200,
      "response",
      "ok",
    );
  } catch (error) {
    if (error instanceof HistoryFailure)
      return unavailable(error.stage, error.reason);
    return unavailable("internal", "unexpected");
  }
}
