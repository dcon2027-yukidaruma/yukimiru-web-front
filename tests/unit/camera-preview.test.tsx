import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CameraPreview } from "../../app/camera-preview";
import {
  type CameraFrame,
  fetchCameraFrame,
  localCameraOrigin,
  piPairing,
} from "../../lib/camera-preview";
import type { Sample } from "../../lib/dashboard";

const origin = "http://127.0.0.1:8781";
const observedAt = "2026-12-26T06:00:00Z";

function fixture(index = 0): CameraFrame {
  return {
    schema_version: 1,
    device_id: "roof-01",
    source: "simulation",
    footage: index ? "recording" : "synthetic",
    observed_at: observedAt,
    frame_index: index,
    frame_count: 2,
    calibration_version: "roof-v1",
    model_version: "bright-neutral-v1",
    cells: Array.from({ length: 9 }, (_, position) => ({
      row: Math.floor(position / 3) + 1,
      column: (position % 3) + 1,
      valid_fraction: position === 8 ? 0 : 1,
      snow_fraction: position === 8 ? null : index ? 0.6 : 0.25,
    })),
    image_png_base64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aE5gAAAAASUVORK5CYII=",
  };
}

const sample: Sample = {
  device_id: "roof-01",
  source: "simulation",
  observed_at: "2026-12-26T06:01:00Z",
  readings: {},
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("loads a local frame, preserves controls during seek and displays coverage", async () => {
  const fetch = vi
    .fn()
    .mockImplementationOnce(() => Promise.resolve(Response.json(fixture())))
    .mockImplementationOnce(() => Promise.resolve(Response.json(fixture(1))))
    .mockImplementationOnce(() => Promise.resolve(Response.json(fixture())));
  vi.stubGlobal("fetch", fetch);
  render(<CameraPreview origin={origin} sample={sample} stale={false} />);

  await screen.findByText("合成映像");
  expect(screen.getByRole("img")).toBeTruthy();
  expect(
    within(screen.getByRole("list")).getAllByRole("listitem"),
  ).toHaveLength(9);
  expect(screen.getByText("不明")).toBeTruthy();
  expect(screen.getByText("Pi計測と照合済み（時刻差 60 秒）")).toBeTruthy();

  const back = screen.getByRole("button", { name: "前のフレーム" });
  const next = screen.getByRole("button", { name: "次のフレーム" });
  expect(back.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(back);
  expect(fetch).toHaveBeenCalledTimes(1);
  next.focus();
  fireEvent.click(next);
  await screen.findByText("録画再生");
  expect(screen.getAllByText("60%")).toHaveLength(8);
  expect(document.activeElement).toBe(next);
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(fetch.mock.calls[1][0]).toBe(`${origin}/api/v1/preview?frame=1`);
  fireEvent.click(next);
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(back);
  await screen.findByText("合成映像");
});

test("allows retry after a disconnected or unavailable camera", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response("", { status: 422 }))
      .mockResolvedValueOnce(Response.json(fixture())),
  );
  render(<CameraPreview origin={origin} sample={null} stale={false} />);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  await screen.findByText("合成映像");
  expect(screen.getByText("照合できるPi計測がありません")).toBeTruthy();
});

test.each([
  null,
  { schema_version: 2 },
  { source: "measured" },
  { footage: "unknown" },
  { frame_index: 1 },
  { frame_count: 0 },
  { frame_count: 1.5 },
  { device_id: false },
  { calibration_version: false },
  { model_version: false },
  { observed_at: "not-a-date" },
  { observed_at: false },
  { image_png_base64: "wrong-image" },
  { image_png_base64: false },
  { cells: null },
  { cells: [] },
  { cells: Array(9).fill(null) },
  { cells: fixture().cells.toReversed() },
  { cells: fixture().cells.map((cell) => ({ ...cell, valid_fraction: -1 })) },
  { cells: fixture().cells.map((cell) => ({ ...cell, snow_fraction: 2 })) },
])("rejects invalid frame metadata (%j)", async (change) => {
  const payload = change === null ? null : { ...fixture(), ...change };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(payload)));
  await expect(
    fetchCameraFrame(origin, 0, new AbortController().signal),
  ).rejects.toThrow("Invalid camera frame");
});

test("only accepts loopback camera origins", () => {
  expect(localCameraOrigin(origin)).toBe(origin);
  expect(localCameraOrigin("http://localhost:8781")).toBe(
    "http://localhost:8781",
  );
  expect(localCameraOrigin(undefined)).toBeNull();
  expect(localCameraOrigin("malformed")).toBeNull();
  expect(localCameraOrigin("https://127.0.0.1:8781")).toBeNull();
  expect(localCameraOrigin("http://external.invalid:8781")).toBeNull();
  expect(localCameraOrigin("http://127.0.0.1")).toBeNull();
  expect(localCameraOrigin(`${origin}/path`)).toBeNull();
});

test("pairing rejects a different device, source, time, or stale sample", () => {
  const frame = fixture();
  expect(
    piPairing(frame, { ...sample, device_id: "roof-02" }, false),
  ).toContain("機器ID");
  expect(piPairing(frame, { ...sample, source: "measured" }, false)).toContain(
    "データ種別",
  );
  expect(piPairing(frame, sample, true)).toContain("古い");
  expect(
    piPairing(frame, { ...sample, observed_at: "2026-12-26T06:01:01Z" }, false),
  ).toContain("時刻が一致しません");
  expect(piPairing(frame, { ...sample, observed_at: "" }, false)).toContain(
    "時刻が一致しません",
  );
});
