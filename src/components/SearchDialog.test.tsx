import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PanelSource } from "@/types/panel";
import type { SearchDirError, SearchDoneEvent, SearchHit, SearchQuery } from "@/types/search";
import type { FsErrorPayload } from "@/types/fsError";
import { FsError } from "@/types/fsError";
import type { SearchHandle, SearchHandlers } from "@/services/search";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { SearchDialogDeps } from "./SearchDialog";
import { SearchDialog } from "./SearchDialog";

const local: PanelSource = { kind: "local" };
const remote: PanelSource = { kind: "remote", alias: "web" };

function hit(name: string, isDir = false): SearchHit {
  return { path: `/root/${name}`, name, isDir };
}

/** Ошибка обхода директории с реалистичным структурным `reason`. */
function dirError(path: string, reason?: Partial<FsErrorPayload>): SearchDirError {
  return {
    path,
    reason: {
      code: "permissionDenied",
      message: "ошибка ввода-вывода: Отказано в доступе (os error 13)",
      ...reason,
    },
  };
}

/** Строит deps, захватывающие handlers для ручной эмуляции стрима. */
function makeDeps(overrides?: Partial<SearchDialogDeps>): {
  deps: SearchDialogDeps;
  emitHits: (hits: SearchHit[]) => void;
  emitDone: (done: Partial<SearchDoneEvent>) => void;
  cancel: ReturnType<typeof vi.fn>;
  lastQuery: () => SearchQuery | null;
} {
  let handlers: SearchHandlers | null = null;
  let lastQuery: SearchQuery | null = null;
  const cancel = vi.fn(() => Promise.resolve());
  const handle: SearchHandle = { cancel };
  const startSearch: SearchDialogDeps["startSearch"] = (_source, query, h) => {
    lastQuery = query;
    handlers = h;
    return Promise.resolve(handle);
  };
  const deps: SearchDialogDeps = {
    startSearch: vi.fn(startSearch),
    ...overrides,
  };
  return {
    deps,
    emitHits: (hits) =>
      act(() => {
        handlers?.onHits(hits);
      }),
    emitDone: (done) =>
      act(() => {
        handlers?.onDone({
          id: "x",
          matched: 0,
          truncated: false,
          cancelled: false,
          errors: [],
          ...done,
        });
      }),
    cancel,
    lastQuery: () => lastQuery,
  };
}

describe("SearchDialog", () => {
  it("рендерит корень и предупреждение только для remote", () => {
    const { deps } = makeDeps();
    const { rerender } = renderWithProviders(
      <SearchDialog
        source={local}
        root="/home"
        onOpenHit={vi.fn()}
        onShowProperties={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    expect(screen.getByTestId("search-dialog")).toHaveTextContent("/home");
    expect(screen.queryByTestId("search-remote-warning")).not.toBeInTheDocument();

    rerender(
      <SearchDialog
        source={remote}
        root="/srv"
        onOpenHit={vi.fn()}
        onShowProperties={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    expect(screen.getByTestId("search-remote-warning")).toBeInTheDocument();
  });

  it("запускает поиск с введённым шаблоном и опциями", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.type(screen.getByTestId("search-pattern"), "*.rs");
    await user.click(screen.getByTestId("search-case"));
    await user.click(screen.getByTestId("search-run"));

    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    const q = h.lastQuery();
    expect(q?.pattern).toBe("*.rs");
    expect(q?.caseSensitive).toBe(true);
    expect(q?.root).toBe("/home");
    expect(q?.mode).toBe("glob");
  });

  it("режим поиска по умолчанию — glob, переключение на regex меняет query.mode", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    expect(screen.getByTestId("search-mode-glob")).toBeChecked();
    expect(screen.getByTestId("search-mode-regex")).not.toBeChecked();

    await user.click(screen.getByTestId("search-mode-regex"));
    await user.type(screen.getByTestId("search-pattern"), "^lib.*\\.rs$");
    await user.click(screen.getByTestId("search-run"));

    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    expect(h.lastQuery()?.mode).toBe("regex");
  });

  it("стримит результаты батчами и показывает статус", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());

    h.emitHits([hit("a.rs"), hit("b.rs")]);
    expect(await screen.findByTestId("search-hit-a.rs")).toBeInTheDocument();
    h.emitHits([hit("c.rs")]);
    expect(await screen.findByTestId("search-hit-c.rs")).toBeInTheDocument();

    h.emitDone({ matched: 3 });
    expect(await screen.findByTestId("search-status")).toHaveTextContent("Готово: 3");
  });

  it("клик по результату выделяет запись (не открывает)", async () => {
    const user = userEvent.setup();
    const onOpenHit = vi.fn();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={onOpenHit} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitHits([hit("found.txt")]);
    const row = await screen.findByTestId("search-hit-found.txt");
    await user.click(row);
    expect(onOpenHit).not.toHaveBeenCalled();
    expect(row).toHaveAttribute("aria-selected", "true");
  });

  it("двойной клик по результату вызывает onOpenHit", async () => {
    const user = userEvent.setup();
    const onOpenHit = vi.fn();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={onOpenHit} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitHits([hit("found.txt")]);
    await user.dblClick(await screen.findByTestId("search-hit-found.txt"));
    expect(onOpenHit).toHaveBeenCalledWith(hit("found.txt"));
  });

  it("ПКМ по результату открывает меню с «Перейти» и «Свойства»", async () => {
    const onOpenHit = vi.fn();
    const onShowProperties = vi.fn();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog
        source={local}
        root="/home"
        onOpenHit={onOpenHit}
        onShowProperties={onShowProperties}
        onClose={vi.fn()}
        deps={h.deps}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitHits([hit("found.txt")]);
    const row = await screen.findByTestId("search-hit-found.txt");
    fireEvent.contextMenu(row);

    const menu = await screen.findByTestId("context-menu");
    expect(menu).toBeInTheDocument();
    expect(row).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByTestId("context-menu-open"));
    expect(onOpenHit).toHaveBeenCalledWith(hit("found.txt"));
  });

  it("пункт «Свойства» контекстного меню вызывает onShowProperties", async () => {
    const onShowProperties = vi.fn();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog
        source={local}
        root="/home"
        onOpenHit={vi.fn()}
        onShowProperties={onShowProperties}
        onClose={vi.fn()}
        deps={h.deps}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitHits([hit("found.txt")]);
    const row = await screen.findByTestId("search-hit-found.txt");
    fireEvent.contextMenu(row);

    await user.click(await screen.findByTestId("context-menu-properties"));
    expect(onShowProperties).toHaveBeenCalledWith(hit("found.txt"));
  });

  it("кнопка отмены активна во время поиска и вызывает cancel", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    expect(screen.getByTestId("search-cancel")).toBeDisabled();
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(screen.getByTestId("search-cancel")).toBeEnabled());
    await user.click(screen.getByTestId("search-cancel"));
    expect(h.cancel).toHaveBeenCalled();
  });

  it("показывает статус отмены при cancelled-завершении", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitHits([hit("part.rs")]);
    h.emitDone({ cancelled: true });
    expect(await screen.findByTestId("search-status")).toHaveTextContent("Отменено");
  });

  it("показывает ошибку запуска поиска", async () => {
    const user = userEvent.setup();
    const deps: SearchDialogDeps = {
      startSearch: vi.fn(() => Promise.reject(new Error("нет доступа"))),
    };
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    expect(await screen.findByRole("alert")).toHaveTextContent("нет доступа");
  });

  it("Escape закрывает диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { deps } = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={onClose} deps={deps} />,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("кнопка «Закрыть» закрывает диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { deps } = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={onClose} deps={deps} />,
    );
    await user.click(screen.getByTestId("search-close"));
    expect(onClose).toHaveBeenCalled();
  });

  it("показывает сводку truncated и число ошибок обхода", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({
      matched: 1000,
      truncated: true,
      errors: [dirError("/locked")],
    });
    const status = await screen.findByTestId("search-status");
    expect(status).toHaveTextContent("лимит достигнут");
    // Русская плюрализация: 1 → «ошибка», а не «ошибок».
    expect(status).toHaveTextContent("1 ошибка обхода");
  });

  it("плюрализует число ошибок обхода по правилам русского языка", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({
      errors: [dirError("/a"), dirError("/b"), dirError("/c")],
    });
    expect(await screen.findByTestId("search-status")).toHaveTextContent("3 ошибки обхода");
  });

  it("переводит число ошибок обхода в английской локали", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
      { locale: "en" },
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({ errors: [dirError("/a"), dirError("/b")] });
    expect(await screen.findByTestId("search-status")).toHaveTextContent("2 traversal errors");
  });

  it("блок ошибок обхода отсутствует, когда ошибок нет", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({ matched: 2, errors: [] });
    await screen.findByTestId("search-status");
    expect(screen.queryByTestId("search-errors-toggle")).not.toBeInTheDocument();
  });

  it("раскрывает список ошибок обхода с переводом причины, а не дампом ОС", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({
      errors: [
        dirError("/locked", {
          code: "permissionDenied",
          message: "ошибка ввода-вывода: Отказано в доступе (os error 13)",
        }),
      ],
    });

    // Список свёрнут по умолчанию: при обходе системных деревьев ошибок сотни.
    await screen.findByTestId("search-errors-toggle");
    expect(screen.queryByTestId("search-errors-list")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("search-errors-toggle"));
    const list = await screen.findByTestId("search-errors-list");
    expect(list).toHaveTextContent("/locked");
    // Регрессия: показывается перевод кода, а не текст ОС.
    expect(list).toHaveTextContent("Нет доступа");
    expect(list).not.toHaveTextContent("os error 13");
  });

  it("сворачивает список ошибок повторным нажатием", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({ errors: [dirError("/locked")] });

    const toggle = await screen.findByTestId("search-errors-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("search-errors-list")).not.toBeInTheDocument();
  });

  it("причина с кодом other показывается техническим текстом (диагностика не теряется)", async () => {
    const user = userEvent.setup();
    const h = makeDeps();
    renderWithProviders(
      <SearchDialog source={local} root="/home" onOpenHit={vi.fn()} onShowProperties={vi.fn()} onClose={vi.fn()} deps={h.deps} />,
    );
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(h.deps.startSearch).toHaveBeenCalled());
    h.emitDone({
      errors: [
        dirError("/weird", { code: "other", message: "сбой задачи листинга: panic" }),
      ],
    });
    await user.click(await screen.findByTestId("search-errors-toggle"));
    expect(await screen.findByTestId("search-errors-list")).toHaveTextContent(
      "сбой задачи листинга: panic",
    );
  });

  it("ошибка запуска показывается переводом кода с подстановкой параметра", async () => {
    const user = userEvent.setup();
    const startSearch = vi.fn(() =>
      Promise.reject(
        new FsError("sshHostNotFound", "хост не найден в инвентаре: web", { alias: "web" }),
      ),
    );
    renderWithProviders(
      <SearchDialog
        source={remote}
        root="/srv"
        onOpenHit={vi.fn()}
        onShowProperties={vi.fn()}
        onClose={vi.fn()}
        deps={{ startSearch }}
      />,
    );
    await user.click(screen.getByTestId("search-run"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Хост «web» не найден в инвентаре");
    expect(alert).not.toHaveTextContent("{alias}");
  });

  it("ошибка запуска в английской локали тоже осмысленна", async () => {
    const user = userEvent.setup();
    const startSearch = vi.fn(() =>
      Promise.reject(new FsError("searchInvalidPattern", "regex parse error: unclosed group")),
    );
    renderWithProviders(
      <SearchDialog
        source={local}
        root="/home"
        onOpenHit={vi.fn()}
        onShowProperties={vi.fn()}
        onClose={vi.fn()}
        deps={{ startSearch }}
      />,
      { locale: "en" },
    );
    await user.click(screen.getByTestId("search-run"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Invalid search pattern");
    // Защита от «ключ отсутствует в словаре и translate вернул сам ключ».
    expect(alert.textContent).not.toMatch(/^fsError\./);
  });

  it("реджект не-Error значением нормализуется и не даёт [object Object]", async () => {
    const user = userEvent.setup();
    // Tauri реджектит ЗНАЧЕНИЕМ, а не Error — реальный случай, если запуск
    // пойдёт мимо `invokeCommand`. Реджект задаётся через `mockRejectedValue`
    // (а не `Promise.reject` литералом), чтобы не спорить с правилом
    // `prefer-promise-reject-errors`: проверяется поведение диалога, а не стиль.
    const startSearch: SearchDialogDeps["startSearch"] = vi
      .fn()
      .mockRejectedValue({
        code: "sshHostNotFound",
        params: { alias: "db" },
        message: "хост не найден в инвентаре: db",
      });
    renderWithProviders(
      <SearchDialog
        source={remote}
        root="/srv"
        onOpenHit={vi.fn()}
        onShowProperties={vi.fn()}
        onClose={vi.fn()}
        deps={{ startSearch }}
      />,
    );
    await user.click(screen.getByTestId("search-run"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Хост «db» не найден в инвентаре");
    expect(alert).not.toHaveTextContent("[object Object]");
  });
});
