import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import SettingsPage from "../../app/settings/page";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

function setup(name: string) {
  const user = userEvent.setup();
  render(<SettingsPage />);
  const region = within(screen.getByRole("region", { name }));
  const distance = region.getByRole("spinbutton") as HTMLInputElement;
  const confirmation = region.getByRole("checkbox") as HTMLInputElement;
  const save = region.getByRole("button", { name: "保存する" });
  distance.focus();

  async function submit(value: string) {
    expect(document.activeElement).toBe(distance);
    await user.clear(distance);
    await user.keyboard(value);
    expect(region.getByRole("status").textContent).toBe("");
    await user.tab();
    expect(document.activeElement).toBe(confirmation);
    await user.keyboard("[Space]");
    await user.tab();
    expect(document.activeElement).toBe(save);
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(save);
  }

  return { user, region, distance, confirmation, submit };
}

test.each(["実測", "デモ・再生"])(
  "%s keeps keyboard focus in the same settings after saving, updating and deleting",
  async (name) => {
    const { user, region, distance, confirmation, submit } = setup(name);
    await submit("42");
    const status = region.getByRole("status");
    expect(status.textContent).toContain("設定を保存しました");
    expect(confirmation.checked).toBe(false);

    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await submit("75.5");
    expect(status.textContent).toContain("設定を保存しました");
    expect(distance.value).toBe("75.5");
    expect(confirmation.checked).toBe(false);

    await user.tab({ shift: true });
    await user.keyboard("[Space]");
    expect(status.textContent).toBe("");
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(
      region.getByRole("button", { name: "設定を削除" }),
    );
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "キャンセル" }),
    );
    await user.tab();
    await user.keyboard("{Enter}");
    expect(status.textContent).toBe("設定を削除しました。");
    expect(document.activeElement).toBe(distance);
    expect(distance.value).toBe("");
    expect(confirmation.checked).toBe(false);
    await user.tab();
    expect(document.activeElement).toBe(confirmation);
  },
);

test("storage errors keep focus on the attempted action and preserve the inputs", async () => {
  const { user, region, distance, confirmation, submit } = setup("実測");
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new Error("blocked");
  });
  await submit("42");
  expect(region.getByRole("status").textContent).toContain("保存できません");
  expect(distance.value).toBe("42");
  expect(confirmation.checked).toBe(true);

  await user.keyboard("{Enter}");
  await user.tab();
  const remove = region.getByRole("button", { name: "設定を削除" });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => {
    throw new Error("blocked");
  });
  await user.keyboard("{Enter}");
  await user.tab();
  await user.keyboard("{Enter}");
  expect(region.getByRole("status").textContent).toContain("削除できません");
  expect(document.activeElement).toBe(remove);
  expect(distance.value).toBe("42");
});

test("a deletion in another tab does not interrupt editing the other settings", async () => {
  const { user, distance, submit } = setup("実測");
  await submit("42");
  const demo = within(screen.getByRole("region", { name: "デモ・再生" }));
  const draft = demo.getByRole("spinbutton") as HTMLInputElement;
  await user.type(draft, "50");
  act(() => {
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage"));
  });
  expect(distance.value).toBe("");
  expect(document.activeElement).toBe(draft);
  expect(draft.value).toBe("50");
});
