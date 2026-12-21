import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import SettingsPage from "../../app/settings/page";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

function settingsFor(name: string) {
  const region = within(screen.getByRole("region", { name }));
  return {
    region,
    distance: region.getByLabelText(
      "無積雪時の基準距離（cm）",
    ) as HTMLInputElement,
    confirmation: region.getByLabelText("センサーの向きと基準距離を確認済み"),
    save: region.getByRole("button", { name: "保存する" }),
  };
}

test("renders a standalone settings page with source attribution and dashboard navigation", () => {
  render(<SettingsPage />);
  expect(screen.getByRole("heading", { level: 1, name: "設定" })).toBeTruthy();
  expect(
    screen.getByRole("heading", { level: 2, name: "積雪深の設定" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "設定" }).getAttribute("aria-current"),
  ).toBe("page");
  expect(screen.getByRole("link", { name: "概要" }).getAttribute("href")).toBe(
    "/",
  );
  const brand = screen.getByRole("link", { name: "ユキミル 概要" });
  expect(
    brand.querySelector("svg.brand-mark")?.getAttribute("aria-hidden"),
  ).toBe("true");
  expect(brand.textContent).toBe("ユキミル");
  expect(screen.getByRole("region", { name: "データの出典" }).id).toBe(
    "data-sources",
  );
  expect(
    screen.getByRole("link", { name: "Open-Meteo" }).getAttribute("href"),
  ).toBe("https://open-meteo.com/");
  expect(
    screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href"),
  ).toBe("https://creativecommons.org/licenses/by/4.0/");
});

test("saves separate source settings and deletes only the selected source", () => {
  const { unmount } = render(<SettingsPage />);
  const measured = settingsFor("実測");
  const simulation = settingsFor("デモ・再生");
  expect(measured.distance.value).toBe("");
  fireEvent.change(measured.distance, { target: { value: "42" } });
  fireEvent.click(measured.confirmation);
  fireEvent.click(measured.save);
  expect(measured.region.getByText("設定済み")).toBeTruthy();
  expect(measured.region.getByRole("status").textContent).toContain(
    "設定を保存しました",
  );
  expect(simulation.distance.value).toBe("");
  fireEvent.change(simulation.distance, { target: { value: "75.5" } });
  fireEvent.click(simulation.confirmation);
  fireEvent.click(simulation.save);
  unmount();
  render(<SettingsPage />);
  expect(settingsFor("実測").distance.value).toBe("42");
  expect(settingsFor("デモ・再生").distance.value).toBe("75.5");
  const measuredAgain = settingsFor("実測").region;
  fireEvent.click(measuredAgain.getByRole("button", { name: "設定を削除" }));
  expect(measuredAgain.getByRole("status").textContent).toBe(
    "設定を削除しました。",
  );
  expect(settingsFor("実測").distance.value).toBe("");
  expect(settingsFor("デモ・再生").distance.value).toBe("75.5");
});

test("rejects invalid calibration and reports browser storage failures", () => {
  render(<SettingsPage />);
  const measured = settingsFor("実測");
  const form = measured.save.closest("form")!;
  fireEvent.submit(form);
  expect(measured.region.getByRole("status").textContent).toBe(
    "基準距離と設置方向を確認してください。",
  );
  fireEvent.change(measured.distance, { target: { value: "42" } });
  fireEvent.click(measured.confirmation);
  const set = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementationOnce(() => {
      throw new Error("blocked");
    });
  fireEvent.submit(form);
  set.mockRestore();
  expect(measured.region.getByRole("status").textContent).toBe(
    "このブラウザーに設定を保存できませんでした。",
  );
  fireEvent.submit(form);
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementationOnce(() => {
      throw new Error("blocked");
    });
  fireEvent.click(measured.region.getByRole("button", { name: "設定を削除" }));
  remove.mockRestore();
  expect(measured.region.getByRole("status").textContent).toBe(
    "このブラウザーの設定を削除できませんでした。",
  );
  expect(settingsFor("実測").distance.value).toBe("42");
});
