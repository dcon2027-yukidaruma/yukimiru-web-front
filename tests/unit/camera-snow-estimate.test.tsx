import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CameraSnowEstimate } from "../../app/camera-snow-estimate";

const now = new Date("2027-01-02T09:01:00Z");
const fresh = {
  device_id: "roof-01",
  source: "camera_estimate",
  target: "far_edge_center",
  status: "provisional",
  depth_cm: 27.5,
  observed_at: "2027-01-02T09:00:00Z",
  valid_until: "2027-01-02T09:03:00Z",
  reason: "extrapolated",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function advance(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

test("shows the provisional value with the camera location, capture time and calibration", async () => {
  vi.useFakeTimers({ now });
  const fetch = vi.fn(async (_url: URL, _options: RequestInit) =>
    Response.json(fresh),
  );
  vi.stubGlobal("fetch", fetch);
  const { unmount } = render(<CameraSnowEstimate />);
  expect(screen.getByRole("status").textContent).toContain("読み込んでいます");
  await advance();
  expect(screen.getByRole("heading").textContent).toContain("奥の縁の中央");
  expect(screen.getByText("屋根中央付近の実測を基準に換算")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("27.5 cm");
  expect(screen.getByText(/18:00:00/).getAttribute("datetime")).toBe(
    fresh.observed_at,
  );
  expect(screen.getByText("校正点を超えた参考値です。")).toBeTruthy();
  expect(fetch.mock.calls[0][0].pathname).toBe("/api/v1/camera-snow-estimate");
  expect(fetch.mock.calls[0][1].cache).toBe("no-store");
  unmount();
  await advance(30_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([
  null,
  { ...fresh, device_id: "roof-02" },
  { ...fresh, source: "simulation" },
  { ...fresh, target: "roof_center" },
  { ...fresh, status: "unavailable", depth_cm: null },
  { ...fresh, depth_cm: "27.5" },
  { ...fresh, depth_cm: -1 },
  { ...fresh, observed_at: "not a timestamp" },
  { ...fresh, observed_at: "2027-01-02T09:01:01Z" },
  { ...fresh, valid_until: "2027-01-02T09:01:00Z" },
  { ...fresh, valid_until: "2027-01-02T09:03:01Z" },
])("withholds malformed, stale or unrelated data: %j", async (payload) => {
  vi.useFakeTimers({ now });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(payload)),
  );
  render(<CameraSnowEstimate />);
  await advance();
  expect(screen.getByRole("status").textContent).toBe("推定できません");
  expect(screen.queryByText(/\d+ cm/)).toBeNull();
});

test("expires before a pending refresh and clears the previous value on an HTTP error", async () => {
  vi.useFakeTimers({ now });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ ...fresh, valid_until: "2027-01-02T09:01:02Z" }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...fresh, reason: undefined, depth_cm: 24.5 }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", fetch);
  render(<CameraSnowEstimate />);
  await advance();
  expect(screen.getByText("27.5 cm")).toBeTruthy();
  await advance(2_000);
  expect(screen.getByRole("status").textContent).toBe("推定できません");
  await advance(28_000);
  expect(screen.getByText("24.5 cm")).toBeTruthy();
  expect(screen.queryByText(/校正点を超えた/)).toBeNull();
  await advance(30_000);
  expect(screen.getByRole("status").textContent).toBe("推定できません");
  expect(screen.queryByText("24.5 cm")).toBeNull();
  await advance(30_000);
  expect(screen.getByRole("status").textContent).toBe("推定できません");
});
