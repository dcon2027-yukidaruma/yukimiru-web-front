const maxTimestamp = (1n << 63n) - 1n;

export function dateStart(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const utc = Date.parse(`${date}T00:00:00Z`);
  if (
    !Number.isFinite(utc) ||
    new Date(utc).toISOString().slice(0, 10) !== date
  )
    return NaN;
  return utc - 9 * 60 * 60 * 1000;
}

export function reverseKey(prefix, milliseconds, subMilliseconds = 0n) {
  return `${prefix}${(maxTimestamp - BigInt(milliseconds) * 1000n - subMilliseconds).toString().padStart(20, "0")}.json`;
}

export function observationKey(prefix, timestamp) {
  const match =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,9}))?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      timestamp,
    );
  if (!match || !Number.isFinite(dateStart(match[1]))) return null;
  // R2 keys use UnixMicro. Date.parse alone would skip earlier samples in the same millisecond.
  const micros = (match[2] ?? "").padEnd(6, "0").slice(3, 6);
  return reverseKey(prefix, Date.parse(timestamp), BigInt(micros));
}
