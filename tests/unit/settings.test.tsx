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
  fireEvent.click(screen.getByRole("button", { name: "削除する" }));
  expect(measuredAgain.getByRole("status").textContent).toBe(
    "設定を削除しました。",
  );
  expect(settingsFor("実測").distance.value).toBe("");
  expect(settingsFor("デモ・再生").distance.value).toBe("75.5");
});

test.each([
  ["2", /2cmを超える値を入力/],
  ["400.01", /400cm以下の値を入力/],
] as const)(
  "rejects %s cm and describes the correction on the distance field",
  (value, correction) => {
    render(<SettingsPage />);
    const { region, distance, confirmation, save } = settingsFor("実測");
    const range = /2cmを超え、400cm以下/;
    expect(region.getByRole("spinbutton", { description: range })).toBe(
      distance,
    );
    fireEvent.change(distance, { target: { value } });
    fireEvent.click(confirmation);
    expect(distance.form!.checkValidity()).toBe(false);
    fireEvent.click(save);
    expect(localStorage.length).toBe(0);
    expect(document.activeElement).toBe(distance);
    expect(distance.getAttribute("aria-invalid")).toBe("true");
    expect(region.getByRole("spinbutton", { description: correction })).toBe(
      distance,
    );
    expect(region.getByRole("alert").textContent).toMatch(correction);
    expect(confirmation.getAttribute("aria-invalid")).not.toBe("true");
    expect(
      settingsFor("デモ・再生").region.getByRole("spinbutton", {
        description: range,
      }),
    ).toBeTruthy();

    fireEvent.change(distance, { target: { value: "2.1" } });
    expect(distance.form!.checkValidity()).toBe(true);
    expect(distance.getAttribute("aria-invalid")).not.toBe("true");
    expect(region.queryByRole("alert")).toBeNull();
    expect(region.getByRole("spinbutton", { description: range })).toBe(
      distance,
    );
  },
);

test.each(["2.01", "2.1", "400"])(
  "saves %s cm only after confirmation",
  (value) => {
    const { unmount } = render(<SettingsPage />);
    const { region, distance, confirmation, save } = settingsFor("デモ・再生");
    fireEvent.change(distance, { target: { value } });
    fireEvent.click(save);
    expect(localStorage.length).toBe(0);
    expect(document.activeElement).toBe(confirmation);
    expect(distance.getAttribute("aria-invalid")).not.toBe("true");
    expect(confirmation.getAttribute("aria-invalid")).toBe("true");
    expect(
      region.getByRole("checkbox", {
        description: /鉛直下向き.*チェックを入れてください/,
      }),
    ).toBe(confirmation);
    fireEvent.click(confirmation);
    expect(region.queryByRole("alert")).toBeNull();
    expect(confirmation.getAttribute("aria-invalid")).not.toBe("true");
    expect(distance.form!.checkValidity()).toBe(true);
    fireEvent.click(save);
    unmount();
    render(<SettingsPage />);
    expect(settingsFor("デモ・再生").distance.value).toBe(value);
  },
);

test("clears validation feedback when deleting a saved calibration during editing", () => {
  render(<SettingsPage />);
  const measured = settingsFor("実測");
  fireEvent.change(measured.distance, { target: { value: "42" } });
  fireEvent.click(measured.confirmation);
  fireEvent.click(measured.save);
  const editing = settingsFor("実測");
  fireEvent.change(editing.distance, { target: { value: "2" } });
  fireEvent.click(editing.save);
  expect(editing.region.getAllByRole("alert")).toHaveLength(2);
  expect(editing.region.queryByText(/設定を保存しました/)).toBeNull();
  fireEvent.click(editing.region.getByRole("button", { name: "設定を削除" }));
  fireEvent.click(screen.getByRole("button", { name: "削除する" }));
  expect(editing.region.queryByRole("alert")).toBeNull();
  expect(settingsFor("実測").distance.validity.customError).toBe(false);
});

test("reports both missing fields and browser storage failures", () => {
  render(<SettingsPage />);
  const measured = settingsFor("実測");
  const form = measured.save.closest("form")!;
  fireEvent.submit(form);
  expect(measured.region.getAllByRole("alert")).toHaveLength(2);
  expect(
    measured.region.getByRole("spinbutton", {
      description: /基準距離を数値で入力/,
    }),
  ).toBe(measured.distance);
  fireEvent.change(measured.distance, { target: { value: "42" } });
  expect(measured.region.getByRole("alert").textContent).toContain("チェック");
  fireEvent.click(measured.confirmation);
  expect(measured.region.queryByRole("alert")).toBeNull();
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
  fireEvent.click(screen.getByRole("button", { name: "削除する" }));
  remove.mockRestore();
  expect(measured.region.getByRole("status").textContent).toBe(
    "このブラウザーの設定を削除できませんでした。",
  );
  expect(settingsFor("実測").distance.value).toBe("42");
});
