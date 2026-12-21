export type HistoryManifest = [string, string][];

export function isHistoryManifest(value: unknown): value is HistoryManifest {
  return (
    Array.isArray(value) &&
    value.length <= 1000 &&
    value.every(
      (entry, index) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string" &&
        /^\d{20}\.json$/.test(entry[0]) &&
        typeof entry[1] === "string" &&
        entry[1].length <= 128 &&
        (!index || value[index - 1][0] < entry[0]),
    )
  );
}
