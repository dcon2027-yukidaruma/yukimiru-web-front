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
import {
  actualDepthStatus,
  markerStatus,
  roofMarkers,
  scenarioStatus,
} from "../../lib/roof-scenario";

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
  vi.clearAllMocks();
});

test("scenario conditions and marker status retain data provenance", () => {
  expect(actualDepthStatus(fixture, false)).toBe("未校正");
  expect(actualDepthStatus(fixture, true)).toBe("未取得");
  expect(actualDepthStatus({ ...fixture, stale: true }, false)).toBe("未取得");
  expect(
    actualDepthStatus(
      {
        ...fixture,
        sensor_states: {
          ...fixture.sensor_states,
          hc_sr04: "not_connected",
          uart: "read_error",
        },
      },
      false,
    ),
  ).toBe("未取得");
  expect(
    actualDepthStatus(
      {
        ...fixture,
        sensor_states: {
          ...fixture.sensor_states,
          hc_sr04: "read_error",
          uart: "missing",
        },
      },
      false,
    ),
  ).toBe("未取得");
  expect(actualDepthStatus(emptyDashboard("measured"), false)).toBe("未取得");
  expect(scenarioStatus(59).caution).toBe(false);
  expect(scenarioStatus(60).caution).toBe(true);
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

test("snow slider, camera keyboard and sensor marker selection are explicitly schematic", async () => {
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const { unmount } = render(
    <RoofVisual source="measured" data={fixture} disconnected={false} />,
  );
  expect(
    screen.getByRole("heading", { name: "実測データからの判断" }),
  ).toBeTruthy();
  expect(screen.getByText("未校正", { exact: true })).toBeTruthy();
  expect(screen.getByText("判定不可")).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "仮想積雪（デモ）" }),
  ).toBeTruthy();
  await waitFor(() => expect(fake.view).toHaveBeenCalledWith("snow", 40, "pi"));
  fireEvent.change(screen.getByLabelText("仮の積雪深"), {
    target: { value: 90 },
  });
  expect(screen.getByText("仮想基準以上・要検討")).toBeTruthy();
  expect(fake.view).toHaveBeenLastCalledWith("snow", 90, "pi");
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
  expect(fake.view).toHaveBeenLastCalledWith("sensors", 90, "hx711_10kg");
  fireEvent.click(screen.getByRole("button", { name: "気温・湿度" }));
  expect(fake.view).toHaveBeenLastCalledWith("sensors", 90, "am2302");
  fireEvent.keyDown(screen.getByRole("button", { name: "気温・湿度" }), {
    key: "ArrowUp",
  });
  fireEvent.click(screen.getByRole("button", { name: "仮想積雪" }));
  expect(fake.view).toHaveBeenLastCalledWith("snow", 90, "am2302");
  const onSnowError = fake.mountRoofScene.mock.calls[0][2];
  act(() => onSnowError(true));
  expect(screen.getByText(/積雪の描画を読み込めません/)).toBeTruthy();
  const onUnavailable = fake.mountRoofScene.mock.calls[0][3];
  act(() => onUnavailable());
  expect(screen.getByText(/この環境では3D表示を利用できません/)).toBeTruthy();
  unmount();
  expect(fake.dispose).toHaveBeenCalledOnce();
});

test("missing WebGL retains the measured and demonstration conditions", async () => {
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  render(<RoofVisual source="simulation" data={null} disconnected={true} />);
  expect(
    await screen.findByText(/この環境では3D表示を利用できません/),
  ).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "再生データからの判断" }),
  ).toBeTruthy();
  expect(screen.getByText("未取得", { exact: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "拡大" })).toHaveProperty(
    "disabled",
    true,
  );
  fireEvent.keyDown(screen.getByRole("group", { name: /家の3Dモデル/ }), {
    key: "ArrowLeft",
  });
  fireEvent.click(screen.getByRole("button", { name: "センサー配置（参考）" }));
  expect(screen.getAllByText("未取得")).toHaveLength(2);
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
