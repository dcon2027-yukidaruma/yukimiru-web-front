import { historyRevision, windowSize } from "./history-revision.js";
import { dateStart, reverseKey, observationKey } from "../lib/history-key.js";
import { readKnownManifest } from "./history-delta.js";

const pageSize = 100;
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
          if (
            sample?.device_id !== device ||
            sample.source !== source ||
            typeof sample.observed_at !== "string" ||
            observationKey(prefix, sample.observed_at) !== key
          )
            throw new HistoryFailure("validate", "invalid_reading");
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
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      },
    });
  }
  const delta = request.method === "POST";
  if (request.method !== "GET" && !delta)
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
  if (delta && (cursor || before)) return invalid("Invalid delta selection");
  const knownManifest = delta ? await readKnownManifest(request) : null;
  if (delta && !knownManifest) return invalid("Invalid history manifest");
  const list = (options) => readR2("list_failed", () => bucket.list(options));
  try {
    const known = !cursor ? url.searchParams.get("revision") : null;
    const page = await list({
      prefix,
      limit:
        delta || known !== null
          ? windowSize
          : olderBoundary
            ? limit + 1
            : limit,
      ...(cursor || boundary ? { startAfter: cursor || boundary } : {}),
    });
    const eligible = page.objects.filter(
      ({ key }) => !olderBoundary || key <= olderBoundary,
    );
    const truncated = page.truncated && eligible.length === page.objects.length;
    const window =
      known === null && !delta
        ? undefined
        : await historyRevision(
            list,
            prefix,
            { newerBoundary: boundary, olderBoundary },
            eligible,
            truncated,
          );
    const revision = window?.revision;
    const manifest =
      delta || url.searchParams.get("manifest") === "1"
        ? window?.objects.map(({ key, etag }) => [
            key.slice(prefix.length),
            etag ?? "",
          ])
        : undefined;
    const readLatest = async () => {
      const recent = await list({ prefix, limit: 1 });
      const [latest = null] = await readSamples(
        bucket,
        recent.objects,
        device,
        source,
        prefix,
      );
      return latest;
    };
    if (delta && window && knownManifest) {
      const missing = window.objects.filter(
        ({ key, etag }) =>
          knownManifest.get(key.slice(prefix.length)) !== (etag ?? ""),
      );
      if (
        !missing.length &&
        knownManifest.size === manifest.length &&
        revision === known
      ) {
        return respond(
          { unchanged: true, latest: start || end ? await readLatest() : null },
          200,
          "response",
          "ok",
        );
      }
      // Bound the response and allow normal cursor pagination after a long disconnect.
      if (
        missing.length <= pageSize &&
        missing.reduce((bytes, object) => bytes + object.size, 0) <=
          4 * 1024 * 1024
      ) {
        const samples = await readSamples(
          bucket,
          missing,
          device,
          source,
          prefix,
        );
        return respond(
          {
            delta: true,
            manifest,
            samples,
            revision,
            history_limited: window.truncated,
            latest: start || end ? await readLatest() : null,
          },
          200,
          "response",
          "ok",
        );
      }
    }
    const unchanged = !delta && revision === known;
    const selected = [];
    let bytes = 0;
    for (const object of eligible.slice(0, limit)) {
      if (selected.length && bytes + object.size > 4 * 1024 * 1024) break;
      selected.push(object);
      bytes += object.size;
    }
    const samples = unchanged
      ? []
      : await readSamples(bucket, selected, device, source, prefix);
    const hasMore = selected.length < eligible.length || truncated;
    const next = hasMore && selected.length ? selected.at(-1).key : null;
    let latest = cursor ? null : samples[0] || null;
    if (!cursor && (start || end || before)) {
      latest = await readLatest();
    }
    return respond(
      unchanged
        ? { unchanged, latest }
        : { samples, next, latest, revision, manifest },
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
