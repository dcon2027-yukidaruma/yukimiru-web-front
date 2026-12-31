import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { HistoryPagination } from "../../app/history/history-pagination";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("empty and nonempty results update the same live region across loading", () => {
  const props = { page: 0, pages: 1, start: 1, end: 10, onPageChange: vi.fn() };
  const { rerender } = render(<HistoryPagination {...props} total={10} />);
  const status = screen.getByText("1–10 / 10件");
  expect(status.getAttribute("aria-live")).toBe("polite");
  expect(status.getAttribute("aria-atomic")).toBe("true");
  rerender(<HistoryPagination {...props} total={null} />);
  expect(status.textContent).toBe("");
  rerender(<HistoryPagination {...props} total={0} />);
  expect(screen.getByText("該当する記録がありません。")).toBe(status);
  rerender(<HistoryPagination {...props} total={10} />);
  expect(screen.getByText("1–10 / 10件")).toBe(status);
});

test("numbered pagination retains first, last and current page and emits page changes", () => {
  const onPageChange = vi.fn();
  const props = { pages: 12, start: 126, end: 150, total: 300, onPageChange };
  const { rerender } = render(<HistoryPagination page={5} {...props} />);
  const navigation = within(
    screen.getByRole("navigation", { name: "記録のページネーション" }),
  );
  expect(navigation.getAllByText("…")).toHaveLength(2);
  expect(navigation.getAllByRole("button")).toHaveLength(9);
  expect(
    navigation
      .getByRole("button", { name: "6ページ目" })
      .getAttribute("aria-current"),
  ).toBe("page");
  fireEvent.click(navigation.getByRole("button", { name: "12ページ目" }));
  expect(onPageChange).toHaveBeenLastCalledWith(11);
  rerender(<HistoryPagination page={11} {...props} />);
  expect(
    (navigation.getByRole("button", { name: "次へ" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(navigation.getByRole("button", { name: "前へ" }));
  expect(onPageChange).toHaveBeenLastCalledWith(10);
  rerender(<HistoryPagination page={0} {...props} />);
  expect(
    (navigation.getByRole("button", { name: "前へ" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(navigation.getByRole("button", { name: "6ページ目" })).toBeTruthy();
  fireEvent.click(navigation.getByRole("button", { name: "次へ" }));
  expect(onPageChange).toHaveBeenLastCalledWith(1);
});

test("viewport changes compact the page numbers while keeping the selected page", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  render(
    <HistoryPagination
      page={5}
      pages={12}
      start={126}
      end={150}
      total={300}
      onPageChange={vi.fn()}
    />,
  );
  const navigation = within(
    screen.getByRole("navigation", { name: "記録のページネーション" }),
  );
  expect(navigation.getAllByRole("button")).toHaveLength(9);
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  expect(
    navigation
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["前へ", "1ページ目", "6ページ目", "12ページ目", "次へ"]);
  expect(
    navigation
      .getByRole("button", { name: "6ページ目" })
      .getAttribute("aria-current"),
  ).toBe("page");
});

test("a single page exposes the record range without redundant navigation", () => {
  render(
    <HistoryPagination
      page={0}
      pages={1}
      start={1}
      end={3}
      total={3}
      onPageChange={vi.fn()}
    />,
  );
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.getByText("1–3 / 3件").getAttribute("aria-live")).toBe(
    "polite",
  );
});
