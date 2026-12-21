import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Source } from "../../lib/dashboard";
import { fixture } from "../fixtures";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

test.each([undefined, ""])("defaults to roof-01 for %s", async (value) => {
  vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", value);
  expect((await import("../../lib/dashboard")).deviceId).toBe("roof-01");
});

test.each(["roof 02", "roof/02", " ", "x".repeat(65)])(
  "rejects invalid selection %s before requesting data",
  async (value) => {
    vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", value);
    await expect(import("../../lib/dashboard")).rejects.toThrow(
      "NEXT_PUBLIC_DEVICE_ID",
    );
  },
);

test("accepts the full device ID character set and length", async () => {
  const value = "Roof.02_".padEnd(64, "-");
  vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", value);
  expect((await import("../../lib/dashboard")).deviceId).toBe(value);
});

const devices = ["roof-01", "roof-02"];
const sources: Source[] = ["measured", "simulation"];

test.each(devices)(
  "selects %s for HTTP and SSE without displaying it in the header",
  async (device_id) => {
    vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", device_id);
    const { SiteHeader } = await import("../../app/site-header");
    const { dashboardEventsUrl, fetchDashboard, fetchHistoryDashboard } =
      await import("../../lib/dashboard");
    render(<SiteHeader page="dashboard" />);
    expect(screen.queryByText(`機器ID ${device_id}`)).toBeNull();

    for (const source of sources) {
      const selection = { device_id, source };
      const latest = { ...fixture.latest!, ...selection };
      const data = { ...fixture, ...selection, latest, history: [latest] };
      const page = { samples: [latest], latest, next: null };
      const request = vi.fn(async (url: URL) =>
        Response.json(url.pathname === "/api/v1/dashboard" ? data : page),
      );
      vi.stubGlobal("fetch", request);
      const { signal } = new AbortController();
      expect((await fetchDashboard(source, signal)).latest).toEqual(latest);
      expect(
        (await fetchHistoryDashboard(source, signal, "", "")).history,
      ).toEqual([latest]);
      const urls = [
        ...request.mock.calls.map(([url]) => url),
        new URL(dashboardEventsUrl(source)),
      ];
      expect(urls.map((url) => url.pathname)).toEqual([
        "/api/v1/dashboard",
        "/api/v1/history",
        "/api/v1/events",
      ]);
      for (const url of urls)
        expect(Object.fromEntries(url.searchParams)).toMatchObject(selection);

      const otherDevice = devices.find((id) => id !== device_id);
      const otherSource = sources.find((item) => item !== source);
      for (const foreign of [
        { ...latest, device_id: otherDevice },
        { ...latest, source: otherSource },
      ]) {
        request.mockResolvedValueOnce(
          Response.json({ ...data, latest: foreign }),
        );
        await expect(fetchDashboard(source, signal)).rejects.toThrow(
          "データ形式",
        );
        request.mockResolvedValueOnce(
          Response.json({ ...page, samples: [foreign] }),
        );
        await expect(
          fetchHistoryDashboard(source, signal, "", ""),
        ).rejects.toThrow("履歴データ");
      }
    }
  },
);

test("preserves each device and source calibration across builds", async () => {
  for (const deviceId of devices) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", deviceId);
    const { storeRoofCalibration } = await import("../../lib/roof-calibration");
    for (const source of sources)
      storeRoofCalibration(source, {
        deviceId,
        source,
        referenceDistanceCm: 100,
        direction: "vertical_down",
        calibratedAt: "2026-12-20T00:00:00.000Z",
      });
  }
  for (const deviceId of devices) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_DEVICE_ID", deviceId);
    const { useRoofCalibration } = await import("../../lib/roof-calibration");
    for (const source of sources) {
      const { result, unmount } = renderHook(() => useRoofCalibration(source));
      expect(result.current).toMatchObject({ deviceId, source });
      unmount();
    }
  }
});
