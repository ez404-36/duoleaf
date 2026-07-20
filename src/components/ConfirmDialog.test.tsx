import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { ConfirmDialog } from "./ConfirmDialog";

describe("ConfirmDialog", () => {
  it("подтверждение вызывает onConfirm", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    renderWithProviders(
      <ConfirmDialog message="Удалить?" onConfirm={onConfirm} onCancel={vi.fn()} />,
    );
    await user.click(screen.getByTestId("confirm-ok"));
    expect(onConfirm).toHaveBeenCalled();
  });

  it("отмена вызывает onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(
      <ConfirmDialog message="Удалить?" onConfirm={vi.fn()} onCancel={onCancel} />,
    );
    await user.click(screen.getByTestId("confirm-cancel"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("Escape вызывает onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(
      <ConfirmDialog message="Удалить?" onConfirm={vi.fn()} onCancel={onCancel} />,
    );
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalled();
  });

  it("клик по оверлею закрывает, по диалогу — нет", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(
      <ConfirmDialog message="Удалить?" onConfirm={vi.fn()} onCancel={onCancel} />,
    );
    await user.click(screen.getByTestId("confirm-dialog"));
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("confirm-dialog").parentElement as HTMLElement);
    expect(onCancel).toHaveBeenCalled();
  });

  it("danger-вариант и кастомная метка кнопки", () => {
    renderWithProviders(
      <ConfirmDialog
        message="Удалить?"
        danger
        confirmLabel="Удалить"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId("confirm-ok")).toHaveTextContent("Удалить");
  });

  it("без secondaryLabel третья кнопка не рендерится (двухкнопочный режим)", () => {
    renderWithProviders(
      <ConfirmDialog message="Удалить?" onConfirm={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.queryByTestId("confirm-secondary")).not.toBeInTheDocument();
  });

  it("трёхкнопочный режим: secondary-кнопка зовёт onSecondary; метки кастомные", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onSecondary = vi.fn();
    const onCancel = vi.fn();
    renderWithProviders(
      <ConfirmDialog
        message="Сохранить перед закрытием?"
        confirmLabel="Да"
        secondaryLabel="Нет"
        cancelLabel="Отмена"
        onConfirm={onConfirm}
        onSecondary={onSecondary}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByTestId("confirm-ok")).toHaveTextContent("Да");
    expect(screen.getByTestId("confirm-secondary")).toHaveTextContent("Нет");
    expect(screen.getByTestId("confirm-cancel")).toHaveTextContent("Отмена");
    await user.click(screen.getByTestId("confirm-secondary"));
    expect(onSecondary).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});
