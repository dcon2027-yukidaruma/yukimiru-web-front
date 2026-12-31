import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { History } from "../../app/history/history-page";
import { mergeLiveReading } from "../../lib/dashboard";
import { fixture } from "../fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function sample(minute: number, second = 0) {
  return {
    ...fixture.latest!,
    observed_at: new Date(
      Date.UTC(2026, 11, 21, 0, minute, second),
    ).toISOString(),
  };
}

function dashboard(count: number) {
  return {
    ...fixture,
    latest: sample(count),
    history: Array.from({ length: count }, (_, i) => sample(i + 1)),
  };
}

function rows() {
  return Array.from(screen.getByRole("table").querySelectorAll("tbody tr"));
}

function times() {
  return rows().map((row) => row.querySelector("time")!.dateTime);
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

const refresh = "最新の記録を反映して先頭へ";

test("holds visible rows while scrolled and applies only the latest records at the top", () => {
  const { rerender } = render(<History data={dashboard(50)} />);
  const original = rows();
  vi.stubGlobal("scrollY", 900);
  fireEvent.scroll(window);
  rerender(<History data={dashboard(51)} />);
  rerender(<History data={dashboard(52)} />);
  const held = rows();
  original.forEach((row, i) => {
    expect(held[i]).toBe(row);
  });
  expect(screen.getByText(/自動で反映/)).toBeTruthy();
  vi.stubGlobal("scrollY", 0);
  fireEvent.scroll(window);
  expect(times().slice(0, 3)).toEqual(
    [52, 51, 50].map((minute) => sample(minute).observed_at),
  );
  expect(screen.queryByText(refresh)).toBeNull();

  vi.stubGlobal("scrollY", 900);
  fireEvent.scroll(window);
  rerender(<History data={dashboard(53)} />);
  click("次へ");
  vi.stubGlobal("scrollY", 0);
  fireEvent.scroll(window);
  expect(screen.getByText("26–50 / 52件")).toBeTruthy();
  expect(screen.queryByText(/自動で反映/)).toBeNull();
  click(refresh);
  expect(times()[0]).toBe(sample(53).observed_at);
});

test("keeps all page boundaries until the reader applies live and delayed arrivals", () => {
  const initial = dashboard(75);
  const { rerender } = render(<History data={initial} />);
  const first = times();
  click("次へ");
  const second = times();
  const originalRows = rows();

  const live = mergeLiveReading(initial, { ...fixture, latest: sample(76) });
  rerender(<History data={live} />);
  expect(times()).toEqual(second);
  const delayed = mergeLiveReading(live, {
    ...fixture,
    latest: sample(40, 30),
  });
  rerender(<History data={delayed} />);
  expect(times()).toEqual(second);
  const currentRows = rows();
  originalRows.forEach((row, i) => {
    expect(currentRows[i]).toBe(row);
  });
  expect(screen.getByText("26–50 / 75件")).toBeTruthy();

  click("次へ");
  expect([...first, ...second, ...times()]).toEqual(
    initial.history.map((entry) => entry.observed_at).reverse(),
  );
  click("前へ");
  expect(times()).toEqual(second);
  click("前へ");
  expect(times()).toEqual(first);

  click("次へ");
  click(refresh);
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "記録の一覧" }),
  );
  expect(screen.queryByText(refresh)).toBeNull();
  expect(screen.getByText("1–25 / 77件")).toBeTruthy();
  const updated = times();
  for (let page = 2; page <= 4; page++) {
    click("次へ");
    updated.push(...times());
  }
  expect(updated).toEqual(
    delayed.history.map((entry) => entry.observed_at).reverse(),
  );
});

test("the live first page reuses existing rows and an unchanged poll does not pause it", () => {
  const initial = dashboard(50);
  const { rerender } = render(<History data={initial} />);
  click("次へ");
  rerender(<History data={dashboard(50)} />);
  expect(screen.queryByText(refresh)).toBeNull();
  click("前へ");
  const originalRows = rows();
  rerender(
    <History
      data={mergeLiveReading(initial, { ...fixture, latest: sample(51) })}
    />,
  );
  expect(times()[0]).toBe(sample(51).observed_at);
  const currentRows = rows();
  originalRows.slice(0, -1).forEach((row, i) => {
    expect(currentRows[i + 1]).toBe(row);
  });
  expect(screen.queryByText(refresh)).toBeNull();
});

test("keeps page boundaries when more than 1,000 records arrive", () => {
  const initial = dashboard(1000);
  const { rerender } = render(<History data={initial} />);
  click("40ページ目");
  const oldest = times();
  const live = mergeLiveReading(
    initial,
    { ...fixture, latest: sample(1001) },
    true,
  );
  rerender(<History data={live} />);
  expect(times()).toEqual(oldest);
  expect(screen.getByText(refresh)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("状態"), { target: { value: "ok" } });
  expect(screen.queryByText(refresh)).toBeNull();
  expect(times()[0]).toBe(sample(1001).observed_at);
  click("41ページ目");
  expect(times().at(-1)).toBe(sample(1).observed_at);
});
