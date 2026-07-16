import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FileEntry } from "@/types/sftp";
import type { ViewContent } from "@/types/fsView";
import type { Bookmark } from "@/types/bookmarks";
import type { DualPanelDeps } from "./DualPanelManager";
import { DualPanelManager } from "./DualPanelManager";

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return { name, kind, size: 10, uid: 1000, gid: 1000, permissions: 0o644, atime: 0, mtime: 0 };
}

function makeDeps(overrides?: Partial<DualPanelDeps>): DualPanelDeps {
  return {
    loadDir: vi.fn(() => Promise.resolve([file("a.txt"), file("dir", "directory")])),
    viewFile: vi.fn(
      (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "содержимое" }),
    ),
    makeDir: vi.fn(() => Promise.resolve()),
    deletePath: vi.fn(() => Promise.resolve()),
    copyEntries: vi.fn(() => Promise.resolve()),
    setAttrs: vi.fn(() => Promise.resolve()),
    readLink: vi.fn(() => Promise.resolve("/target")),
    promptName: vi.fn(() => Promise.resolve("newdir")),
    confirm: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
}

async function renderReady(deps: DualPanelDeps): Promise<void> {
  render(<DualPanelManager deps={deps} initialPath="/home" />);
  await screen.findAllByTestId("panel-row-a.txt");
}

describe("DualPanelManager — onError", () => {
  it("ошибка копирования (F5) репортится через onError", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const deps = makeDeps({
      copyEntries: vi.fn(() => Promise.reject(new Error("нет места"))),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F5}");
    await waitFor(() => expect(onError).toHaveBeenCalledWith("нет места"));
  });

  it("ошибка удаления (F8) репортится через onError", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const deps = makeDeps({
      confirm: vi.fn(() => Promise.resolve(true)),
      deletePath: vi.fn(() => Promise.reject(new Error("доступ запрещён"))),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F8}");
    await waitFor(() => expect(onError).toHaveBeenCalledWith("доступ запрещён"));
  });
});

describe("DualPanelManager", () => {
  it("рендерит две панели", async () => {
    await renderReady(makeDeps());
    expect(screen.getByTestId("dual-panel")).toBeInTheDocument();
    expect(screen.getAllByTestId("file-panel-local")).toHaveLength(2);
  });

  it("двойной клик по файлу открывает просмотрщик", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.dblClick(rows[0]!);
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
    expect(await screen.findByTestId("viewer-text")).toHaveTextContent("содержимое");
  });

  it("F3 открывает просмотрщик для выделенного файла", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!); // выделяем
    await user.keyboard("{F3}");
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
  });

  it("F7 создаёт директорию через prompt", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.keyboard("{F7}");
    await waitFor(() =>
      expect(deps.makeDir).toHaveBeenCalledWith({ kind: "local" }, "/home/newdir"),
    );
  });

  it("F7 отменяется при пустом имени", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ promptName: vi.fn(() => Promise.resolve(null)) });
    await renderReady(deps);
    await user.keyboard("{F7}");
    await waitFor(() => expect(deps.promptName).toHaveBeenCalled());
    expect(deps.makeDir).not.toHaveBeenCalled();
  });

  it("F8 удаляет выделенное после подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{F8}");
    await waitFor(() =>
      expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
    );
  });

  it("F8 не удаляет без подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ confirm: vi.fn(() => Promise.resolve(false)) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{F8}");
    await waitFor(() => expect(deps.confirm).toHaveBeenCalled());
    expect(deps.deletePath).not.toHaveBeenCalled();
  });

  it("F5 копирует выделенное в другую панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{F5}");
    await waitFor(() => expect(deps.copyEntries).toHaveBeenCalled());
    const call = vi.mocked(deps.copyEntries).mock.calls[0]!;
    expect(call[5]).toBe(false); // move=false
  });

  it("F6 перемещает (move=true)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{F6}");
    await waitFor(() => expect(deps.copyEntries).toHaveBeenCalled());
    const call = vi.mocked(deps.copyEntries).mock.calls[0]!;
    expect(call[5]).toBe(true);
  });

  it("F5 без цели ничего не делает", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // ничего не выделено, курсор пуст
    await user.keyboard("{F5}");
    expect(deps.copyEntries).not.toHaveBeenCalled();
  });

  it("Backspace поднимает активную панель вверх", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_s, path) =>
        Promise.resolve(path === "/home" ? [file("x")] : [file("parent-item")]),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-x");
    await user.keyboard("{Backspace}");
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith(expect.anything(), "/"),
    );
  });

  it("показывает ошибку просмотра", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ viewFile: vi.fn(() => Promise.reject(new Error("нет чтения"))) });
    await renderReady(deps);
    await user.dblClick(screen.getAllByTestId("panel-row-a.txt")[0]!);
    expect(await screen.findByRole("alert")).toHaveTextContent("нет чтения");
  });

  it("F2 перезагружает активную панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    vi.mocked(deps.loadDir).mockClear();
    await user.keyboard("{F2}");
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith(expect.anything(), "/home"));
  });

  it("использует курсор как цель, если ничего не выделено (F3)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // одиночный клик ставит курсор И выделяет; снимем выделение вторым кликом,
    // курсор останется.
    const row = screen.getAllByTestId("panel-row-a.txt")[0]!;
    await user.click(row); // select + cursor
    await user.click(row); // deselect, cursor остаётся
    await user.keyboard("{F3}");
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
  });

  it("при открытом просмотрщике горячие клавиши панели игнорируются", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.dblClick(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("file-viewer");
    vi.mocked(deps.makeDir).mockClear();
    await user.keyboard("{F7}");
    expect(deps.makeDir).not.toHaveBeenCalled();
  });

  it("активирует правую панель по клику", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const rightRows = screen.getAllByTestId("panel-row-a.txt");
    // Кликаем по строке во второй (правой) панели — активируем её и выделяем.
    await user.click(rightRows[1]!);
    await user.keyboard("{F8}");
    // Удаление идёт в правой панели (та же source local), подтверждение вызвано.
    await waitFor(() => expect(deps.deletePath).toHaveBeenCalled());
  });

  it("F6 move перезагружает обе панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    vi.mocked(deps.loadDir).mockClear();
    await user.keyboard("{F6}");
    // move → reload other + active (>=2 вызова loadDir).
    await waitFor(() => expect(vi.mocked(deps.loadDir).mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("копирует директорию (передаёт directory-запись)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.keyboard("{F5}");
    await waitFor(() => expect(deps.copyEntries).toHaveBeenCalled());
    const call = vi.mocked(deps.copyEntries).mock.calls[0]!;
    const entries = call[4];
    expect(entries[0]!.kind).toBe("directory");
  });

  it("Alt+Enter открывает диалог свойств", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{Alt>}{Enter}{/Alt}");
    expect(await screen.findByTestId("properties-dialog")).toBeInTheDocument();
  });

  it("применение свойств вызывает setAttrs", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{Alt>}{Enter}{/Alt}");
    await screen.findByTestId("properties-dialog");
    // Меняем право → включаем группе write (10 → 010).
    await user.click(screen.getByTestId("perm-group-write"));
    await user.click(screen.getByTestId("apply-button"));
    await waitFor(() => expect(deps.setAttrs).toHaveBeenCalled());
  });

  it("для симлинка читает цель через readLink", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn(() => Promise.resolve([file("lnk", "symlink")])),
      readLink: vi.fn(() => Promise.resolve("/points/here")),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-lnk");
    await user.click(screen.getAllByTestId("panel-row-lnk")[0]!);
    await user.keyboard("{Alt>}{Enter}{/Alt}");
    await screen.findByTestId("properties-dialog");
    await waitFor(() => expect(deps.readLink).toHaveBeenCalled());
    expect(screen.getByTestId("symlink-target")).toHaveTextContent("/points/here");
  });

  it("Alt+Enter без цели ничего не открывает", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.keyboard("{Alt>}{Enter}{/Alt}");
    expect(screen.queryByTestId("properties-dialog")).not.toBeInTheDocument();
  });

  it("клик по совместимой закладке навигирует активную панель", async () => {
    const user = userEvent.setup();
    const bookmark: Bookmark = { id: "b1", name: "log", kind: "local", path: "/var/log" };
    // BookmarksBar использует дефолтные deps → вызывает invoke("bookmarks_list").
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "bookmarks_list" ? [bookmark] : undefined),
    );
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findByTestId("bookmark-b1");
    await user.click(screen.getByRole("button", { name: "Открыть /var/log" }));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/var/log"),
    );
  });

  it("Alt+F5 открывает диалог создания архива для выделенного", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!); // выделяем/ставим курсор
    await user.keyboard("{Alt>}{F5}{/Alt}");
    const dialog = await screen.findByTestId("archive-dialog");
    expect(dialog).toHaveTextContent("Создать архив");
  });

  it("Alt+F9 открывает диалог распаковки для выделенного файла", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{Alt>}{F9}{/Alt}");
    const dialog = await screen.findByTestId("archive-dialog");
    expect(dialog).toHaveTextContent("Распаковать архив");
  });

  it("Alt+F5 без выделения не открывает диалог", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    await user.keyboard("{Alt>}{F5}{/Alt}");
    expect(screen.queryByTestId("archive-dialog")).not.toBeInTheDocument();
  });

  it("завершение создания архива перезагружает панель и закрывает диалог", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    await user.keyboard("{Alt>}{F5}{/Alt}");
    await screen.findByTestId("archive-dialog");
    // Имя по умолчанию archive.zip — сразу создаём (default deps дергают invoke,
    // который замокан глобально на undefined → успех).
    await user.click(screen.getByTestId("archive-run"));
    await waitFor(() =>
      expect(screen.queryByTestId("archive-dialog")).not.toBeInTheDocument(),
    );
    // Панель перезагружается после успешной архивации.
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalled());
  });

  it("клик по результату поиска навигирует в директорию найденного файла", async () => {
    const user = userEvent.setup();
    // Мокаем listen так, чтобы захватить обработчик search://hit по имени
    // события; id генерируется сервисом — эмитим на тот же id из invoke.
    const listeners: Record<string, (e: { payload: unknown }) => void> = {};
    vi.mocked(listen).mockImplementation(((event: string, handler: (e: { payload: unknown }) => void) => {
      listeners[event] = handler;
      return Promise.resolve(() => {});
    }) as unknown as typeof listen);
    let searchId = "";
    vi.mocked(invoke).mockImplementation((cmd: string, args?: unknown) => {
      if (cmd === "bookmarks_list") {
        return Promise.resolve([]);
      }
      if (cmd === "search_start") {
        searchId = (args as { id: string }).id;
      }
      return Promise.resolve(undefined);
    });

    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    await user.keyboard("{Alt>}{F7}{/Alt}");
    await screen.findByTestId("search-dialog");
    await user.click(screen.getByTestId("search-run"));
    await waitFor(() => expect(searchId).not.toBe(""));

    // Эмулируем батч результата на сгенерированный id.
    listeners["search://hit"]?.({
      payload: { id: searchId, hits: [{ path: "/deep/found.txt", name: "found.txt", isDir: false }] },
    });
    const hitButton = await screen.findByTestId("search-hit-found.txt");
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    await user.click(hitButton);
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/deep"),
    );
  });

  it("Alt+F7 открывает диалог поиска", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    await user.keyboard("{Alt>}{F7}{/Alt}");
    expect(await screen.findByTestId("search-dialog")).toBeInTheDocument();
    // Escape закрывает.
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("search-dialog")).not.toBeInTheDocument(),
    );
  });

  it("клик по remote-закладке при local-панели не навигирует", async () => {
    const user = userEvent.setup();
    const bookmark: Bookmark = {
      id: "b2",
      name: "srv",
      kind: "remote",
      path: "/srv",
      alias: "web",
    };
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "bookmarks_list" ? [bookmark] : undefined),
    );
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findByTestId("bookmark-b2");
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    await user.click(screen.getByRole("button", { name: "Открыть /srv" }));
    // Источник панели — local, закладка remote → навигации нет.
    expect(deps.loadDir).not.toHaveBeenCalledWith(
      { kind: "remote", alias: "web" },
      "/srv",
    );
  });
});
