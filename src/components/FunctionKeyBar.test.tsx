import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FunctionKeyBar } from "./FunctionKeyBar";
import type { FunctionKeyActions } from "./FunctionKeyBar";

function makeActions(over?: Partial<FunctionKeyActions>): FunctionKeyActions {
  return {
    onView: vi.fn(),
    onCopy: vi.fn(),
    onMove: vi.fn(),
    onMkdir: vi.fn(),
    onDelete: vi.fn(),
    hasTarget: true,
    ...over,
  };
}

describe("FunctionKeyBar", () => {
  it("рендерит ровно 5 кнопок F3/F5/F6/F7/F8 (без F4)", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />);
    expect(screen.getByTestId("fkey-view")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-copy")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-move")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-mkdir")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-delete")).toBeInTheDocument();
    // F4 (редактор) отсутствует.
    expect(screen.queryByTestId("fkey-edit")).not.toBeInTheDocument();
    expect(screen.getByTestId("function-key-bar").querySelectorAll("button")).toHaveLength(5);
  });

  it("клик по каждой кнопке зовёт соответствующее действие", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(<FunctionKeyBar actions={actions} />);
    await user.click(screen.getByTestId("fkey-view"));
    await user.click(screen.getByTestId("fkey-copy"));
    await user.click(screen.getByTestId("fkey-move"));
    await user.click(screen.getByTestId("fkey-mkdir"));
    await user.click(screen.getByTestId("fkey-delete"));
    expect(actions.onView).toHaveBeenCalledTimes(1);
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

  it("подпись локализуется в EN, клавиша (badge) остаётся статичной", () => {
    renderWithProviders(<FunctionKeyBar actions={makeActions()} />, { locale: "en" });
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("F5 — Copy");
    expect(screen.getByTestId("fkey-delete")).toHaveAccessibleName("F8 — Delete");
    expect(screen.getByTestId("fkey-view")).toHaveTextContent("F3");
  });
});
