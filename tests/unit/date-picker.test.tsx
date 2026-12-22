import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DatePicker } from "../../app/history/date-picker";
import { formatHistoryDate } from "../../lib/history";

afterEach(cleanup);

function Example({
  initialDate = "2026-12-21",
  selected = "",
}: {
  initialDate?: string;
  selected?: string;
}) {
  const [value, setValue] = useState(selected);
  return (
    <>
      <DatePicker
        label="開始日"
        initialDate={initialDate}
        value={value}
        onChange={setValue}
      />
      <button type="button">カレンダーの外</button>
    </>
  );
}

test("chooses a date, formats its Japanese weekday, and clears it independently", () => {
  render(<Example />);
  const trigger = screen.getByRole("button", { name: "開始日 指定なし" });
  fireEvent.click(trigger);
  const calendar = screen.getByRole("dialog", { name: "開始日のカレンダー" });
  const monday = within(calendar).getByRole("button", {
    name: "2026年12月21日月曜日",
  });
  expect(document.activeElement).toBe(monday);
  expect(
    within(calendar)
      .getAllByRole("columnheader")
      .map((el) => el.textContent),
  ).toEqual(["日", "月", "火", "水", "木", "金", "土"]);
  fireEvent.click(monday);
  expect(trigger.textContent).toContain("2026/12/21（月）");
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  expect(
    within(screen.getByRole("dialog"))
      .getByRole("button", { name: /2026年12月21日/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "指定なし" }));
  expect(trigger.textContent).toContain("指定なし");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("navigates year boundaries and leap years with a clamped day", () => {
  render(<Example initialDate="2027-01-31" />);
  const trigger = screen.getByRole("button", { name: "開始日 指定なし" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "前の月" }));
  expect(screen.getByRole("grid", { name: "2026 / 12" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "次の月" }));
  fireEvent.click(screen.getByRole("button", { name: "次の月" }));
  const february = screen.getByRole("grid", { name: "2027 / 02" });
  const last = within(february).getByRole("button", { name: /2027年2月28日/ });
  expect(last.tabIndex).toBe(0);
  fireEvent.keyDown(last, { key: "PageDown", shiftKey: true });
  expect(screen.getByRole("grid", { name: "2028 / 02" })).toBeTruthy();
  const leap = screen.getByRole("button", { name: /2028年2月28日/ });
  expect(document.activeElement).toBe(leap);
  fireEvent.keyDown(leap, { key: "ArrowRight" });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: /2028年2月29日/ }),
  );
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test("supports all arrow keys, week ends, and month changes using the keyboard", () => {
  render(<Example />);
  const trigger = screen.getByRole("button", { name: "開始日 指定なし" });
  fireEvent.click(trigger);
  for (const [key, date] of [
    ["ArrowLeft", "12月20日"],
    ["ArrowRight", "12月21日"],
    ["ArrowUp", "12月14日"],
    ["ArrowDown", "12月21日"],
    ["End", "12月26日"],
    ["Home", "12月20日"],
    ["Home", "12月20日"],
    ["PageUp", "11月20日"],
    ["PageDown", "12月20日"],
  ]) {
    fireEvent.keyDown(document.activeElement!, { key });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: new RegExp(date) }),
    );
  }
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  expect(screen.getByRole("dialog")).toBeTruthy();
  const outside = screen.getByRole("button", { name: "カレンダーの外" });
  fireEvent.pointerDown(outside);
  act(() => outside.focus());
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.pointerUp(outside);
  fireEvent.click(outside);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(trigger);
  act(() => screen.getByRole("button", { name: "カレンダーの外" }).focus());
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("defaults to the Japanese calendar day independent of the local timezone", () => {
  expect(formatHistoryDate("2026-12-20T15:00:00Z")).toBe("2026-12-21");
  expect(formatHistoryDate("2026-12-20T14:59:59Z")).toBe("2026-12-20");
});

test("repositions the calendar on window resize", () => {
  render(
    <DatePicker
      label="終了日"
      value=""
      initialDate="2026-12-21"
      onChange={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "終了日 指定なし" }));
  const calendar = screen.getByRole("dialog");
  const trigger = screen.getByRole("button", { name: "終了日 指定なし" });
  const field = trigger.parentElement!;
  vi.spyOn(field, "getBoundingClientRect").mockReturnValue({
    x: 800,
    y: 600,
    left: 800,
    right: 980,
    top: 600,
    bottom: 670,
    width: 180,
    height: 70,
    toJSON() {},
  });
  vi.spyOn(calendar, "offsetWidth", "get").mockReturnValue(352);
  vi.spyOn(calendar, "scrollHeight", "get").mockReturnValue(300);
  fireEvent(window, new Event("resize"));
  expect(calendar.dataset.placement).toBe("above");
  expect(calendar.style.getPropertyValue("--calendar-offset")).toBe("-140px");
});
