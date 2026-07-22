import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PathInput } from "./PathInput";

function dir(name: string): FileEntry {
  return {
    name,
    kind: "directory",
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

function setup(over?: {
  path?: string;
  listDir?: (dir: string) => Promise<FileEntry[]>;
  onNavigate?: (p: string) => void;
}) {
  const onNavigate = over?.onNavigate ?? vi.fn();
  const listDir = over?.listDir ?? (() => Promise.resolve([dir("log"), dir("lib")]));
  renderWithProviders(
    <PathInput
      path={over?.path ?? "/home"}
      listDir={listDir}
      onNavigate={onNavigate}
      idSuffix="test"
    />,
  );
  return { onNavigate };
}

describe("PathInput", () => {
  it("рендерит canonical путь как значение инпута с завершающим слэшем", () => {
    setup();
    expect(screen.getByTestId("path-input-test")).toHaveValue("/home/");
  });

  it("Enter коммитит навигацию на введённый путь", async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/etc");
    await user.keyboard("{Enter}");
    expect(onNavigate).toHaveBeenCalledWith("/etc");
  });

  it("Enter на пути, равном текущему, не навигирует (no-op)", async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup({ path: "/home" });
    const input = screen.getByTestId("path-input-test");
    await user.click(input);
    await user.keyboard("{Enter}");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("Enter коммитит навигацию без хвостового / (набранный вручную)", async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/etc/");
    await user.keyboard("{Enter}");
    expect(onNavigate).toHaveBeenCalledWith("/etc");
  });

  it("POSIX-корень отображается как / без Enter no-op ложных срабатываний", async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup({ path: "/" });
    const input = screen.getByTestId("path-input-test");
    expect(input).toHaveValue("/");
    await user.click(input);
    await user.keyboard("{Enter}");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("показывает подсказки директорий при вводе абсолютного пути", async () => {
    const user = userEvent.setup();
    setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    expect(screen.getByTestId("path-option-lib")).toBeInTheDocument();
    expect(screen.getByTestId("path-option-log")).toBeInTheDocument();
  });

  it("клик по подсказке дополняет путь завершающим /", async () => {
    const user = userEvent.setup();
    setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-option-lib")).toBeInTheDocument());
    await user.click(screen.getByTestId("path-option-lib"));
    expect(input).toHaveValue("/var/lib/");
  });

  it("ArrowDown + Enter дополняет подсвеченную подсказку", async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    await user.keyboard("{ArrowDown}"); // подсвечивает первую (lib)
    await user.keyboard("{Enter}"); // дополняет, а не навигирует
    expect(onNavigate).not.toHaveBeenCalled();
    expect(input).toHaveValue("/var/lib/");
  });

  it("ArrowUp оборачивает выделение к последней подсказке", async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    // Без активного выделения ArrowUp уходит на последний (log при [lib, log]).
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{Enter}");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(input).toHaveValue("/var/log/");
  });

  it("Escape без подсказок ревертит черновик к текущему пути и снимает фокус", async () => {
    const user = userEvent.setup();
    setup({ path: "/home", listDir: () => Promise.resolve([]) });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/typed/garbage");
    // Подсказок нет (listDir пуст) → Escape ревертит и блюрит.
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("/home/");
    expect(input).not.toHaveFocus();
  });

  it("Escape при открытых подсказках закрывает список, а не ревертит", async () => {
    const user = userEvent.setup();
    setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("path-suggest-test")).not.toBeInTheDocument(),
    );
    expect(input).toHaveValue("/var/l"); // текст сохранён
  });

  it("ошибка листинга не роняет — подсказок просто нет", async () => {
    const user = userEvent.setup();
    setup({ listDir: () => Promise.reject(new Error("EACCES")) });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/root/x");
    // Даём дебаунсу+промису отработать; список не должен появиться.
    await new Promise((r) => setTimeout(r, 250));
    expect(screen.queryByTestId("path-suggest-test")).not.toBeInTheDocument();
  });
});
