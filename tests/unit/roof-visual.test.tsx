import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { emptyDashboard, fixture } from "../fixtures";
import { RoofVisual } from "../../app/roof-visual";
import { roofDepth, markerStatus, roofMarkers } from "../../lib/roof-scenario";
import { storeRoofCalibration } from "../../lib/roof-calibration";
import {
  calculateSnowDepth,
  type SnowDepthCalibration,
} from "../../lib/snow-depth";

const fake = vi.hoisted(() => {
  const view = vi.fn();
  const camera = vi.fn();
  const dispose = vi.fn();
  const mountRoofScene = vi.fn<
    (
      host: HTMLElement,
      overlay: HTMLElement,
      onSnowError: (failed: boolean) => void,
      onUnavailable: () => void,
    ) => { view: typeof view; camera: typeof camera; dispose: typeof dispose }
  >(() => ({ view, camera, dispose }));
  return { view, camera, dispose, mountRoofScene };
});
vi.mock("../../app/roof-scene", () => ({
  mountRoofScene: fake.mountRoofScene,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  vi.clearAllMocks();
});

const calibration: SnowDepthCalibration = {
  deviceId: "roof-01",
  source: "simulation",
  referenceDistanceCm: 42,
  direction: "vertical_down",
  calibratedAt: "2026-12-21T00:02:00.000Z",
};

function fixedClock() {
  vi.setSystemTime(new Date("2026-12-21T00:03:05.000Z"));
}

test("depth statuses and marker status retain data provenance", () => {
  fixedClock();
  for (const [status, label] of [
    ["unconfigured", "未校正"],
    ["unavailable", "未取得"],
    ["stale", "更新なし"],
    ["awaiting_reading", "計測待ち"],
    ["out_of_range", "要確認"],
  ] as const) {
    expect(roofDepth({ status, depthCm: null, distanceCm: null }).label).toBe(
      label,
    );
  }
  expect(roofDepth(calculateSnowDepth(fixture, calibration, false)).label).toBe(
    "40 cm",
  );
  expect(markerStatus(roofMarkers[0], null, false).state).toBe("missing");
  expect(
    markerStatus(roofMarkers[0], emptyDashboard("measured"), false).state,
  ).toBe("missing");
  expect(markerStatus(roofMarkers[0], fixture, true).state).toBe("neutral");
  expect(
    markerStatus(roofMarkers[0], { ...fixture, stale: true }, false).state,
  ).toBe("neutral");
  expect(markerStatus(roofMarkers[0], fixture, false).state).toBe("ok");
  expect(markerStatus(roofMarkers[1], fixture, false).state).toBe(
    "uncalibrated",
  );
});

test("calculated snow, camera keyboard and sensor marker selection", async () => {
  fixedClock();
  storeRoofCalibration("simulation", calibration);
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const { unmount, rerender } = render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  expect(
    screen.getByRole("heading", { name: "再生データからの判断" }),
  ).toBeTruthy();
  expect(screen.getAllByText("40 cm")).toHaveLength(2);
  expect(screen.getByText("判定不可")).toBeTruthy();
  expect(screen.queryByLabelText("仮の積雪深")).toBeNull();
  await waitFor(() => expect(fake.view).toHaveBeenCalledWith("snow", 40, "pi"));
  const next = {
    ...fixture,
    latest: {
      ...fixture.latest!,
      readings: {
        ...fixture.latest!.readings,
        hc_sr04: { status: "ok", values: { distance_cm: 12 } },
      },
    },
  };
  rerender(<RoofVisual source="simulation" data={next} disconnected={false} />);
  expect(screen.getAllByText("30 cm")).toHaveLength(2);
  expect(fake.view).toHaveBeenLastCalledWith("snow", 30, "pi");
  for (const [title, action] of [
    ["左へ回転", "left"],
    ["右へ回転", "right"],
    ["拡大", "closer"],
    ["縮小", "farther"],
    ["視点を戻す", "reset"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: title }));
    expect(fake.camera).toHaveBeenLastCalledWith(action);
  }
  const viewport = screen.getByRole("group", { name: /家の3Dモデル/ });
  for (const key of [
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "+",
    "=",
    "-",
    "Home",
    "Escape",
  ])
    fireEvent.keyDown(viewport, { key });
  fireEvent.click(screen.getByRole("button", { name: "センサー配置（参考）" }));
  expect(screen.getByText("計測データあり")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("装置を選ぶ"), {
    target: { value: "hx711_10kg" },
  });
  expect(fake.view).toHaveBeenLastCalledWith("sensors", 30, "hx711_10kg");
  fireEvent.click(screen.getByRole("button", { name: "気温・湿度" }));
  expect(fake.view).toHaveBeenLastCalledWith("sensors", 30, "am2302");
  fireEvent.keyDown(screen.getByRole("button", { name: "気温・湿度" }), {
    key: "ArrowUp",
  });
  fireEvent.click(screen.getByRole("button", { name: "積雪深" }));
  expect(fake.view).toHaveBeenLastCalledWith("snow", 30, "am2302");
  const onSnowError = fake.mountRoofScene.mock.calls[0][2];
  act(() => onSnowError(true));
  expect(screen.getByText(/積雪の描画を読み込めません/)).toBeTruthy();
  const onUnavailable = fake.mountRoofScene.mock.calls[0][3];
  act(() => onUnavailable());
  expect(screen.getByText(/この環境では3D表示を利用できません/)).toBeTruthy();
  unmount();
  expect(fake.dispose).toHaveBeenCalledOnce();
});

test("missing WebGL retains the measured depth status", async () => {
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  render(<RoofVisual source="simulation" data={null} disconnected={true} />);
  expect(
    await screen.findByText(/この環境では3D表示を利用できません/),
  ).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "再生データからの判断" }),
  ).toBeTruthy();
  expect(screen.getAllByText(/^(未取得|未校正)$/).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "拡大" })).toHaveProperty(
    "disabled",
    true,
  );
  fireEvent.keyDown(screen.getByRole("group", { name: /家の3Dモデル/ }), {
    key: "ArrowLeft",
  });
  fireEvent.click(screen.getByRole("button", { name: "センサー配置（参考）" }));
  expect(screen.getAllByText("未取得", { exact: true })).toHaveLength(2);
});

test("a browser with a WebGL API but no working context falls back", async () => {
  vi.stubGlobal("WebGL2RenderingContext", class {});
  fake.mountRoofScene.mockImplementationOnce(() => {
    throw new Error("no context");
  });
  render(<RoofVisual source="measured" data={fixture} disconnected={false} />);
  expect(
    await screen.findByText(/この環境では3D表示を利用できません/),
  ).toBeTruthy();
});

test("settings persist per source, wait for a new observation, and can be cleared", async () => {
  fixedClock();
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const { rerender, unmount } = render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  await waitFor(() =>
    expect(fake.view).toHaveBeenCalledWith("snow", null, "pi"),
  );
  fireEvent.click(screen.getByText("積雪深の設定"));
  expect(
    (screen.getByLabelText("無積雪時の基準距離（cm）") as HTMLInputElement)
      .value,
  ).toBe("");
  fireEvent.change(screen.getByLabelText("無積雪時の基準距離（cm）"), {
    target: { value: "42" },
  });
  fireEvent.click(screen.getByLabelText("センサーの向きと基準距離を確認済み"));
  fireEvent.click(screen.getByRole("button", { name: "保存する" }));
  expect(screen.getByText(/設定を保存しました/)).toBeTruthy();
  expect(screen.getAllByText("計測待ち")).toHaveLength(2);
  expect(fake.view).toHaveBeenLastCalledWith("snow", null, "pi");
  const observation = {
    ...fixture,
    latest: { ...fixture.latest!, observed_at: "2026-12-21T00:03:06.000Z" },
  };
  vi.setSystemTime(new Date("2026-12-21T00:03:07.000Z"));
  rerender(
    <RoofVisual source="simulation" data={observation} disconnected={false} />,
  );
  expect(screen.getAllByText("40 cm")).toHaveLength(2);
  expect(fake.view).toHaveBeenLastCalledWith("snow", 40, "pi");
  rerender(
    <RoofVisual source="simulation" data={observation} disconnected={true} />,
  );
  expect(fake.view).toHaveBeenLastCalledWith("snow", null, "pi");
  unmount();
  const measured = render(
    <RoofVisual
      source="measured"
      data={emptyDashboard("measured")}
      disconnected={false}
    />,
  );
  expect(
    (screen.getByLabelText("無積雪時の基準距離（cm）") as HTMLInputElement)
      .value,
  ).toBe("");
  measured.unmount();
  render(
    <RoofVisual source="simulation" data={observation} disconnected={false} />,
  );
  expect(
    (screen.getByLabelText("無積雪時の基準距離（cm）") as HTMLInputElement)
      .value,
  ).toBe("42");
  fireEvent.click(screen.getByText("積雪深の設定"));
  fireEvent.click(screen.getByRole("button", { name: "設定を削除" }));
  expect(screen.getByText("設定を削除しました。")).toBeTruthy();
  expect(
    (screen.getByLabelText("無積雪時の基準距離（cm）") as HTMLInputElement)
      .value,
  ).toBe("");
});

test("invalid stored calibration and blocked browser storage cannot produce a depth", async () => {
  fixedClock();
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  const key = "yukimiru:snow-depth:v1:roof-01:simulation";
  localStorage.setItem(key, "{");
  render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  expect(screen.getAllByText("未校正")).toHaveLength(2);
  act(() => {
    localStorage.setItem(
      key,
      JSON.stringify({ ...calibration, source: "measured" }),
    );
    window.dispatchEvent(new Event("storage"));
  });
  expect(screen.getAllByText("未校正")).toHaveLength(2);
  const get = vi
    .spyOn(Storage.prototype, "getItem")
    .mockImplementationOnce(() => {
      throw new Error("blocked");
    });
  act(() => window.dispatchEvent(new Event("storage")));
  get.mockRestore();
  fireEvent.click(screen.getByText("積雪深の設定"));
  const form = screen
    .getByRole("button", { name: "保存する" })
    .closest("form")!;
  fireEvent.submit(form);
  expect(
    screen.getByText("基準距離と設置方向を確認してください。"),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText("無積雪時の基準距離（cm）"), {
    target: { value: "42" },
  });
  fireEvent.click(screen.getByLabelText("センサーの向きと基準距離を確認済み"));
  const set = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementationOnce(() => {
      throw new Error("blocked");
    });
  fireEvent.submit(form);
  set.mockRestore();
  expect(
    screen.getByText("このブラウザーに設定を保存できませんでした。"),
  ).toBeTruthy();
  fireEvent.submit(form);
  expect(screen.getByText(/設定を保存しました/)).toBeTruthy();
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementationOnce(() => {
      throw new Error("blocked");
    });
  fireEvent.click(screen.getByRole("button", { name: "設定を削除" }));
  remove.mockRestore();
  expect(
    screen.getByText("このブラウザーの設定を削除できませんでした。"),
  ).toBeTruthy();
});
