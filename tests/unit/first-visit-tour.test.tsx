import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TutorialProvider } from "../../app/first-visit-tour";
import { SiteHeader } from "../../app/site-header";

const key = "yukimiru-first-visit-tour-v1";
const tour = () => within(screen.getByRole("region", { name: "ガイドツアー" }));
const target = (name: string) =>
  within(screen.getByRole("dialog")).getByRole("link", { name });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderApp() {
  return render(
    <TutorialProvider>
      <SiteHeader page="dashboard" />
      <main id="main" tabIndex={-1}>
        ホーム
      </main>
    </TutorialProvider>,
  );
}

test("guides the user through the navigation and restores focus after completion", async () => {
  const { unmount } = renderApp();
  await screen.findByRole("region", { name: "ガイドツアー" });
  expect(document.activeElement).toBe(target("概要"));
  expect(localStorage.getItem(key)).toBe("1");
  expect(tour().getByRole("button", { name: "戻る" })).toHaveProperty(
    "disabled",
    true,
  );
  fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(
    tour().getByRole("button", { name: "次へ" }),
  );
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  expect(document.activeElement).toBe(target("概要"));
  fireEvent.click(tour().getByRole("button", { name: "次へ" }));
  expect(document.activeElement).toBe(target("履歴"));
  expect(
    within(screen.getByRole("dialog")).queryByRole("link", { name: "概要" }),
  ).toBeNull();
  fireEvent.click(tour().getByRole("button", { name: "戻る" }));
  fireEvent.click(tour().getByRole("button", { name: "次へ" }));
  fireEvent.click(tour().getByRole("button", { name: "次へ" }));
  expect(document.activeElement).toBe(target("設定"));
  fireEvent.click(tour().getByRole("button", { name: "はじめる" }));
  expect(screen.queryByRole("region", { name: "ガイドツアー" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("main"));
  unmount();

  renderApp();
  const replay = screen.getByRole("button", { name: "使い方" });
  expect(screen.queryByRole("region", { name: "ガイドツアー" })).toBeNull();
  fireEvent.click(replay);
  expect(tour().getByText("1 / 3")).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "Escape", ctrlKey: true });
  expect(tour().getByText("1 / 3")).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(document.activeElement).toBe(replay);
});

test("supports skipping and works when browser storage throws", async () => {
  const { unmount } = renderApp();
  await screen.findByRole("region", { name: "ガイドツアー" });
  fireEvent.click(tour().getByRole("button", { name: "スキップ" }));
  expect(localStorage.getItem(key)).toBe("1");
  unmount();

  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  renderApp();
  await vi.waitFor(() => expect(read).toHaveBeenCalled());
  expect(screen.queryByRole("region", { name: "ガイドツアー" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "使い方" }));
  expect(tour().getByText("1 / 3")).toBeTruthy();
});
