import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { DropActionDialog } from "./DropActionDialog";
import { renderWithProviders } from "@/test/renderWithProviders";

type Props = Parameters<typeof DropActionDialog>[0];

function makeProps(over?: Partial<Props>): Props {
  return {
    filesCount: 3,
    foldersCount: 2,
    targetDir: "/home/egor/snap",
    linkAvailable: true,
    onChoose: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  };
}

describe("DropActionDialog", () => {
  it("показывает количество файлов и папок в вопросе", () => {
    renderWithProviders(<DropActionDialog {...makeProps()} />);
    expect(screen.getByTestId("drop-action-body")).toHaveTextContent(
      "Выберите вариант действия (3 файла, 2 папки)",
    );
    expect(screen.getByTestId("drop-action-target")).toHaveTextContent("В папку: /home/egor/snap");
  });

  it("показывает три действия, если ссылки доступны", () => {
    renderWithProviders(<DropActionDialog {...makeProps()} />);
    expect(screen.getByTestId("drop-action-copy")).toBeInTheDocument();
    expect(screen.getByTestId("drop-action-move")).toBeInTheDocument();
    expect(screen.getByTestId("drop-action-link")).toBeInTheDocument();
  });

  it("без доступности ссылок кнопки «Создать ссылку» нет", () => {
    renderWithProviders(<DropActionDialog {...makeProps({ linkAvailable: false })} />);
    expect(screen.queryByTestId("drop-action-link")).not.toBeInTheDocument();
  });

  it("клик по действию вызывает onChoose", () => {
    const onChoose = vi.fn();
    renderWithProviders(<DropActionDialog {...makeProps({ onChoose })} />);
    fireEvent.click(screen.getByTestId("drop-action-copy"));
    expect(onChoose).toHaveBeenCalledWith("copy");
    fireEvent.click(screen.getByTestId("drop-action-move"));
    expect(onChoose).toHaveBeenCalledWith("move");
    fireEvent.click(screen.getByTestId("drop-action-link"));
    expect(onChoose).toHaveBeenCalledWith("link");
  });


  it("крестик закрытия вызывает onCancel", () => {
    const onCancel = vi.fn();
    renderWithProviders(<DropActionDialog {...makeProps({ onCancel })} />);
    fireEvent.click(screen.getByTestId("drop-action-dialog-close"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
  it("клавиши C/M/L выбирают действие", () => {
    const onChoose = vi.fn();
    renderWithProviders(<DropActionDialog {...makeProps({ onChoose })} />);
    fireEvent.keyDown(window, { code: "KeyC" });
    expect(onChoose).toHaveBeenLastCalledWith("copy");
    fireEvent.keyDown(window, { code: "KeyM" });
    expect(onChoose).toHaveBeenLastCalledWith("move");
    fireEvent.keyDown(window, { code: "KeyL" });
    expect(onChoose).toHaveBeenLastCalledWith("link");
  });

  it("модификаторы+repeat игнорируются", () => {
    const onChoose = vi.fn();
    renderWithProviders(<DropActionDialog {...makeProps({ onChoose })} />);
    fireEvent.keyDown(window, { code: "KeyC", ctrlKey: true });
    fireEvent.keyDown(window, { code: "KeyC", repeat: true });
    expect(onChoose).not.toHaveBeenCalled();
  });
});
