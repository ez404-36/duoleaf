import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PanelActionsBar } from "./PanelActionsBar";
import type { PanelActions } from "./PanelActionsBar";

function makeActions(over?: Partial<PanelActions>): PanelActions {
  return {
    onBack: vi.fn(),
    onForward: vi.fn(),
    canGoBack: true,
    canGoForward: true,
    onReload: vi.fn(),
    onMkdir: vi.fn(),
    onCopy: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onSearch: vi.fn(),
    hasTarget: true,
    canModify: true,
    ...over,
  };
}

describe("PanelActionsBar", () => {
  it("клики по кнопкам зовут соответствующие действия", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(<PanelActionsBar actions={actions} />);
    await user.click(screen.getByTestId("action-back"));
    await user.click(screen.getByTestId("action-forward"));
    await user.click(screen.getByTestId("action-reload"));
    await user.click(screen.getByTestId("action-mkdir"));
    await user.click(screen.getByTestId("action-search"));
    await user.click(screen.getByTestId("action-copy"));
    await user.click(screen.getByTestId("action-rename"));
    await user.click(screen.getByTestId("action-delete"));
    expect(actions.onBack).toHaveBeenCalledTimes(1);
    expect(actions.onForward).toHaveBeenCalledTimes(1);
    expect(actions.onReload).toHaveBeenCalledTimes(1);
    expect(actions.onMkdir).toHaveBeenCalledTimes(1);
    expect(actions.onSearch).toHaveBeenCalledTimes(1);
    expect(actions.onCopy).toHaveBeenCalledTimes(1);
    expect(actions.onRename).toHaveBeenCalledTimes(1);
    expect(actions.onDelete).toHaveBeenCalledTimes(1);
  });

  it("без цели copy/rename/delete отключены, mkdir доступна", () => {
    renderWithProviders(<PanelActionsBar actions={makeActions({ hasTarget: false })} />);
    expect(screen.getByTestId("action-mkdir")).toBeEnabled();
    expect(screen.getByTestId("action-copy")).toBeDisabled();
    expect(screen.getByTestId("action-rename")).toBeDisabled();
    expect(screen.getByTestId("action-delete")).toBeDisabled();
  });

  it("без права записи rename/delete отключены, copy и прочие — нет", () => {
    // Копирование не пишет в исходную директорию, поэтому правами на неё не
    // гейтится; mkdir/search/back/forward к целям вообще не относятся.
    renderWithProviders(
      <PanelActionsBar actions={makeActions({ hasTarget: true, canModify: false })} />,
    );
    expect(screen.getByTestId("action-rename")).toBeDisabled();
    expect(screen.getByTestId("action-delete")).toBeDisabled();
    expect(screen.getByTestId("action-copy")).toBeEnabled();
    expect(screen.getByTestId("action-mkdir")).toBeEnabled();
    expect(screen.getByTestId("action-search")).toBeEnabled();
    expect(screen.getByTestId("action-reload")).toBeEnabled();
    expect(screen.getByTestId("action-back")).toBeEnabled();
    expect(screen.getByTestId("action-forward")).toBeEnabled();
  });

  it("без права записи клик по rename/delete не вызывает действие", async () => {
    const user = userEvent.setup();
    const actions = makeActions({ canModify: false });
    renderWithProviders(<PanelActionsBar actions={actions} />);
    await user.click(screen.getByTestId("action-rename"));
    await user.click(screen.getByTestId("action-delete"));
    expect(actions.onRename).not.toHaveBeenCalled();
    expect(actions.onDelete).not.toHaveBeenCalled();
  });

  it("canModify=true с целью оставляет rename/delete активными", () => {
    renderWithProviders(
      <PanelActionsBar actions={makeActions({ hasTarget: true, canModify: true })} />,
    );
    expect(screen.getByTestId("action-rename")).toBeEnabled();
    expect(screen.getByTestId("action-delete")).toBeEnabled();
  });

  it("без Move-кнопки в тулбаре (перемещение — через F6/контекстное меню)", () => {
    renderWithProviders(<PanelActionsBar actions={makeActions()} />);
    expect(screen.queryByTestId("action-move")).not.toBeInTheDocument();
  });

  it("canGoBack=false отключает «Назад», canGoForward=false отключает «Вперёд»", () => {
    renderWithProviders(
      <PanelActionsBar actions={makeActions({ canGoBack: false, canGoForward: false })} />,
    );
    expect(screen.getByTestId("action-back")).toBeDisabled();
    expect(screen.getByTestId("action-forward")).toBeDisabled();
  });

  it("кнопки имеют доступные метки", () => {
    renderWithProviders(<PanelActionsBar actions={makeActions()} />);
    expect(screen.getByTestId("action-back")).toHaveAccessibleName("Назад");
    expect(screen.getByTestId("action-forward")).toHaveAccessibleName("Вперёд");
    expect(screen.getByTestId("action-reload")).toHaveAccessibleName("Обновить");
    expect(screen.getByTestId("action-mkdir")).toHaveAccessibleName("Новая папка");
    expect(screen.getByTestId("action-search")).toHaveAccessibleName("Поиск в этой папке");
    expect(screen.getByTestId("action-rename")).toHaveAccessibleName("Переименовать");
    expect(screen.getByTestId("action-delete")).toHaveAccessibleName("Удалить безвозвратно");
  });

  it("наведение на кнопку показывает кастомный тултип с пояснением", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PanelActionsBar actions={makeActions()} />);
    await user.hover(screen.getByTestId("action-mkdir"));
    expect(await screen.findByTestId("tooltip")).toHaveTextContent("Новая папка");
  });
});
