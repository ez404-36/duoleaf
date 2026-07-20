import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FileEditor } from "./FileEditor";
import type { FileEditorProps } from "./FileEditor";

function makeProps(over?: Partial<FileEditorProps>): FileEditorProps {
  return {
    name: "note.txt",
    initialText: "исходный текст",
    onSave: vi.fn(() => Promise.resolve()),
    onClose: vi.fn(),
    confirmClose: vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("discard")),
    ...over,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("FileEditor", () => {
  it("рендерит исходный текст в textarea", () => {
    renderWithProviders(<FileEditor {...makeProps()} />);
    const textarea = screen.getByTestId("editor-textarea");
    expect(textarea).toHaveValue("исходный текст");
  });

  it("правка ставит флаг dirty и активирует кнопку сохранения", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FileEditor {...makeProps()} />);
    expect(screen.getByTestId("editor-save")).toBeDisabled();
    expect(screen.queryByTestId("editor-dirty")).not.toBeInTheDocument();

    await user.type(screen.getByTestId("editor-textarea"), "!");
    expect(screen.getByTestId("editor-dirty")).toBeInTheDocument();
    expect(screen.getByTestId("editor-save")).toBeEnabled();
  });

  it("кнопка сохранения вызывает onSave с текущим содержимым", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderWithProviders(<FileEditor {...makeProps({ onSave })} />);
    await user.type(screen.getByTestId("editor-textarea"), " добавка");
    await user.click(screen.getByTestId("editor-save"));
    expect(onSave).toHaveBeenCalledWith("исходный текст добавка");
  });

  it("Ctrl+S сохраняет", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderWithProviders(<FileEditor {...makeProps({ onSave })} />);
    const textarea = screen.getByTestId("editor-textarea");
    await user.type(textarea, "x");
    await user.keyboard("{Control>}s{/Control}");
    expect(onSave).toHaveBeenCalledWith("исходный текстx");
  });

  it("закрытие без изменений происходит сразу, без вопроса", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("discard"));
    renderWithProviders(<FileEditor {...makeProps({ onClose, confirmClose })} />);
    await user.click(screen.getByTestId("editor-close"));
    expect(confirmClose).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("закрытие с изменениями и «Нет» (discard) — закрывает без сохранения", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("discard"));
    renderWithProviders(<FileEditor {...makeProps({ onSave, onClose, confirmClose })} />);
    await user.type(screen.getByTestId("editor-textarea"), "изм");
    await user.click(screen.getByTestId("editor-close"));
    expect(confirmClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("закрытие с изменениями и «Да» (save) — сохраняет и закрывает", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("save"));
    renderWithProviders(<FileEditor {...makeProps({ onSave, onClose, confirmClose })} />);
    await user.type(screen.getByTestId("editor-textarea"), "!");
    await user.click(screen.getByTestId("editor-close"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("исходный текст!"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("«Да» (save) при ошибке сохранения НЕ закрывает (правки сохраняются)", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.reject(new Error("нет прав на запись")));
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("save"));
    renderWithProviders(<FileEditor {...makeProps({ onSave, onClose, confirmClose })} />);
    await user.type(screen.getByTestId("editor-textarea"), "!");
    await user.click(screen.getByTestId("editor-close"));
    await waitFor(() =>
      expect(screen.getByTestId("editor-error")).toHaveTextContent("нет прав на запись"),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("закрытие с изменениями и «Отмена» (cancel) — НЕ закрывает", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("cancel"));
    renderWithProviders(<FileEditor {...makeProps({ onClose, confirmClose })} />);
    await user.type(screen.getByTestId("editor-textarea"), "изм");
    await user.click(screen.getByTestId("editor-close"));
    expect(confirmClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onClose).not.toHaveBeenCalled());
  });

  it("Escape закрывает через гард (спрашивает при изменениях)", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("discard"));
    renderWithProviders(<FileEditor {...makeProps({ onClose, confirmClose })} />);
    const textarea = screen.getByTestId("editor-textarea");
    await user.type(textarea, "изм");
    await user.keyboard("{Escape}");
    expect(confirmClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("ошибка сохранения (кнопка) показывается inline, диалог не закрывается", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.reject(new Error("нет прав на запись")));
    const onClose = vi.fn();
    renderWithProviders(<FileEditor {...makeProps({ onSave, onClose })} />);
    await user.type(screen.getByTestId("editor-textarea"), "x");
    await user.click(screen.getByTestId("editor-save"));
    await waitFor(() =>
      expect(screen.getByTestId("editor-error")).toHaveTextContent("нет прав на запись"),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("клик по оверлею закрывает через гард", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirmClose = vi.fn(() => Promise.resolve<"save" | "discard" | "cancel">("discard"));
    renderWithProviders(<FileEditor {...makeProps({ onClose, confirmClose })} />);
    // Оверлей — родитель диалога (role=presentation).
    const overlay = screen.getByTestId("file-editor").parentElement!;
    await user.click(overlay);
    // Изменений нет → без вопроса, закрывается сразу.
    expect(confirmClose).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("клик внутри диалога не закрывает", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<FileEditor {...makeProps({ onClose })} />);
    await user.click(screen.getByTestId("file-editor"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
