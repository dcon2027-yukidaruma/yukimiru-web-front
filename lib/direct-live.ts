import { dashboardEventsUrl, type Source } from "./dashboard";

// The free Workers plan has account-wide daily request limits. A single SSE
// stream to the realtime gateway uses the Go publisher's shared snapshot.
export function subscribeDirectLive(
  source: Source,
  signal: AbortSignal,
  onReady: () => void,
  onLost: () => void,
  onMessage: (message: string) => void,
) {
  if (signal.aborted || typeof EventSource !== "function") return;
  const url = new URL(dashboardEventsUrl(source));
  url.searchParams.set("format", "snapshot");
  let stream: EventSource | undefined;
  let retry: number | undefined;
  let timeout: number | undefined;
  let failures = 0;

  function connect() {
    if (signal.aborted) return;
    const current = new EventSource(url);
    stream = current;
    const reconnect = () => {
      if (stream !== current) return;
      current.close();
      stream = undefined;
      window.clearTimeout(timeout);
      if (signal.aborted) return;
      onLost();
      const delay = Math.min(30_000, 5_000 * 2 ** Math.min(failures++, 3));
      retry = window.setTimeout(connect, delay * (1 + Math.random()));
    };
    current.onopen = () => {
      if (signal.aborted || stream !== current) return;
      window.clearTimeout(timeout);
      failures = 0;
      onReady();
    };
    current.onmessage = (event) => {
      if (!signal.aborted && stream === current) onMessage(event.data);
    };
    current.onerror = reconnect;
    timeout = window.setTimeout(reconnect, 15_000);
  }

  retry = window.setTimeout(connect, Math.random() * 5_000);
  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(retry);
      window.clearTimeout(timeout);
      stream?.close();
      stream = undefined;
    },
    { once: true },
  );
}
