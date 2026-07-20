import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { RenamePair } from "@/lib/multiRename";
import { renderWithProviders } from "@/test/renderWithProviders";
import { MultiRenameDialog } from "./MultiRenameDialog";

function entry(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 10,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

describe("MultiRenameDialog — превью", () => {
  it("без правила превью показывает все записи без изменений, кнопка выполнить задизейблена", () => {
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a.txt"), entry("b.txt")]}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("mrt-row-a.txt")).toHaveTextContent("a.txt");
    expect(screen.getByTestId("mrt-row-b.txt")).toHaveTextContent("b.txt");
    expect(screen.getByTestId("mrt-run")).toBeDisabled();
  });

  it("ввод в поле «Найти» обновляет превью вживую", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("report_old.txt")]}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "old");
    await user.type(screen.getByTestId("mrt-replace"), "new");
    expect(screen.getByTestId("mrt-row-report_old.txt")).toHaveTextContent("report_new.txt");
    expect(screen.getByTestId("mrt-run")).not.toBeDisabled();
  });

  it("конфликт (дубликат имени) подсвечивает строки и блокирует кнопку", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a1.txt"), entry("a2.txt")]}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "\\d");
    await user.click(screen.getByTestId("mrt-use-regex"));
    expect(screen.getByTestId("mrt-conflict-a1.txt")).toBeInTheDocument();
    expect(screen.getByTestId("mrt-conflict-a2.txt")).toBeInTheDocument();
    expect(screen.getByTestId("mrt-run")).toBeDisabled();
  });

  it("невалидный regex показывает предупреждение и блокирует кнопку", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a.txt")]}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    await user.click(screen.getByTestId("mrt-use-regex"));
    await user.type(screen.getByTestId("mrt-find"), "(unclosed");
    expect(screen.getByTestId("mrt-invalid-regex")).toBeInTheDocument();
    expect(screen.getByTestId("mrt-run")).toBeDisabled();
  });
});

describe("MultiRenameDialog — выполнение", () => {
  it("выполняет переименование только для изменившихся пар и закрывается", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a.txt"), entry("b.txt")]}
        onRename={onRename}
        onClose={onClose}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "a");
    await user.type(screen.getByTestId("mrt-replace"), "x");
    await user.click(screen.getByTestId("mrt-run"));

    await waitFor(() => expect(onRename).toHaveBeenCalled());
    expect(onRename).toHaveBeenCalledWith([{ from: "a.txt", to: "x.txt" }]);
    expect(onClose).toHaveBeenCalled();
  });

  it("ошибка выполнения показывается как alert, диалог не закрывается", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn(() => Promise.reject(new Error("permission denied")));
    const onClose = vi.fn();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a.txt")]}
        onRename={onRename}
        onClose={onClose}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "a");
    await user.type(screen.getByTestId("mrt-replace"), "x");
    await user.click(screen.getByTestId("mrt-run"));

    expect(await screen.findByRole("alert")).toHaveTextContent("permission denied");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Escape закрывает диалог", async () => {
    const onClose = vi.fn();
    renderWithProviders(
      <MultiRenameDialog entries={[entry("a.txt")]} onRename={vi.fn()} onClose={onClose} />,
    );
    const user = userEvent.setup();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("MultiRenameDialog — siblingNames (конфликт с невыделенными записями)", () => {
  it("конфликт с файлом вне выделения подсвечивается и блокирует кнопку", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a.txt")]}
        siblingNames={new Set(["a.txt", "b.txt"])}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "a");
    await user.type(screen.getByTestId("mrt-replace"), "b");
    expect(screen.getByTestId("mrt-conflict-a.txt")).toBeInTheDocument();
    expect(screen.getByTestId("mrt-run")).toBeDisabled();
  });

  it("без siblingNames конфликт с невыделенным соседом не обнаруживается (кнопка активна)", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("a.txt")]}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "a");
    await user.type(screen.getByTestId("mrt-replace"), "b");
    expect(screen.queryByTestId("mrt-conflict-a.txt")).not.toBeInTheDocument();
    expect(screen.getByTestId("mrt-run")).not.toBeDisabled();
  });
});

describe("MultiRenameDialog — безопасный порядок выполнения (своп)", () => {
  it("своп двух имён передаётся onRename в безопасном порядке (через временное имя)", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn((_pairs: readonly RenamePair[]) => Promise.resolve());
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("file1.txt"), entry("file2.txt")]}
        onRename={onRename}
        onClose={vi.fn()}
      />,
    );
    // counterStart=2, counterStep=-1: file1.txt->file2.txt, file2.txt->file1.txt (своп).
    // fireEvent.change, не user.type — userEvent интерпретирует "[" как начало
    // специальной keyboard-последовательности, а не литеральный символ, и "-"
    // в числовых полях ведёт себя ненадёжно через симуляцию посимвольного ввода.
    fireEvent.change(screen.getByTestId("mrt-name-pattern"), { target: { value: "file[N]" } });
    fireEvent.change(screen.getByTestId("mrt-counter-start"), { target: { value: "2" } });
    fireEvent.change(screen.getByTestId("mrt-counter-step"), { target: { value: "-1" } });
    await user.click(screen.getByTestId("mrt-run"));

    await waitFor(() => expect(onRename).toHaveBeenCalled());
    const pairs = onRename.mock.calls[0]?.[0] ?? [];
    // Ни один шаг не должен перезаписать файл, ещё не переименованный на предыдущем шаге.
    const fs = new Set(["file1.txt", "file2.txt"]);
    for (const step of pairs) {
      expect(fs.has(step.from)).toBe(true);
      fs.delete(step.from);
      fs.add(step.to);
    }
    expect(fs).toEqual(new Set(["file1.txt", "file2.txt"]));
  });
});

describe("MultiRenameDialog — директории", () => {
  it("расширение директории не отделяется по умолчанию", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MultiRenameDialog
        entries={[entry("my.folder", "directory")]}
        onRename={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
    await user.type(screen.getByTestId("mrt-find"), "folder");
    await user.type(screen.getByTestId("mrt-replace"), "dir");
    expect(screen.getByTestId("mrt-row-my.folder")).toHaveTextContent("my.dir");
  });
});
