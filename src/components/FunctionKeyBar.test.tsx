import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { DEFAULT_KEYMAP } from "@/lib/keymap";
import { FunctionKeyBar } from "./FunctionKeyBar";
import type { FunctionKeyActions } from "./FunctionKeyBar";

function makeActions(over?: Partial<FunctionKeyActions>): FunctionKeyActions {
  return {
    onView: vi.fn(),
    onEdit: vi.fn(),
    onCopy: vi.fn(),
    onMove: vi.fn(),
    onMkdir: vi.fn(),
    onDelete: vi.fn(),
    hasTarget: true,
    ...over,
  };
}

describe("FunctionKeyBar", () => {
  it("рендерит ровно 6 кнопок F3/F4/F5/F6/F7/F8 (F4 — редактор)", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />);
    expect(screen.getByTestId("fkey-view")).toBeInTheDocument();
    // F4 (редактор) добавлен — см. фичу «встроенный текстовый редактор F4».
    expect(screen.getByTestId("fkey-edit")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-copy")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-move")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-mkdir")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-delete")).toBeInTheDocument();
    expect(screen.getByTestId("function-key-bar").querySelectorAll("button")).toHaveLength(6);
  });

  it("клик по каждой кнопке зовёт соответствующее действие", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(<FunctionKeyBar actions={actions} />);
    await user.click(screen.getByTestId("fkey-view"));
    await user.click(screen.getByTestId("fkey-edit"));
    await user.click(screen.getByTestId("fkey-copy"));
    await user.click(screen.getByTestId("fkey-move"));
    await user.click(screen.getByTestId("fkey-mkdir"));
    await user.click(screen.getByTestId("fkey-delete"));
    expect(actions.onView).toHaveBeenCalledTimes(1);
    expect(actions.onEdit).toHaveBeenCalledTimes(1);
    expect(actions.onCopy).toHaveBeenCalledTimes(1);
    expect(actions.onMove).toHaveBeenCalledTimes(1);
    expect(actions.onMkdir).toHaveBeenCalledTimes(1);
    expect(actions.onDelete).toHaveBeenCalledTimes(1);
  });

  it("без цели view/copy/move/delete отключены, mkdir доступна", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions({ hasTarget: false })} />);
    expect(screen.getByTestId("fkey-view")).toBeDisabled();
    expect(screen.getByTestId("fkey-copy")).toBeDisabled();
    expect(screen.getByTestId("fkey-move")).toBeDisabled();
    expect(screen.getByTestId("fkey-delete")).toBeDisabled();
    expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
  });

  it("mkdir работает даже без цели", async () => {
    const user = userEvent.setup();
    const actions = makeActions({ hasTarget: false });
    renderWithProviders(<FunctionKeyBar actions={actions} />);
    await user.click(screen.getByTestId("fkey-mkdir"));
    expect(actions.onMkdir).toHaveBeenCalledTimes(1);
  });

  it("с целью действия, требующие цель, включены", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions({ hasTarget: true })} />);
    expect(screen.getByTestId("fkey-view")).toBeEnabled();
    expect(screen.getByTestId("fkey-copy")).toBeEnabled();
    expect(screen.getByTestId("fkey-move")).toBeEnabled();
    expect(screen.getByTestId("fkey-delete")).toBeEnabled();
  });

  it("клик по disabled-кнопке (без цели) не зовёт действие", async () => {
    const user = userEvent.setup();
    const actions = makeActions({ hasTarget: false });
    renderWithProviders(<FunctionKeyBar actions={actions} />);
    await user.click(screen.getByTestId("fkey-copy"));
    expect(actions.onCopy).not.toHaveBeenCalled();
  });

  it("метка кнопки — badge клавиши + локализованная подпись (RU)", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />, { locale: "ru" });
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("F5 — Копировать");
    expect(screen.getByTestId("fkey-mkdir")).toHaveAccessibleName("F7 — Новая папка");
    // Badge клавиши виден как текст.
    expect(screen.getByTestId("fkey-copy")).toHaveTextContent("F5");
    expect(screen.getByTestId("fkey-copy")).toHaveTextContent("Копировать");
  });

  it("подпись локализуется в EN, badge берётся из дефолтной раскладки", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />, { locale: "en" });
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("F5 — Copy");
    expect(screen.getByTestId("fkey-delete")).toHaveAccessibleName("F8 — Delete");
    expect(screen.getByTestId("fkey-view")).toHaveTextContent("F3");
  });

  it("badge отражает переназначенную комбинацию из keymap", () => {
    // copy переназначен на Ctrl+K — строка должна показывать новую клавишу,
    // а не захардкоженный F5 (суть бага «F-bar не обновляется»).
    const keymap = {
      ...DEFAULT_KEYMAP,
      copy: [{ key: "k", alt: false, shift: false, ctrl: true }],
    };
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />, { locale: "ru", keymap });
    expect(screen.getByTestId("fkey-copy")).toHaveTextContent("Ctrl+K");
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("Ctrl+K — Копировать");
    expect(screen.getByTestId("fkey-copy")).not.toHaveTextContent("F5");
    // Прочие действия не затронуты.
    expect(screen.getByTestId("fkey-move")).toHaveTextContent("F6");
  });

  it("для действия с несколькими комбинациями badge — первая назначенная", () => {
    // delete по умолчанию имеет F8 и Shift+Delete — badge показывает первую (F8).
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />, { locale: "ru" });
    expect(screen.getByTestId("fkey-delete")).toHaveTextContent("F8");
    expect(screen.getByTestId("fkey-delete")).not.toHaveTextContent("Shift+Delete");
  });

  it("отвязанное действие (нет комбинаций) показывает прочерк, кнопка кликабельна", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    // mkdir отвязан — badge = «—», но кнопка остаётся активной (клик работает).
    const keymap = { ...DEFAULT_KEYMAP, mkdir: [] };
    renderWithProviders(<FunctionKeyBar actions={actions} />, { locale: "ru", keymap });
    expect(screen.getByTestId("fkey-mkdir")).toHaveTextContent("—");
    expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
    await user.click(screen.getByTestId("fkey-mkdir"));
    expect(actions.onMkdir).toHaveBeenCalledTimes(1);
  });
});
