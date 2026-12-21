import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { emptyDashboard, fixture } from "../fixtures";
import { RoofVisual } from "../../app/roof-visual";
import { roofDepth } from "../../lib/roof-scenario";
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

test("depth statuses retain data provenance", () => {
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
});

test("calculated snow and camera controls without sensor placement or inline settings", async () => {
  fixedClock();
  storeRoofCalibration("simulation", calibration);
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const { container, unmount, rerender } = render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  expect(container.querySelector(".roof-model-skeleton")).toBeTruthy();
  expect(screen.getByText("3Dモデルを読み込んでいます…")).toBeTruthy();
  expect(
    screen.queryByRole("heading", { name: /データからの判断/ }),
  ).toBeNull();
  expect(screen.getByText("積雪深", { exact: true })).toBeTruthy();
  expect(screen.getAllByText("40 cm")).toHaveLength(1);
  expect(container.querySelectorAll(".roof-visual-details p")).toHaveLength(1);
  expect(screen.getByText("判定不可")).toBeTruthy();
  expect(screen.queryByLabelText("仮の積雪深")).toBeNull();
  expect(screen.queryByRole("button", { name: /センサー配置/ })).toBeNull();
  expect(screen.queryByRole("group", { name: "3Dの表示内容" })).toBeNull();
  expect(screen.queryByLabelText("無積雪時の基準距離（cm）")).toBeNull();
  expect(screen.queryByRole("link", { name: "積雪深の設定" })).toBeNull();
  await waitFor(() => expect(fake.view).toHaveBeenCalledWith(40));
  expect(container.querySelector(".roof-model-skeleton")).toBeNull();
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
  expect(screen.getAllByText("30 cm")).toHaveLength(1);
  expect(fake.view).toHaveBeenLastCalledWith(30);
  expect(screen.queryByRole("button", { name: "左へ回転" })).toBeNull();
  expect(screen.queryByRole("button", { name: "右へ回転" })).toBeNull();
  for (const [title, action] of [
    ["拡大", "closer"],
    ["縮小", "farther"],
    ["視点を戻す", "reset"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: title }));
    expect(fake.camera).toHaveBeenLastCalledWith(action);
  }
  const onSnowError = fake.mountRoofScene.mock.calls[0][1];
  act(() => onSnowError(true));
  expect(screen.getByText(/積雪の描画を読み込めません/)).toBeTruthy();
  const onUnavailable = fake.mountRoofScene.mock.calls[0][2];
  act(() => onUnavailable());
  expect(screen.getByText(/この環境では3D表示を利用できません/)).toBeTruthy();
  unmount();
  expect(fake.dispose).toHaveBeenCalledOnce();
});

test("the focused 3D model leaves browser shortcuts alone and handles camera keys", async () => {
  vi.stubGlobal("WebGL2RenderingContext", class {});
  render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  await waitFor(() => expect(fake.view).toHaveBeenCalled());
  const viewport = screen.getByRole("group", { name: /家の3Dモデル/ });
  viewport.focus();
  expect(document.activeElement).toBe(viewport);

  for (const shortcut of [
    { key: "=", ctrlKey: true },
    { key: "-", metaKey: true },
    { key: "ArrowLeft", altKey: true },
    { key: "Home", ctrlKey: true },
    { key: "+", ctrlKey: true, shiftKey: true },
    { key: "Escape" },
  ]) {
    const event = createEvent.keyDown(viewport, shortcut);
    fireEvent(viewport, event);
    expect(event.defaultPrevented).toBe(false);
  }
  fireEvent.keyDown(viewport.querySelector(".roof-canvas")!, {
    key: "ArrowUp",
  });
  expect(fake.camera).not.toHaveBeenCalled();

  for (const [key, action, shiftKey = false] of [
    ["ArrowLeft", "left"],
    ["ArrowRight", "right"],
    ["ArrowUp", "up"],
    ["ArrowDown", "down"],
    ["+", "closer"],
    ["+", "closer", true],
    ["=", "closer"],
    ["-", "farther"],
    ["Home", "reset"],
  ] as const) {
    const event = createEvent.keyDown(viewport, { key, shiftKey });
    fireEvent(viewport, event);
    expect(event.defaultPrevented).toBe(true);
    expect(fake.camera).toHaveBeenCalledExactlyOnceWith(action);
    fake.camera.mockClear();
  }
});

test("missing WebGL retains the measured depth status", async () => {
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  render(<RoofVisual source="simulation" data={null} disconnected={true} />);
  expect(
    await screen.findByText(/この環境では3D表示を利用できません/),
  ).toBeTruthy();
  expect(
    screen.queryByRole("heading", { name: /データからの判断/ }),
  ).toBeNull();
  expect(screen.getAllByText(/^(未取得|未校正)$/).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "拡大" })).toHaveProperty(
    "disabled",
    true,
  );
  const viewport = screen.getByRole("group", { name: /家の3Dモデル/ });
  const event = createEvent.keyDown(viewport, { key: "ArrowLeft" });
  fireEvent(viewport, event);
  expect(event.defaultPrevented).toBe(false);
  expect(fake.camera).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /センサー配置/ })).toBeNull();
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

test("stored calibration is source-specific and depth reflects new observations or removal", async () => {
  fixedClock();
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const { rerender, unmount } = render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  await waitFor(() => expect(fake.view).toHaveBeenCalledWith(null));
  act(() => {
    storeRoofCalibration("simulation", {
      ...calibration,
      calibratedAt: new Date().toISOString(),
    });
  });
  expect(screen.getAllByText("計測待ち")).toHaveLength(1);
  expect(screen.getByText("設定後の計測から反映します。")).toBeTruthy();
  expect(fake.view).toHaveBeenLastCalledWith(null);
  const observation = {
    ...fixture,
    latest: { ...fixture.latest!, observed_at: "2026-12-21T00:03:06.000Z" },
  };
  vi.setSystemTime(new Date("2026-12-21T00:03:07.000Z"));
  rerender(
    <RoofVisual source="simulation" data={observation} disconnected={false} />,
  );
  expect(screen.getAllByText("40 cm")).toHaveLength(1);
  expect(fake.view).toHaveBeenLastCalledWith(40);
  rerender(
    <RoofVisual source="simulation" data={observation} disconnected={true} />,
  );
  expect(fake.view).toHaveBeenLastCalledWith(null);
  unmount();
  const measured = render(
    <RoofVisual
      source="measured"
      data={emptyDashboard("measured")}
      disconnected={false}
    />,
  );
  expect(screen.getByText("未校正")).toBeTruthy();
  expect(
    screen.queryByRole("heading", { name: /データからの判断/ }),
  ).toBeNull();
  measured.unmount();
  render(
    <RoofVisual source="simulation" data={observation} disconnected={false} />,
  );
  expect(screen.getByText("40 cm")).toBeTruthy();
  act(() => storeRoofCalibration("simulation", null));
  expect(screen.getAllByText("未校正")).toHaveLength(1);
});

test("invalid stored calibration and blocked browser storage cannot produce a depth", async () => {
  fixedClock();
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  const key = "yukimiru:snow-depth:v1:roof-01:simulation";
  localStorage.setItem(key, "{");
  render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  expect(screen.getAllByText("未校正")).toHaveLength(1);
  act(() => {
    localStorage.setItem(
      key,
      JSON.stringify({ ...calibration, source: "measured" }),
    );
    window.dispatchEvent(new Event("storage"));
  });
  expect(screen.getAllByText("未校正")).toHaveLength(1);
  const get = vi
    .spyOn(Storage.prototype, "getItem")
    .mockImplementationOnce(() => {
      throw new Error("blocked");
    });
  act(() => window.dispatchEvent(new Event("storage")));
  get.mockRestore();
  expect(screen.getAllByText("未校正")).toHaveLength(1);
});

test("the view disclosure rotates repeatedly and closes on Escape or WebGL loss", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("WebGL2RenderingContext", class {});
  render(
    <RoofVisual source="simulation" data={fixture} disconnected={false} />,
  );
  const toggle = screen.getByRole("button", { name: "視点" });
  expect(toggle).toHaveProperty("disabled", true);
  await waitFor(() => expect(toggle).toHaveProperty("disabled", false));
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: /へ回転/ })).toBeNull();

  await user.click(toggle);
  const group = screen.getByRole("group", { name: "視点の回転" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.getAttribute("aria-controls")).toBe(group.id);
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "左へ回転" }),
  );
  await user.keyboard("{Enter}");
  for (const name of [
    "左へ回転",
    "右へ回転",
    "上へ回転",
    "下へ回転",
    "視点を戻す",
  ]) {
    await user.click(screen.getByRole("button", { name }));
  }
  expect(fake.camera.mock.calls).toEqual([
    ["left"],
    ["left"],
    ["right"],
    ["up"],
    ["down"],
    ["reset"],
  ]);

  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: /へ回転/ })).toBeNull();
  await user.keyboard("{Enter}");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  act(() => fake.mountRoofScene.mock.calls[0][2]());
  expect(toggle).toHaveProperty("disabled", true);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: /へ回転/ })).toBeNull();
});
