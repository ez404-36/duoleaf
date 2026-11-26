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

  it("Tab при единственной подсказке дополняет её полностью", async () => {
    const user = userEvent.setup();
    setup({
      listDir: (d) =>
        Promise.resolve(d === "/home/Downloads" ? [] : [dir("Downloads")]),
    });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/home/Dow");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    await user.keyboard("{Tab}");
    expect(input).toHaveValue("/home/Downloads/");
    // Список пересчитывается по новой директории (детей нет → закрывается).
    await waitFor(() =>
      expect(screen.queryByTestId("path-suggest-test")).not.toBeInTheDocument(),
    );
  });

  it("Tab листает несколько подсказок по кругу, Enter коммитит подсвеченную", async () => {
    const user = userEvent.setup();
    setup({ listDir: () => Promise.resolve([dir("Downloads"), dir("Documents")]) });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/home/D");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());

    // Первый Tab: общий префикс («Do») + подсветка первой опции.
    await user.keyboard("{Tab}");
    expect(input).toHaveValue("/home/Do");
    expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument();
    expect(screen.getByTestId("path-option-Documents")).toHaveAttribute("aria-selected", "true");

    // Второй Tab: подсветка переходит на следующую опцию, черновик не меняется.
    await user.keyboard("{Tab}");
    expect(input).toHaveValue("/home/Do");
    expect(screen.getByTestId("path-option-Documents")).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId("path-option-Downloads")).toHaveAttribute("aria-selected", "true");

    // Третий Tab: циклический возврат к первой опции (wrap).
    await user.keyboard("{Tab}");
    expect(screen.getByTestId("path-option-Documents")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("path-option-Downloads")).toHaveAttribute("aria-selected", "false");

    // Enter на подсвеченной дополняет её полным именем.
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("/home/Documents/");
  });

  it("Tab на нескольких подсказках достраивает общий префикс длиннее набранного", async () => {
    const user = userEvent.setup();
    setup({
      listDir: () => Promise.resolve([dir("configuration"), dir("config.example")]),
    });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/etc/c");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    await user.keyboard("{Tab}");
    expect(input).toHaveValue("/etc/config");
    expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument();
    // Сортировка алфавитная: config.example идёт первым.
    expect(screen.getByTestId("path-option-config.example")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Shift+Tab с первой опции уходит назад по кругу — на последнюю (configuration).
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(screen.getByTestId("path-option-config.example")).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByTestId("path-option-configuration")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("Tab на подсвеченной подсказке переключает на следующую по кругу", async () => {
    const user = userEvent.setup();
    setup();
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    await user.keyboard("{ArrowDown}"); // lib
    await user.keyboard("{Tab}");
    // Подсветка перешла на log, черновик не изменился.
    expect(input).toHaveValue("/var/l");
    expect(screen.getByTestId("path-option-lib")).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId("path-option-log")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("/var/log/");
  });

  it("Tab циклит между тремя опциями с сохранением набранного черновика", async () => {
    const user = userEvent.setup();
    setup({
      listDir: () => Promise.resolve([dir("Pictures"), dir("programs"), dir("Projects")]),
    });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/home/egor/P");
    await waitFor(() => expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument());
    await user.keyboard("{Tab}"); // Pictures
    await user.keyboard("{Tab}"); // programs
    expect(screen.getByTestId("path-option-programs")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Tab}"); // Projects
    expect(screen.getByTestId("path-option-Projects")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Tab}"); // wrap → Pictures
    expect(screen.getByTestId("path-option-Pictures")).toHaveAttribute("aria-selected", "true");
    // Черновик оставался нетронутым — список не сузился до одной опции.
    expect(input).toHaveValue("/home/egor/P");
    expect(screen.getByTestId("path-suggest-test")).toBeInTheDocument();
  });

  it("Tab без подсказок не делает ничего и не уводит фокус", async () => {
    const user = userEvent.setup();
    setup({ path: "/home", listDir: () => Promise.resolve([]) });
    const input = screen.getByTestId("path-input-test");
    await user.clear(input);
    await user.type(input, "/typed/garbage");
    await user.keyboard("{Tab}");
    expect(input).toHaveValue("/typed/garbage");
    // Без подсказок Tab ведёт себя как обычный Tab (уводит фокус).
    expect(input).not.toHaveFocus();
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
