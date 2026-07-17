import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PromptDialog } from "./PromptDialog";

describe("PromptDialog", () => {
  it("submit возвращает обрезанное значение", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(
      <PromptDialog title="Имя" onSubmit={onSubmit} onCancel={vi.fn()} />,
    );
    await user.type(screen.getByTestId("prompt-input"), "  newdir  ");
    await user.click(screen.getByTestId("prompt-submit"));
    expect(onSubmit).toHaveBeenCalledWith("newdir");
  });

  it("Enter в поле = submit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<PromptDialog title="Имя" onSubmit={onSubmit} onCancel={vi.fn()} />);
    await user.type(screen.getByTestId("prompt-input"), "x{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("x");
  });

  it("пустое значение блокирует submit", () => {
    const onSubmit = vi.fn();
    renderWithProviders(<PromptDialog title="Имя" onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.getByTestId("prompt-submit")).toBeDisabled();
  });

  it("предзаполненное значение и submit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(
      <PromptDialog title="Имя" initialValue="preset" onSubmit={onSubmit} onCancel={vi.fn()} />,
    );
    expect(screen.getByTestId("prompt-input")).toHaveValue("preset");
    await user.click(screen.getByTestId("prompt-submit"));
    expect(onSubmit).toHaveBeenCalledWith("preset");
  });

  it("кнопка отмены вызывает onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(<PromptDialog title="Имя" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.click(screen.getByTestId("prompt-cancel"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("Escape вызывает onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(<PromptDialog title="Имя" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalled();
  });

  it("клик по оверлею закрывает, клик по диалогу — нет", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(<PromptDialog title="Имя" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.click(screen.getByTestId("prompt-dialog"));
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("prompt-dialog").parentElement as HTMLElement);
    expect(onCancel).toHaveBeenCalled();
  });
});
