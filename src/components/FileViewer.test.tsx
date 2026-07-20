import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { ViewContent } from "@/types/fsView";
import { FileViewer } from "./FileViewer";

describe("FileViewer", () => {
  it("показывает загрузку при null-контенте", () => {
    renderWithProviders(<FileViewer name="f.txt" content={null} onClose={vi.fn()} />);
    expect(screen.getByText("Загрузка…")).toBeInTheDocument();
  });

  it("рендерит текст", () => {
    const content: ViewContent = { kind: "text", text: "hello world" };
    renderWithProviders(<FileViewer name="f.txt" content={content} onClose={vi.fn()} />);
    expect(screen.getByTestId("viewer-text")).toHaveTextContent("hello world");
  });

  it("рендерит изображение с data-URI", () => {
    const content: ViewContent = { kind: "image", base64: "AAAA", mime: "image/png" };
    renderWithProviders(<FileViewer name="p.png" content={content} onClose={vi.fn()} />);
    const img = screen.getByTestId("viewer-image");
    expect(img).toHaveAttribute("src", "data:image/png;base64,AAAA");
  });

  it("рендерит hex-превью бинарного", () => {
    const content: ViewContent = { kind: "binary", hexPreview: "00 ff 1a", size: 3 };
    renderWithProviders(<FileViewer name="f.bin" content={content} onClose={vi.fn()} />);
    expect(screen.getByTestId("viewer-hex")).toHaveTextContent("00 ff 1a");
  });

  it("показывает уведомление о превышении лимита", () => {
    const content: ViewContent = { kind: "toolarge", size: 1000, limit: 100 };
    renderWithProviders(<FileViewer name="big" content={content} onClose={vi.fn()} />);
    expect(screen.getByTestId("viewer-toolarge")).toBeInTheDocument();
  });

  it("показывает ошибку", () => {
    renderWithProviders(
      <FileViewer name="f" content={null} error="сбой чтения" onClose={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("сбой чтения");
  });

  it("закрывается по кнопке", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <FileViewer name="f" content={{ kind: "text", text: "x" }} onClose={onClose} />,
    );
    await user.click(screen.getByTestId("viewer-close"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("закрывается по клику на оверлей", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <FileViewer name="f" content={{ kind: "text", text: "x" }} onClose={onClose} />,
    );
    await user.click(screen.getByTestId("file-viewer").parentElement!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("клик по диалогу не закрывает", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <FileViewer name="f" content={{ kind: "text", text: "x" }} onClose={onClose} />,
    );
    await user.click(screen.getByTestId("file-viewer"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Escape закрывает", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <FileViewer name="f" content={{ kind: "text", text: "x" }} onClose={onClose} />,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("без onEdit кнопка «Редактировать» не показывается", () => {
    renderWithProviders(
      <FileViewer name="f" content={{ kind: "text", text: "x" }} onClose={vi.fn()} />,
    );
    expect(screen.queryByTestId("viewer-edit")).not.toBeInTheDocument();
  });

  it("с onEdit показывает кнопку «Редактировать» и вызывает колбэк", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    renderWithProviders(
      <FileViewer
        name="f"
        content={{ kind: "text", text: "x" }}
        onClose={vi.fn()}
        onEdit={onEdit}
      />,
    );
    const button = screen.getByTestId("viewer-edit");
    expect(button).toBeInTheDocument();
    await user.click(button);
    expect(onEdit).toHaveBeenCalledOnce();
  });
});
