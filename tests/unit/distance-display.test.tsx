import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DashboardPage } from "../../app/dashboard";
import { History } from "../../app/history/history-page";
import { MeasurementSourceProvider } from "../../app/measurement-page";
import { storeRoofCalibration } from "../../lib/roof-calibration";
import { fixture } from "../fixtures";

vi.mock("../../app/weather-forecast", () => ({ SnowOutlook: () => null }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function sampleWithDistance(distance: number | null) {
  return {
    ...fixture.latest!,
    readings: {
      ...fixture.latest!.readings,
      hc_sr04: { status: "ok", values: { distance_cm: distance } },
    },
  };
}

test.each([
  { distance: 99.99, reference: 100, depth: "0.01 cm" },
  { distance: 100, reference: 100, depth: "0 cm" },
  { distance: 100.01, reference: 100, depth: "要確認" },
  { distance: 100, reference: 99.99, depth: "要確認" },
  {
    distance: 100,
    reference: 99.999,
    depth: "要確認",
    referenceLabel: "100 cm",
    note: "差は0.01 cm未満です。",
  },
  { distance: null, reference: 100, depth: "未取得" },
])(
  "shows the measured distance $distance cm against $reference cm consistently with the depth decision",
  async ({ distance, reference, depth, referenceLabel, note }) => {
    vi.setSystemTime(new Date("2026-12-21T00:03:05.000Z"));
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "test");
    const latest = sampleWithDistance(distance);
    storeRoofCalibration(latest.source, {
      deviceId: latest.device_id,
      source: latest.source,
      referenceDistanceCm: reference,
      calibratedAt: "2026-12-21T00:02:00.000Z",
      direction: "vertical_down",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ...fixture, latest })),
    );
    render(
      <MeasurementSourceProvider>
        <DashboardPage />
      </MeasurementSourceProvider>,
    );

    const roof = within(screen.getByLabelText("屋根雪の3Dモデル"));
    expect(await roof.findByText(depth)).toBeTruthy();
    const value = String(distance ?? "―");
    expect(
      roof.getByText("超音波の計測距離").nextElementSibling?.textContent,
    ).toBe(distance === null ? "―" : `${value} cm`);
    expect(
      roof.getByText("無積雪時の基準距離").nextElementSibling?.textContent,
    ).toBe(referenceLabel ?? `${reference} cm`);
    if (depth === "要確認")
      expect(
        roof.getByText(
          `計測距離が無積雪時の基準距離を超えています。${note ?? ""}`,
        ),
      ).toBeTruthy();

    const snapshot = within(screen.getByLabelText("主要な最新計測値"));
    expect(
      snapshot.getByText("超音波距離").nextElementSibling?.textContent,
    ).toBe(`${value}cm`);
    const card = screen
      .getByRole("heading", { name: "超音波距離" })
      .closest("article")!;
    expect(within(card).getByRole("definition").textContent).toBe(
      `${value} cm`,
    );
  },
);

test("history keeps hundredths in records, extrema and chart labels", () => {
  const history = [99.99, 100, 100.01, null].map((distance, index) => ({
    ...sampleWithDistance(distance),
    observed_at: `2026-12-21T00:0${index}:00Z`,
  }));
  const { container } = render(<History data={{ ...fixture, history }} />);
  fireEvent.change(screen.getByLabelText("グラフの項目"), {
    target: { value: "hc_sr04:distance_cm" },
  });

  const table = within(screen.getByRole("table"));
  for (const value of ["99.99", "100", "100.01", "―"])
    expect(table.getByRole("cell", { name: value })).toBeTruthy();
  const summary = within(screen.getByLabelText("計測の集計"));
  expect(summary.getByText("99.99")).toBeTruthy();
  expect(summary.getByText("100.01")).toBeTruthy();
  expect(
    Array.from(
      container.querySelectorAll(".chart-axis span"),
      (label) => label.textContent,
    ),
  ).toEqual(["100.01", "99.99"]);
});
