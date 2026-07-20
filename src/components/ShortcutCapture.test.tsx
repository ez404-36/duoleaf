import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ShortcutCapture } from "./ShortcutCapture";
import type { KeyCombo } from "@/lib/keymap";

/** Диспатчит keydown на документе внутри act. */
function pressKey(init: KeyboardEventInit): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });
}

function renderCapture(onCapture: (c: KeyCombo) => void): void {
  render(
    <ShortcutCapture
      label="add"
      capturingLabel="press…"
      onCapture={onCapture}
      testId="capture"
    />,
  );
}

describe("ShortcutCapture", () => {
  it("клик включает режим захвата (aria-pressed + подпись)", async () => {
    const user = userEvent.setup();
    renderCapture(vi.fn());
    const btn = screen.getByTestId("capture");
    expect(btn).toHaveTextContent("add");
    expect(btn).toHaveAttribute("aria-pressed", "false");
    await user.click(btn);
    expect(btn).toHaveTextContent("press…");
    expect(btn).toHaveAttribute("aria-pressed", "true");
  });

  it("захватывает комбинацию с Ctrl/Alt/Shift", async () => {
    const user = userEvent.setup();
    const onCapture = vi.fn();
    renderCapture(onCapture);
    await user.click(screen.getByTestId("capture"));
    pressKey({ key: "c", ctrlKey: true });
    expect(onCapture).toHaveBeenCalledWith({ key: "c", alt: false, shift: false, ctrl: true });
    // Захват завершён — вернулись в обычное состояние.
    expect(screen.getByTestId("capture")).toHaveAttribute("aria-pressed", "false");
  });

  it("metaKey (Win/Cmd) игнорируется: Win+C → чистый C", async () => {
    const user = userEvent.setup();
    const onCapture = vi.fn();
    renderCapture(onCapture);
    await user.click(screen.getByTestId("capture"));
    // Win+C приходит с metaKey=true — флаг отбрасывается, остаётся чистый C
    // (не Ctrl+C: на Windows Win ≠ Ctrl).
    pressKey({ key: "c", metaKey: true });
    expect(onCapture).toHaveBeenCalledWith({ key: "c", alt: false, shift: false, ctrl: false });
  });

  it("Win в паре с Ctrl не добавляет лишнего: Win+Ctrl+C → Ctrl+C", async () => {
    const user = userEvent.setup();
    const onCapture = vi.fn();
    renderCapture(onCapture);
    await user.click(screen.getByTestId("capture"));
    pressKey({ key: "c", ctrlKey: true, metaKey: true });
    expect(onCapture).toHaveBeenCalledWith({ key: "c", alt: false, shift: false, ctrl: true });
  });

  it("Escape отменяет захват без вызова колбэка", async () => {
    const user = userEvent.setup();
    const onCapture = vi.fn();
    renderCapture(onCapture);
    await user.click(screen.getByTestId("capture"));
    pressKey({ key: "Escape" });
    expect(onCapture).not.toHaveBeenCalled();
    expect(screen.getByTestId("capture")).toHaveAttribute("aria-pressed", "false");
  });

  it("голый модификатор игнорируется — ждём содержательную клавишу", async () => {
    const user = userEvent.setup();
    const onCapture = vi.fn();
    renderCapture(onCapture);
    await user.click(screen.getByTestId("capture"));
    // Только Ctrl — не комбинация, захват продолжается.
    pressKey({ key: "Control", ctrlKey: true });
    expect(onCapture).not.toHaveBeenCalled();
    expect(screen.getByTestId("capture")).toHaveAttribute("aria-pressed", "true");
    // Теперь содержательная клавиша завершает захват.
    pressKey({ key: "F5", ctrlKey: true });
    expect(onCapture).toHaveBeenCalledWith({ key: "F5", alt: false, shift: false, ctrl: true });
  });

  it("повторный клик выключает режим захвата", async () => {
    const user = userEvent.setup();
    renderCapture(vi.fn());
    const btn = screen.getByTestId("capture");
    await user.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
    await user.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "false");
  });
});
