import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PanelActionsBar } from "./PanelActionsBar";
import type { PanelActions } from "./PanelActionsBar";

function makeActions(over?: Partial<PanelActions>): PanelActions {
  return {
    onMkdir: vi.fn(),
    onCopy: vi.fn(),
    onMove: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    hasTarget: true,
    ...over,
  };
}

describe("PanelActionsBar", () => {
  it("клики по кнопкам зовут соответствующие действия", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(<PanelActionsBar actions={actions} />);
    await user.click(screen.getByTestId("action-mkdir"));
    await user.click(screen.getByTestId("action-copy"));
    await user.click(screen.getByTestId("action-move"));
    await user.click(screen.getByTestId("action-rename"));
    await user.click(screen.getByTestId("action-delete"));
    expect(actions.onMkdir).toHaveBeenCalledTimes(1);
    expect(actions.onCopy).toHaveBeenCalledTimes(1);
    expect(actions.onMove).toHaveBeenCalledTimes(1);
    expect(actions.onRename).toHaveBeenCalledTimes(1);
    expect(actions.onDelete).toHaveBeenCalledTimes(1);
  });

  it("без цели copy/move/rename/delete отключены, mkdir доступна", () => {
    renderWithProviders(<PanelActionsBar actions={makeActions({ hasTarget: false })} />);
    expect(screen.getByTestId("action-mkdir")).toBeEnabled();
    expect(screen.getByTestId("action-copy")).toBeDisabled();
    expect(screen.getByTestId("action-move")).toBeDisabled();
    expect(screen.getByTestId("action-rename")).toBeDisabled();
    expect(screen.getByTestId("action-delete")).toBeDisabled();
  });

  it("кнопки имеют доступные метки", () => {
    renderWithProviders(<PanelActionsBar actions={makeActions()} />);
    expect(screen.getByTestId("action-mkdir")).toHaveAccessibleName("Новая папка");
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
