import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders as render } from "@/test/renderWithProviders";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DRAG_MIME } from "@/lib/dragPayload";
import type { FileEntry } from "@/types/sftp";
import type { ViewContent } from "@/types/fsView";
import type { PanelSource } from "@/types/panel";
import type { DuoleafLinkEvent } from "@/types/duoleafLink";
import { FsError } from "@/types/fsError";
import type { ConnectResult } from "@/services/sshInventory";
import type { DualPanelDeps } from "./DualPanelManager";
import { DualPanelManager } from "./DualPanelManager";

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 10,
    uid: 1000,
    gid: 1000,
    permissions: 0o644,
    atime: 0,
    mtime: 0,
    birthtime: 0,
  };
}

function makeDeps(overrides?: Partial<DualPanelDeps>): DualPanelDeps {
  return {
    loadDir: vi.fn(() => Promise.resolve([file("a.txt"), file("dir", "directory")])),
    viewFile: vi.fn(
      (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "содержимое" }),
    ),
    writeFile: vi.fn(() => Promise.resolve()),
    makeDir: vi.fn(() => Promise.resolve()),
    deletePath: vi.fn(() => Promise.resolve()),
    trashPath: vi.fn(() => Promise.resolve()),
    renamePath: vi.fn(() => Promise.resolve()),
    createSymlink: vi.fn(() => Promise.resolve()),
    copyEntries: vi.fn(() => Promise.resolve()),
    setAttrs: vi.fn(() => Promise.resolve()),
    readLink: vi.fn(() => Promise.resolve("/target")),
    statPath: vi.fn((_source: PanelSource, path: string) =>
      Promise.resolve(file(path.split("/").pop() ?? path)),
    ),
    promptName: vi.fn(() => Promise.resolve("newdir")),
    confirm: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
}

async function renderReady(deps: DualPanelDeps): Promise<void> {
  render(<DualPanelManager deps={deps} initialPath="/home" />);
  await screen.findAllByTestId("panel-row-a.txt");
}

type TransferHandlers = NonNullable<Parameters<DualPanelDeps["copyEntries"]>[6]>;

describe("DualPanelManager — transfer progress", () => {
  it("показывает прогресс и отменяет активную копию", async () => {
    const user = userEvent.setup();
    let handlers: TransferHandlers | undefined = undefined;
    let resolveCopy: (() => void) | null = null;
    const deps = makeDeps({
      cancelTransfer: vi.fn(() => Promise.resolve()),
      copyEntries: vi.fn(
        (
          _from: PanelSource,
          _to: PanelSource,
          _fromDir: string,
          _toDir: string,
          _entries: readonly FileEntry[],
          _move: boolean,
          transfer?: TransferHandlers,
        ) =>
          new Promise<void>((resolve) => {
            handlers = transfer;
            resolveCopy = resolve;
          }),
      ),
    });

    render(<DualPanelManager deps={deps} initialPath="/home" />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F5}");
    await waitFor(() => expect(handlers).not.toBeNull());

    act(() => {
      handlers?.onStartBatch(1, false);
      handlers?.onFileStart("copy-1", "a.txt", 1, 1, false);
      handlers?.onProgress("copy-1", 4, 10);
    });

    expect(screen.getByTestId("transfer-overlay")).toBeInTheDocument();
    expect(screen.getByTestId("transfer-title")).toHaveTextContent("Копирование");
    expect(screen.getByTestId("transfer-counter")).toHaveTextContent("Файл 1 из 1");
    expect(screen.getByTestId("transfer-name")).toHaveTextContent("a.txt");
    expect(screen.getByTestId("transfer-progress-text")).toHaveTextContent("4 Б из 10 Б");
    await user.click(screen.getByTestId("transfer-cancel"));
    expect(deps.cancelTransfer).toHaveBeenCalledWith("copy-1");

    act(() => {
      handlers?.onEnd();
      resolveCopy?.();
    });
    await waitFor(() => expect(screen.queryByTestId("transfer-overlay")).not.toBeInTheDocument());
  });
});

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

  it("Enter на директории навигирует внутрь", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_s, path) =>
        Promise.resolve(
          path === "/home/dir" ? [file("inner")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-dir")[0]!);
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith(expect.anything(), "/home/dir"));
    expect(await screen.findByTestId("panel-row-inner")).toBeInTheDocument();
  });

  it("Enter на строке «..» переходит на уровень вверх", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-..")[0]!);
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith(expect.anything(), "/"));
  });

  it("Enter на файле открывает просмотрщик (эквивалент двойного клика)", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
  });

  it("двойной клик по local-файлу открывает системное приложение по умолчанию", async () => {
    const user = userEvent.setup();
    const openFileWithDefault = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ openFileWithDefault });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.dblClick(rows[0]!);
    await waitFor(() => expect(openFileWithDefault).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt"));
    expect(deps.viewFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId("file-viewer")).not.toBeInTheDocument();
  });

  it("ошибка системного открытия репортится, встроенный просмотрщик не открывается", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const deps = makeDeps({
      openFileWithDefault: vi.fn(() => Promise.reject(new Error("нет ассоциации"))),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.dblClick(rows[0]!);
    await waitFor(() => expect(onError).toHaveBeenCalledWith("нет ассоциации"));
    expect(deps.viewFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId("file-viewer")).not.toBeInTheDocument();
  });

  it("контекстное меню открывает local-файл приложением по умолчанию", async () => {
    const user = userEvent.setup();
    const openFileWithDefault = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ openFileWithDefault });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(rows[0]!);
    await user.click(await screen.findByTestId("context-menu-open"));
    await user.click(screen.getByTestId("context-menu-openDefault"));
    await waitFor(() => expect(openFileWithDefault).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt"));
  });

  it("специальная local-запись не открывается приложением по умолчанию", async () => {
    const user = userEvent.setup();
    const openFileWithDefault = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      openFileWithDefault,
      loadDir: vi.fn(() => Promise.resolve([file("pipe", "other")])),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    const row = (await screen.findAllByTestId("panel-row-pipe"))[0]!;
    fireEvent.contextMenu(row);
    await user.click(screen.getByTestId("context-menu-open"));
    expect(screen.getByTestId("context-menu-openWith")).toBeDisabled();
    await user.dblClick(row);
    await screen.findByTestId("file-viewer");
    expect(openFileWithDefault).not.toHaveBeenCalled();
  });

  it("F3 открывает просмотрщик для выделенного файла", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!); // выделяем
    await user.keyboard("{F3}");
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
  });

  it("«Просмотр», «Редактировать», F3 и F4 отключены для неподдерживаемого формата", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn(() => Promise.resolve([file("document.pdf")])),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    const row = (await screen.findAllByTestId("panel-row-document.pdf"))[0]!;
    await user.click(row);
    expect(screen.getByTestId("fkey-view")).toBeDisabled();
    expect(screen.getByTestId("fkey-edit")).toBeDisabled();
    await user.keyboard("{F3}");
    expect(deps.viewFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId("file-viewer")).not.toBeInTheDocument();
    await user.keyboard("{F4}");
    expect(screen.queryByTestId("file-editor")).not.toBeInTheDocument();
  });

  it("F3 для local текстового файла показывает кнопку «Редактировать»", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "содержимое" }),
      ),
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F3}");
    await screen.findByTestId("file-viewer");
    expect(screen.getByTestId("viewer-edit")).toBeInTheDocument();
  });

  it("F3 для бинарного файла НЕ показывает кнопку «Редактировать»", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> =>
          Promise.resolve({ kind: "binary", hexPreview: "00 ff", size: 2 }),
      ),
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F3}");
    await screen.findByTestId("file-viewer");
    expect(screen.queryByTestId("viewer-edit")).not.toBeInTheDocument();
  });

  it("кнопка «Редактировать» в просмотрщике переключает F3 → F4 без повторного чтения", async () => {
    const user = userEvent.setup();
    const viewFile = vi.fn(
      (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "исходное" }),
    );
    const deps = makeDeps({ viewFile });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F3}");
    await screen.findByTestId("file-viewer");
    expect(viewFile).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("viewer-edit"));
    // Просмотрщик закрылся, открылся редактор с тем же содержимым.
    expect(await screen.findByTestId("file-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("file-viewer")).not.toBeInTheDocument();
    expect(screen.getByTestId("editor-textarea")).toHaveValue("исходное");
    // Повторного чтения файла не было (содержимое взято из состояния просмотрщика).
    expect(viewFile).toHaveBeenCalledTimes(1);
  });

  it("F4 открывает редактор для текстового файла с его содержимым", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "текст файла" }),
      ),
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F4}");
    expect(await screen.findByTestId("file-editor")).toBeInTheDocument();
    expect(screen.getByTestId("editor-textarea")).toHaveValue("текст файла");
  });

  it("F4 на не-текстовом файле открывает просмотрщик и репортит предупреждение", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const notify = vi.fn();
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> =>
          Promise.resolve({ kind: "binary", hexPreview: "00 ff", size: 2 }),
      ),
    });
    render(
      <DualPanelManager deps={deps} initialPath="/home" onError={onError} notify={notify} />,
    );
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F4}");
    // Открылся read-only просмотрщик, а не редактор.
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
    expect(screen.queryByTestId("file-editor")).not.toBeInTheDocument();
    // Предупреждение — warning-вариант, не ошибка.
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining("нельзя редактировать"),
        "warning",
      ),
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it("сохранение из редактора (F4) вызывает writeFile и success-toast (не ошибка)", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const notify = vi.fn();
    const writeFile = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "old" }),
      ),
      writeFile,
    });
    render(
      <DualPanelManager deps={deps} initialPath="/home" onError={onError} notify={notify} />,
    );
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F4}");
    await screen.findByTestId("file-editor");
    await user.type(screen.getByTestId("editor-textarea"), "!");
    await user.click(screen.getByTestId("editor-save"));
    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", "old!"),
    );
    // Успех — success-вариант (зелёный toast), а НЕ onError (красный).
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.stringContaining("сохранён"), "success"),
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it("закрытие редактора с изменениями показывает вопрос «Сохранить перед закрытием?»", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "old" }),
      ),
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F4}");
    await screen.findByTestId("file-editor");
    await user.type(screen.getByTestId("editor-textarea"), "!");
    await user.click(screen.getByTestId("editor-close"));
    // Появился трёхкнопочный вопрос (Да/Нет/Отмена).
    expect(await screen.findByTestId("confirm-dialog")).toHaveTextContent("Сохранить перед закрытием?");
    expect(screen.getByTestId("confirm-ok")).toHaveTextContent("Да");
    expect(screen.getByTestId("confirm-secondary")).toHaveTextContent("Нет");
  });

  it("вопрос закрытия: «Нет» закрывает редактор без сохранения", async () => {
    const user = userEvent.setup();
    const writeFile = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "old" }),
      ),
      writeFile,
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F4}");
    await screen.findByTestId("file-editor");
    await user.type(screen.getByTestId("editor-textarea"), "!");
    await user.click(screen.getByTestId("editor-close"));
    await user.click(await screen.findByTestId("confirm-secondary")); // «Нет»
    await waitFor(() => expect(screen.queryByTestId("file-editor")).not.toBeInTheDocument());
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("вопрос закрытия: «Да» сохраняет и закрывает редактор", async () => {
    const user = userEvent.setup();
    const writeFile = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      viewFile: vi.fn(
        (): Promise<ViewContent> => Promise.resolve({ kind: "text", text: "old" }),
      ),
      writeFile,
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F4}");
    await screen.findByTestId("file-editor");
    await user.type(screen.getByTestId("editor-textarea"), "!");
    await user.click(screen.getByTestId("editor-close"));
    await user.click(await screen.findByTestId("confirm-ok")); // «Да»
    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", "old!"),
    );
    await waitFor(() => expect(screen.queryByTestId("file-editor")).not.toBeInTheDocument());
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

  it("Delete перемещает выделенное в корзину после подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{Delete}");
    await waitFor(() =>
      expect(deps.trashPath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt"),
    );
    expect(deps.deletePath).not.toHaveBeenCalled();
  });

  it("Shift+Delete удаляет безвозвратно, минуя корзину", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{Shift>}{Delete}{/Shift}");
    await waitFor(() =>
      expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
    );
    expect(deps.trashPath).not.toHaveBeenCalled();
  });

  it("Delete не перемещает в корзину без подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ confirm: vi.fn(() => Promise.resolve(false)) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.keyboard("{Delete}");
    await waitFor(() => expect(deps.confirm).toHaveBeenCalled());
    expect(deps.trashPath).not.toHaveBeenCalled();
  });

  it("ошибка trashPath репортится как предупреждение о неподдерживаемой корзине", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const deps = makeDeps({
      trashPath: vi.fn(() => Promise.reject(new Error("не поддерживается"))),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{Delete}");
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(expect.stringContaining("не поддерживается")),
    );
  });

  it("Ctrl+A выделяет все записи активной панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.keyboard("{Control>}a{/Control}");
    // Обе записи левой панели выделены — F8 без явного клика должен удалить обе.
    await user.keyboard("{F8}");
    await waitFor(() => expect(deps.deletePath).toHaveBeenCalledTimes(2));
    expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false);
    expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/dir", true);
  });

  it("Ctrl+F фокусирует поле фильтра активной панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const leftFilter = screen.getByTestId("panel-filter-left");
    expect(leftFilter).not.toHaveFocus();
    await user.keyboard("{Control>}f{/Control}");
    await waitFor(() => expect(leftFilter).toHaveFocus());
  });

  it("Ctrl+F фокусирует поле фильтра правой панели, когда она активна", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // Активируем правую панель кликом, затем Ctrl+F.
    await user.click(screen.getAllByTestId("panel-row-a.txt")[1]!);
    await user.keyboard("{Control>}f{/Control}");
    await waitFor(() => expect(screen.getByTestId("panel-filter-right")).toHaveFocus());
  });

  it("Tab переключает активную панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "Tab" });
    // Активная панель теперь правая: Ctrl+F фокусирует её фильтр.
    await user.keyboard("{Control>}f{/Control}");
    await waitFor(() => expect(screen.getByTestId("panel-filter-right")).toHaveFocus());
    // Escape снимает фокус с поля фильтра — Tab снова работает глобально.
    await user.keyboard("{Escape}");
    fireEvent.keyDown(window, { key: "Tab" });
    await user.keyboard("{Control>}f{/Control}");
    await waitFor(() => expect(screen.getByTestId("panel-filter-left")).toHaveFocus());
  });

  it("Ctrl+ArrowRight/Ctrl+ArrowLeft фокусируют правую/левую панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    await user.keyboard("{Control>}f{/Control}");
    await waitFor(() => expect(screen.getByTestId("panel-filter-right")).toHaveFocus());
    // В поле фильтра Ctrl+стрелка не перехватывается (прыжок по словам) —
    // возвращаем фокус списку через Escape.
    await user.keyboard("{Escape}");
    fireEvent.keyDown(window, { key: "ArrowLeft", ctrlKey: true });
    await user.keyboard("{Control>}f{/Control}");
    await waitFor(() => expect(screen.getByTestId("panel-filter-left")).toHaveFocus());
  });

  it("Tab подсвечивает «..» в панели без выделения", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "Tab" });
    // Правая панель не имела ни выделения, ни курсора — курсор встал на «..».
    const rowUpRight = screen.getAllByTestId("panel-row-..")[1]!;
    expect(rowUpRight.className).toMatch(/cursorRow/);
    // Заливка как у строки под курсором, хотя в выделении «..» не участвует.
    expect(rowUpRight.className).toMatch(/selectedRow/);
  });

  it("Tab сохраняет курсор панели и восстанавливает заливку под курсором", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // Выделяем запись в правой панели, Tab → влево (там подсветится «..»).
    // Переключение сбрасывает выделение неактивной панели — справа остаётся
    // «голый» курсор. Tab обратно → курсор на месте и снова с заливкой.
    const rowARight = screen.getAllByTestId("panel-row-a.txt")[1]!;
    await user.click(rowARight);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getAllByTestId("panel-row-..")[0]!.className).toMatch(/cursorRow/);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(rowARight.className).toMatch(/cursorRow/);
    expect(rowARight.className).toMatch(/selectedRow/);
    expect(screen.getAllByTestId("panel-row-..")[1]!.className).not.toMatch(/cursorRow/);
  });

  it("Ctrl+стрелка на панель с «голым» курсором закрашивает объект под курсором", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // Курсор + выделение в правой панели, затем Tab: выделение правой
    // сбрасывается (неактивная), курсор остаётся — «голая» обводка.
    const rowARight = screen.getAllByTestId("panel-row-a.txt")[1]!;
    await user.click(rowARight);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(rowARight.className).toMatch(/cursorRow/);
    expect(rowARight.className).not.toMatch(/selectedRow/);
    // Ctrl+ArrowRight возвращает фокус вправо — объект под курсором закрашен.
    fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    expect(rowARight.className).toMatch(/cursorRow/);
    expect(rowARight.className).toMatch(/selectedRow/);
  });

  it("Ctrl+ArrowRight подсвечивает «..» в правой панели", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    const rowUpRight = screen.getAllByTestId("panel-row-..")[1]!;
    expect(rowUpRight.className).toMatch(/cursorRow/);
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
    const deps = makeDeps({
      loadDir: vi.fn(() =>
        Promise.resolve([
          file("a.txt"),
          file("dir", "directory"),
          file("bundle.zip"),
        ]),
      ),
    });
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-bundle.zip");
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

  it("Ctrl+M открывает диалог группового переименования для выделенного", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{Control>}m{/Control}");
    const dialog = await screen.findByTestId("multi-rename-dialog");
    expect(dialog).toHaveTextContent("Групповое переименование");
  });

  it("Ctrl+M без выделения не открывает диалог", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    await user.keyboard("{Control>}m{/Control}");
    expect(screen.queryByTestId("multi-rename-dialog")).not.toBeInTheDocument();
  });

  it("выполнение группового переименования вызывает renamePath и перезагружает панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{Control>}m{/Control}");
    await screen.findByTestId("multi-rename-dialog");
    await user.type(screen.getByTestId("mrt-find"), "a");
    await user.type(screen.getByTestId("mrt-replace"), "x");
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    await user.click(screen.getByTestId("mrt-run"));
    await waitFor(() =>
      expect(deps.renamePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", "/home/x.txt"),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("multi-rename-dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalled());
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
    // Имя по умолчанию строится от источника — сразу создаём (default deps дергают invoke,
    // который замокан глобально на undefined → успех).
    await user.click(screen.getByTestId("archive-run"));
    await waitFor(() =>
      expect(screen.queryByTestId("archive-dialog")).not.toBeInTheDocument(),
    );
    // Панель перезагружается после успешной архивации.
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalled());
  });

  it("двойной клик по результату поиска навигирует в директорию найденного файла", async () => {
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
    await user.dblClick(hitButton);
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/deep"),
    );
  });

  it("ПКМ по результату поиска и «Свойства» открывает PropertiesDialog", async () => {
    const user = userEvent.setup();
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

    listeners["search://hit"]?.({
      payload: { id: searchId, hits: [{ path: "/deep/found.txt", name: "found.txt", isDir: false }] },
    });
    const hitButton = await screen.findByTestId("search-hit-found.txt");
    fireEvent.contextMenu(hitButton);
    await user.click(await screen.findByTestId("context-menu-properties"));

    expect(await screen.findByTestId("properties-dialog")).toBeInTheDocument();
    await waitFor(() => expect(deps.statPath).toHaveBeenCalledWith({ kind: "local" }, "/deep/found.txt"));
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

});

describe("DualPanelManager — строка пути", () => {
  it("Enter в строке пути навигирует активную панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    const input = screen.getByTestId("path-input-left");
    await user.clear(input);
    await user.type(input, "/etc");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/etc"));
  });

  it("Backspace в строке пути не триггерит навигацию вверх (шорткат подавлен)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home/egor" />);
    await screen.findAllByTestId("panel-row-a.txt");
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    const input = screen.getByTestId("path-input-left");
    await user.click(input);
    await user.keyboard("{Backspace}");
    // navigateUp загрузил бы родителя "/home" — этого быть не должно.
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "local" }, "/home");
  });

  it("подсказки строятся через loadDir набранной директории", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn(() =>
        Promise.resolve([file("logs", "directory"), file("lib", "directory"), file("x.txt")]),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-logs");
    const input = screen.getByTestId("path-input-left");
    await user.clear(input);
    await user.type(input, "/var/l");
    await waitFor(() => expect(screen.getByTestId("path-suggest-left")).toBeInTheDocument());
    expect(screen.getByTestId("path-option-lib")).toBeInTheDocument();
    expect(screen.getByTestId("path-option-logs")).toBeInTheDocument();
    expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/var");
  });
});

describe("DualPanelManager — встроенные prompt/confirm (без deps.*)", () => {
  it("F7 без deps.promptName показывает кастомный PromptDialog и создаёт папку", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt");
    const { promptName: _p, ...deps } = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    await user.keyboard("{F7}");
    const input = await screen.findByTestId("prompt-input");
    await user.type(input, "newdir");
    await user.click(screen.getByTestId("prompt-submit"));
    await waitFor(() =>
      expect(deps.makeDir).toHaveBeenCalledWith({ kind: "local" }, "/home/newdir"),
    );
    // Нативный prompt не вызывался.
    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it("F8 без deps.confirm показывает кастомный ConfirmDialog и удаляет", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm");
    const { confirm: _c, ...deps } = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F8}");
    await screen.findByTestId("confirm-dialog");
    await user.click(screen.getByTestId("confirm-ok"));
    await waitFor(() =>
      expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
    );
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("отмена в кастомном ConfirmDialog не удаляет", async () => {
    const user = userEvent.setup();
    const { confirm: _c, ...deps } = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    const rows = await screen.findAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{F8}");
    await screen.findByTestId("confirm-dialog");
    await user.click(screen.getByTestId("confirm-cancel"));
    expect(deps.deletePath).not.toHaveBeenCalled();
  });
});

describe("DualPanelManager — тулбар кнопок (направленные операции)", () => {
  /** Возвращает все тулбары (левый — [0], правый — [1]). */
  async function ready(deps: DualPanelDeps): Promise<void> {
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
  }

  it("копировать из левой панели: copyEntries(left→right,false) + reload правой", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await ready(deps);
    // Выделяем запись в левой панели.
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    const copyButtons = screen.getAllByTestId("action-copy");
    await user.click(copyButtons[0]!); // левый тулбар
    await waitFor(() =>
      expect(deps.copyEntries).toHaveBeenCalledWith(
        { kind: "local" },
        { kind: "local" },
        "/home",
        "/home",
        expect.arrayContaining([expect.objectContaining({ name: "a.txt" })]),
        false,
        expect.anything(),
      ),
    );
  });

  it("тулбар не содержит кнопку «Переместить» (дубликат «Копировать»; F6/меню — для перемещения)", async () => {
    await ready(makeDeps());
    expect(screen.queryByTestId("action-move")).not.toBeInTheDocument();
  });

  it("кнопки «Назад»/«Вперёд» отключены без истории навигации", async () => {
    await ready(makeDeps());
    const backButtons = screen.getAllByTestId("action-back");
    const forwardButtons = screen.getAllByTestId("action-forward");
    expect(backButtons[0]).toBeDisabled();
    expect(forwardButtons[0]).toBeDisabled();
  });

  it("«Назад» после захода в директорию возвращает в предыдущую (левая панель)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_source, path: string) =>
        Promise.resolve(
          path === "/home/dir" ? [file("inner")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await ready(deps);
    const dirRows = screen.getAllByTestId("panel-row-dir");
    await user.dblClick(dirRows[0]!);
    await screen.findAllByTestId("panel-row-inner");

    const backButtons = screen.getAllByTestId("action-back");
    expect(backButtons[0]).toBeEnabled();
    await user.click(backButtons[0]!);
    await screen.findAllByTestId("panel-row-a.txt");

    const forwardButtons = screen.getAllByTestId("action-forward");
    expect(forwardButtons[0]).toBeEnabled();
  });

  it("новая папка из тулбара правой панели создаёт папку в правой", async () => {
    const user = userEvent.setup();
    const { promptName: _p, ...deps } = makeDeps();
    await ready(deps);
    const mkdirButtons = screen.getAllByTestId("action-mkdir");
    await user.click(mkdirButtons[1]!); // правый тулбар
    const input = await screen.findByTestId("prompt-input");
    await user.type(input, "created");
    await user.click(screen.getByTestId("prompt-submit"));
    await waitFor(() =>
      expect(deps.makeDir).toHaveBeenCalledWith({ kind: "local" }, "/home/created"),
    );
  });

  it("поиск из тулбара правой панели открывает диалог с корнем правой панели, даже если активна левая", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_source, path: string) =>
        Promise.resolve(
          path === "/home/dir" ? [file("inner")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await ready(deps);
    // Заходим в поддиректорию только правой панели (index 1), оставляя
    // левую в /home и активной — она была выделена последней.
    const dirRows = screen.getAllByTestId("panel-row-dir");
    await user.dblClick(dirRows[1]!);
    await screen.findAllByTestId("panel-row-inner");
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!); // активируем левую

    // Клик по кнопке поиска правого тулбара должен переключить активность на
    // правую панель и открыть диалог с её путём (/home/dir) как корнем —
    // не с путём прежде активной левой панели (/home).
    const searchButtons = screen.getAllByTestId("action-search");
    await user.click(searchButtons[1]!); // правый тулбар
    const dialog = await screen.findByTestId("search-dialog");
    expect(dialog).toHaveTextContent("/home/dir");
  });

  it("удалить из тулбара с подтверждением", async () => {
    const user = userEvent.setup();
    const { confirm: _c, ...deps } = makeDeps();
    await ready(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    const deleteButtons = screen.getAllByTestId("action-delete");
    await user.click(deleteButtons[0]!);
    await screen.findByTestId("confirm-dialog");
    await user.click(screen.getByTestId("confirm-ok"));
    await waitFor(() =>
      expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
    );
  });

  it("без цели кнопки copy/move/rename/delete отключены", async () => {
    const deps = makeDeps();
    await ready(deps);
    // Ничего не выделено, курсора нет → hasTarget=false.
    expect(screen.getAllByTestId("action-copy")[0]!).toBeDisabled();
    expect(screen.getAllByTestId("action-rename")[0]!).toBeDisabled();
    expect(screen.getAllByTestId("action-delete")[0]!).toBeDisabled();
  });

  it("переименование из тулбара: диалог предзаполнен именем, renamePath(from→to)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await ready(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    const renameButtons = screen.getAllByTestId("action-rename");
    await user.click(renameButtons[0]!);
    const input = await screen.findByTestId<HTMLInputElement>("prompt-input");
    // Предзаполнено текущим именем.
    expect(input).toHaveValue("a.txt");
    await user.clear(input);
    await user.type(input, "b.txt");
    await user.click(screen.getByTestId("prompt-submit"));
    await waitFor(() =>
      expect(deps.renamePath).toHaveBeenCalledWith(
        { kind: "local" },
        "/home/a.txt",
        "/home/b.txt",
      ),
    );
  });

  it("Shift+F6 переименовывает запись под курсором активной панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await ready(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.keyboard("{Shift>}{F6}{/Shift}");
    const input = await screen.findByTestId<HTMLInputElement>("prompt-input");
    await user.clear(input);
    await user.type(input, "renamed.txt");
    await user.click(screen.getByTestId("prompt-submit"));
    await waitFor(() =>
      expect(deps.renamePath).toHaveBeenCalledWith(
        { kind: "local" },
        "/home/a.txt",
        "/home/renamed.txt",
      ),
    );
  });

  it("имя без изменений — renamePath не вызывается", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await ready(deps);
    const rows = screen.getAllByTestId("panel-row-a.txt");
    await user.click(rows[0]!);
    await user.click(screen.getAllByTestId("action-rename")[0]!);
    await screen.findByTestId("prompt-input");
    // Не меняем значение, подтверждаем.
    await user.click(screen.getByTestId("prompt-submit"));
    expect(deps.renamePath).not.toHaveBeenCalled();
  });
});

describe("DualPanelManager — drag-and-drop между панелями", () => {
  function fakeDataTransfer(initial?: Record<string, string>) {
    const store = new Map<string, string>(Object.entries(initial ?? {}));
    return {
      effectAllowed: "none",
      dropEffect: "none",
      get types(): string[] {
        return [...store.keys()];
      },
      setData: (type: string, value: string) => store.set(type, value),
      getData: (type: string) => store.get(type) ?? "",
      setDragImage: vi.fn(),
    };
  }

  /**
   * drag-событие с модификатором: jsdom не умеет конструктор DragEvent
   * (событие строится как plain Event), поэтому shiftKey выставляем на
   * нативное событие вручную — React читает его из nativeEvent.
   */
  function fireDrag(
    node: HTMLElement,
    type: "dragOver" | "drop",
    dt: ReturnType<typeof fakeDataTransfer>,
    shift = false,
  ): void {
    const event = createEvent[type](node, { dataTransfer: dt });
    if (shift) {
      Object.assign(event, { shiftKey: true });
    }
    fireEvent(node, event);
  }

  it("drop между панелями открывает модал; «Копировать» → copyEntries(false)", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    const dtStart = fakeDataTransfer();
    fireEvent.dragStart(screen.getAllByTestId("panel-row-a.txt")[0]!, { dataTransfer: dtStart });
    const raw = dtStart.getData(DRAG_MIME);
    const dtDrop = fakeDataTransfer({ [DRAG_MIME]: raw });
    const rightDir = screen.getAllByTestId("panel-row-dir")[1]!;
    fireEvent.dragOver(rightDir, { dataTransfer: dtDrop });
    fireEvent.drop(rightDir, { dataTransfer: dtDrop });
    // Модал выбора действия появился вместо немедленной операции.
    expect(screen.getByTestId("drop-action-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("drop-action-copy"));
    await waitFor(() =>
      expect(deps.copyEntries).toHaveBeenCalledWith(
        { kind: "local" },
        { kind: "local" },
        "/home",
        "/home/dir",
        expect.arrayContaining([expect.objectContaining({ name: "a.txt" })]),
        false,
        expect.anything(),
      ),
    );
  });

  it("drop в той же панели открывает модал; «Переместить» → copyEntries(true)", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    const dtStart = fakeDataTransfer();
    fireEvent.dragStart(screen.getAllByTestId("panel-row-a.txt")[0]!, { dataTransfer: dtStart });
    const raw = dtStart.getData(DRAG_MIME);
    const dtDrop = fakeDataTransfer({ [DRAG_MIME]: raw });
    const leftDir = screen.getAllByTestId("panel-row-dir")[0]!;
    fireDrag(leftDir, "dragOver", dtDrop);
    fireDrag(leftDir, "drop", dtDrop);
    expect(screen.getByTestId("drop-action-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("drop-action-move"));
    await waitFor(() =>
      expect(deps.copyEntries).toHaveBeenCalledWith(
        { kind: "local" },
        { kind: "local" },
        "/home",
        "/home/dir",
        expect.arrayContaining([expect.objectContaining({ name: "a.txt" })]),
        true,
        expect.anything(),
      ),
    );
  });

  it("отмена в модале — операция не выполняется", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    const dtStart = fakeDataTransfer();
    fireEvent.dragStart(screen.getAllByTestId("panel-row-a.txt")[0]!, { dataTransfer: dtStart });
    const raw = dtStart.getData(DRAG_MIME);
    const dtDrop = fakeDataTransfer({ [DRAG_MIME]: raw });
    const leftDir = screen.getAllByTestId("panel-row-dir")[0]!;
    fireDrag(leftDir, "dragOver", dtDrop);
    fireEvent.drop(leftDir, { dataTransfer: dtDrop });
    expect(screen.getByTestId("drop-action-dialog")).toBeInTheDocument();
    // Отмена — Escape (у модала больше нет кнопки «Отмена»).
    fireEvent.keyDown(window, { key: "Escape" });
    expect(deps.copyEntries).not.toHaveBeenCalled();
    expect(screen.queryByTestId("drop-action-dialog")).not.toBeInTheDocument();
  });

  it("drop в ту же директорию того же источника — no-op", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    // Тащим из левой и дропаем в тело ЛЕВОЙ же (та же директория/источник).
    const dtStart = fakeDataTransfer();
    fireEvent.dragStart(screen.getAllByTestId("panel-row-a.txt")[0]!, { dataTransfer: dtStart });
    const raw = dtStart.getData(DRAG_MIME);
    const dtDrop = fakeDataTransfer({ [DRAG_MIME]: raw });
    const leftList = screen.getByTestId("panel-list-left");
    fireEvent.dragOver(leftList, { dataTransfer: dtDrop });
    fireEvent.drop(leftList, { dataTransfer: dtDrop });
    expect(deps.copyEntries).not.toHaveBeenCalled();
  });
});

describe("DualPanelManager — контекстное меню (ПКМ)", () => {
  function menuEntryKeys(menu: HTMLElement): string[] {
    return Array.from(menu.children).map((child) => {
      const key = child.getAttribute("data-menu-key");
      return key === null
        ? (child.getAttribute("data-testid") ?? "")
        : `context-menu-${key}`;
    });
  }

  it("ПКМ по записи показывает основные пункты меню", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    const menu = await screen.findByTestId("context-menu");
    expect(menu).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-rename")).toHaveTextContent("Переименовать");
    // Способ удаления скрыт в подменю пункта «Удалить»: сначала раскрываем его.
    const deleteItem = screen.getByTestId("context-menu-delete");
    expect(deleteItem).toHaveTextContent("Удалить");
    expect(screen.queryByTestId("context-menu-deleteTrash")).not.toBeInTheDocument();
    await user.click(deleteItem);
    expect(screen.getByTestId("context-menu-deleteTrash")).toHaveTextContent("В корзину");
    expect(screen.getByTestId("context-menu-deletePermanently")).toHaveTextContent(
      "Безвозвратно",
    );
    expect(screen.getByTestId("context-menu-properties")).toHaveTextContent("Свойства");
    // Одна запись под ПКМ — состав не показываем (правило «(N)» только для
    // группы), даже для групповых действий.
    expect(screen.getByTestId("context-menu-clipCopy")).toHaveTextContent("Копировать");
    expect(screen.getByTestId("context-menu-clipCut")).toHaveTextContent("Вырезать");
    expect(screen.getByTestId("context-menu-archiveCreate")).toHaveTextContent(
      "Архивировать",
    );
    expect(screen.getByTestId("context-menu-multiRename")).toHaveTextContent(
      "Групповое переименование",
    );
  });

  it("групповые пункты меню показывают состав выделения (папки и файлы)", async () => {
    const deps = makeDeps({
      loadDir: vi.fn(() =>
        Promise.resolve([
          file("d1", "directory"),
          file("a.txt"),
          file("d2", "directory"),
          file("b.txt"),
        ]),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-d1");

    // Ctrl+клик формирует смешанное выделение: 2 папки + 1 файл.
    fireEvent.click(screen.getAllByTestId("panel-row-d1")[0]!, { ctrlKey: true });
    fireEvent.click(screen.getAllByTestId("panel-row-d2")[0]!, { ctrlKey: true });
    fireEvent.click(screen.getAllByTestId("panel-row-a.txt")[0]!, { ctrlKey: true });
    // ПКМ по записи из выделения не заменяет выделение (см. FilePanel).
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");

    expect(screen.getByTestId("context-menu-clipCopy")).toHaveTextContent(
      "Копировать (2 папки, 1 файл)",
    );
    expect(screen.getByTestId("context-menu-clipCut")).toHaveTextContent(
      "Вырезать (2 папки, 1 файл)",
    );
    expect(screen.getByTestId("context-menu-delete")).toHaveTextContent(
      "Удалить (2 папки, 1 файл)",
    );
    expect(screen.getByTestId("context-menu-archiveCreate")).toHaveTextContent(
      "Архивировать (2 папки, 1 файл)",
    );
    expect(screen.getByTestId("context-menu-multiRename")).toHaveTextContent(
      "Групповое переименование (2 папки, 1 файл)",
    );
    // Закладка — операция над одной записью, состав выделения не показывает.
    expect(screen.getByTestId("context-menu-bookmarkAdd")).toHaveTextContent(
      "Добавить в закладки",
    );
  });

  it("ПКМ по записи показывает иконки доступных действий", async () => {
    const deps = makeDeps({
      openFileWithDefault: vi.fn(() => Promise.resolve()),
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await screen.findByTestId("context-menu");

    for (const key of [
      "clipCopy",
      "clipCut",
      "rename",
      "delete",
      "properties",
      "openInTerminal",
      "copyPath",
      "multiRename",
      "archiveCreate",
      "bookmarkAdd",
    ]) {
      expect(screen.getByTestId(`context-menu-icon-${key}`)).toBeInTheDocument();
    }
  });

  it("ПКМ по файлу делит меню на смысловые группы", async () => {
    const deps = makeDeps({
      openFileWithDefault: vi.fn(() => Promise.resolve()),
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    const menu = await screen.findByTestId("context-menu");

    expect(menuEntryKeys(menu)).toEqual([
      "context-menu-open",
      "context-menu-separator-beforeClipboard",
      "context-menu-clipCopy",
      "context-menu-clipCut",
      "context-menu-separator-beforeModify",
      "context-menu-rename",
      "context-menu-delete",
      "context-menu-separator-beforeInfo",
      "context-menu-properties",
      "context-menu-copyPath",
      "context-menu-separator-beforeTools",
      "context-menu-archiveCreate",
      "context-menu-multiRename",
      "context-menu-bookmarkAdd",
    ]);
  });

  it("ПКМ по директории делит меню на те же смысловые группы", async () => {
    const deps = makeDeps({
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    const menu = await screen.findByTestId("context-menu");

    expect(menu.querySelectorAll("[role='separator']")).toHaveLength(4);
    expect(screen.getByTestId("context-menu-separator-beforeClipboard")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-separator-beforeModify")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-separator-beforeInfo")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-separator-beforeTools")).toBeInTheDocument();
  });

  it("ПКМ по директории архивирует её в текущую директорию панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.click(await screen.findByTestId("context-menu-archiveCreate"));
    await screen.findByTestId("archive-dialog");
    await user.click(screen.getByTestId("archive-run"));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("archive_create_local", {
        dest: "/home/dir.zip",
        sources: [{ name: "dir", path: "/home/dir" }],
      }),
    );
  });

  it("ПКМ по поддерживаемому архиву предлагает распаковку и передаёт путь архива", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn(() =>
        Promise.resolve([
          file("a.txt"),
          file("dir", "directory"),
          file("bundle.zip"),
        ]),
      ),
    });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-bundle.zip")[0]!);
    await screen.findByTestId("context-menu");
    expect(screen.getByTestId("context-menu-archiveCreate")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-icon-archiveCreate")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-icon-archiveExtract")).toBeInTheDocument();
    await user.click(screen.getByTestId("context-menu-archiveExtract"));
    expect(screen.getByTestId("archive-extract-name")).toHaveTextContent(
      "bundle.zip → /home",
    );
    await user.click(screen.getByTestId("archive-run"));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("archive_extract_local", {
        src: "/home/bundle.zip",
        destDir: "/home",
      }),
    );
  });

  it("ПКМ по файлу вне поддерживаемых форматов не показывает «Распаковать»", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");

    expect(screen.getByTestId("context-menu-archiveCreate")).toBeInTheDocument();
    expect(screen.queryByTestId("context-menu-archiveExtract")).not.toBeInTheDocument();
  });

  it("директория показывает подменю «Открыть» и открывает её в новой вкладке", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/home/dir") {
          return Promise.resolve([file("inner")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
    });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.click(await screen.findByTestId("context-menu-open"));

    expect(screen.getByTestId("context-menu-openInNewTab")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-openWith")).toBeDisabled();
    await user.click(screen.getByTestId("context-menu-openInNewTab"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/dir/"));
  });

  it("«Открыть с помощью» открывает модалку и запускает выбранное приложение", async () => {
    const user = userEvent.setup();
    const listApplications = vi.fn(() =>
      Promise.resolve([{ id: "editor", name: "Editor" }]),
    );
    const openFileWithApplication = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      listApplications,
      openFileWithApplication,
    });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-open"));
    await user.click(await screen.findByTestId("context-menu-openWith"));

    expect(await screen.findByTestId("application-picker-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("application-picker-item-editor")).toBeInTheDocument();
    await user.click(screen.getByTestId("application-picker-item-editor"));
    await waitFor(() =>
      expect(openFileWithApplication).toHaveBeenCalledWith(
        { kind: "local" },
        "/home/a.txt",
        "editor",
      ),
    );
    expect(screen.queryByTestId("application-picker-dialog")).not.toBeInTheDocument();
  });

  it("файл без системного открытия показывает только встроенный просмотр", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);

    await user.click(screen.getByTestId("context-menu-open"));
    expect(screen.queryByTestId("context-menu-openDefault")).not.toBeInTheDocument();
    expect(screen.getByTestId("context-menu-viewInApp")).toBeInTheDocument();
    await user.click(screen.getByTestId("context-menu-viewInApp"));
    await screen.findByTestId("file-viewer");
  });

  it("ПКМ по записи remote-панели не показывает пункт «В корзину» (SFTP не поддерживает trash)", async () => {
    const deps = makeDeps();
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        leftSource={{ kind: "remote", alias: "web" }}
      />,
    );
    const row = await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(row[0]!);
    await screen.findByTestId("context-menu");
    // Для remote нет «В корзину», поэтому «Удалить» — плоский пункт без подменю.
    const deleteItem = screen.getByTestId("context-menu-delete");
    expect(deleteItem).not.toHaveAttribute("aria-haspopup");
    expect(screen.queryByTestId("context-menu-deleteTrash")).not.toBeInTheDocument();
  });

  it("ПКМ по директории открывает терминал по пути этой директории", async () => {
    const user = userEvent.setup();
    const openTerminal = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ openTerminal });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.click(await screen.findByTestId("context-menu-openInTerminal"));

    await waitFor(() => expect(openTerminal).toHaveBeenCalledWith("/home/dir"));
  });

  it("ПКМ по файлу не показывает «Открыть в терминале»", async () => {
    const deps = makeDeps({ openTerminal: vi.fn(() => Promise.resolve()) });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");

    expect(screen.queryByTestId("context-menu-openInTerminal")).not.toBeInTheDocument();
  });

  it("ПКМ по невыделенной записи заменяет выделение ею", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // Сначала выделяем dir обычным кликом.
    await user.click(screen.getAllByTestId("panel-row-dir")[0]!);
    // ПКМ по a.txt должен снять выделение с dir и выделить a.txt.
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");
    expect(screen.getAllByTestId("panel-row-a.txt")[0]!).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getAllByTestId("panel-row-dir")[0]!).toHaveAttribute("aria-selected", "false");
  });

  it("пункт «Переименовать» открывает PromptDialog для записи под ПКМ", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-rename"));
    const input = await screen.findByTestId<HTMLInputElement>("prompt-input");
    expect(input).toHaveValue("a.txt");
  });

  it("пункт «В корзину» вызывает trashPath после подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-delete"));
    await user.click(await screen.findByTestId("context-menu-deleteTrash"));
    await waitFor(() =>
      expect(deps.trashPath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt"),
    );
  });

  it("пункт «Безвозвратно» подменю «Удалить» вызывает deletePath после подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-delete"));
    await user.click(await screen.findByTestId("context-menu-deletePermanently"));
    await waitFor(() =>
      expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
    );
  });

  it("пункт «Свойства» открывает PropertiesDialog для записи под ПКМ", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-properties"));
    expect(await screen.findByTestId("properties-dialog")).toBeInTheDocument();
  });

  it("клик по пункту меню закрывает меню", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-properties"));
    await waitFor(() => expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument());
  });

  it("ПКМ в правой панели действует на правую панель, не на активную (левую)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // Левая панель активна по умолчанию; кликаем ПКМ в правой — не должно
    // менять активность и должно работать над правой панелью (та же source).
    const rightRow = screen.getAllByTestId("panel-row-a.txt")[1]!;
    fireEvent.contextMenu(rightRow);
    await user.click(await screen.findByTestId("context-menu-delete"));
    await user.click(await screen.findByTestId("context-menu-deleteTrash"));
    await waitFor(() => expect(deps.trashPath).toHaveBeenCalled());
  });

  it("пункт «Групповое переименование» открывает MultiRenameDialog для записи под ПКМ", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-multiRename"));
    expect(await screen.findByTestId("multi-rename-dialog")).toBeInTheDocument();
  });

  it("без deps.copyToClipboard пункт «Копировать полный путь» не отображается", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");
    expect(screen.queryByTestId("context-menu-copyPath")).not.toBeInTheDocument();
  });

  it("пункт «Копировать полный путь» копирует полный путь записи и показывает success-toast", async () => {
    const user = userEvent.setup();
    const copyToClipboard = vi.fn(() => Promise.resolve());
    const notify = vi.fn();
    const deps = makeDeps({ copyToClipboard });
    render(
      <DualPanelManager deps={deps} initialPath="/home" notify={notify} />,
    );
    await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-copyPath"));
    expect(copyToClipboard).toHaveBeenCalledWith("/home/a.txt");
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith("Путь скопирован в буфер обмена", "success"),
    );
  });

  it("ошибка deps.copyToClipboard репортится через onError", async () => {
    const user = userEvent.setup();
    const copyToClipboard = vi.fn(() => Promise.reject(new Error("буфер обмена недоступен")));
    const onError = vi.fn();
    const deps = makeDeps({ copyToClipboard });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(await screen.findByTestId("context-menu-copyPath"));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("буфер обмена недоступен"));
  });

  it("пункт «Копировать полный путь» в правой панели копирует путь правой панели", async () => {
    const user = userEvent.setup();
    const copyToClipboard = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ copyToClipboard });
    await renderReady(deps);
    const rightRow = screen.getAllByTestId("panel-row-a.txt")[1]!;
    fireEvent.contextMenu(rightRow);
    await user.click(await screen.findByTestId("context-menu-copyPath"));
    expect(copyToClipboard).toHaveBeenCalledWith("/home/a.txt");
  });

  it("ПКМ по файлу показывает пункт добавления в закладки", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");
    expect(screen.getByTestId("context-menu-bookmarkAdd")).toBeInTheDocument();
    expect(screen.queryByTestId("context-menu-bookmarkRemove")).not.toBeInTheDocument();
  });

  it("ПКМ по директории без существующей закладки показывает «Добавить в закладки»", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    expect(await screen.findByTestId("context-menu-bookmarkAdd")).toHaveTextContent(
      "Добавить в закладки",
    );
    expect(screen.queryByTestId("context-menu-bookmarkRemove")).not.toBeInTheDocument();
  });

  it("клик по «Добавить в закладки» вызывает bookmarks_add с целью директории", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((cmd: string) => {
      if (cmd === "bookmarks_list") {
        return Promise.resolve([]);
      }
      if (cmd === "bookmarks_add") {
        return Promise.resolve("new-id");
      }
      return Promise.resolve(undefined);
    });
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.click(await screen.findByTestId("context-menu-bookmarkAdd"));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("bookmarks_add", {
        target: { kind: "local", path: "/home/dir" },
        name: null,
        entryKind: "directory",
      }),
    );
  });

  it("ПКМ по директории с уже существующей закладкой показывает «Удалить из закладок»", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "1", name: "dir", kind: "local", path: "/home/dir" }]
          : undefined,
      ),
    );
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    expect(await screen.findByTestId("context-menu-bookmarkRemove")).toHaveTextContent(
      "Удалить из закладок",
    );
    expect(screen.queryByTestId("context-menu-bookmarkAdd")).not.toBeInTheDocument();
  });

  it("клик по «Удалить из закладок» вызывает bookmarks_remove с id существующей закладки", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "1", name: "dir", kind: "local", path: "/home/dir" }]
          : cmd === "bookmarks_remove"
            ? true
            : undefined,
      ),
    );
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.click(await screen.findByTestId("context-menu-bookmarkRemove"));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("bookmarks_remove", { id: "1" }));
  });

  it("после добавления повторное ПКМ по той же директории показывает «Удалить из закладок» (кэш обновился)", async () => {
    const user = userEvent.setup();
    // Мок, отслеживающий состояние (как реальный backend): bookmarks_add
    // добавляет запись, которую следующий bookmarks_list уже видит.
    let stored: Array<{ id: string; name: string; kind: string; path: string }> = [];
    vi.mocked(invoke).mockImplementation((cmd: string, args?: unknown) => {
      if (cmd === "bookmarks_list") {
        return Promise.resolve(stored);
      }
      if (cmd === "bookmarks_add") {
        const target = (args as { target: { kind: string; path: string } }).target;
        const id = "new-id";
        stored = [...stored, { id, name: "dir", kind: target.kind, path: target.path }];
        return Promise.resolve(id);
      }
      return Promise.resolve(undefined);
    });
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    await user.click(await screen.findByTestId("context-menu-bookmarkAdd"));
    await waitFor(() => expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument());

    fireEvent.contextMenu(screen.getAllByTestId("panel-row-dir")[0]!);
    expect(await screen.findByTestId("context-menu-bookmarkRemove")).toBeInTheDocument();
  });

  it("remote-панель строит цель закладки с alias активного источника", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) => {
      if (cmd === "ssh_list_hosts") {
        return Promise.resolve([
          { alias: "web", hostname: "10.0.0.1", user: null, port: 22, identityFile: null },
        ]);
      }
      if (cmd === "bookmarks_list") {
        return Promise.resolve([]);
      }
      if (cmd === "bookmarks_add") {
        return Promise.resolve("new-id");
      }
      return Promise.resolve(undefined);
    });
    const user = userEvent.setup();
    const deps = makeDeps({
      connect: vi.fn(() =>
        Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
      ),
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote"
            ? [file("dir", "directory")]
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    // Обе панели показывают "dir" (левая переключилась на remote, правая
    // осталась local с тем же дефолтным листингом) — берём левую (индекс 0).
    await waitFor(() => expect(screen.getAllByTestId("panel-row-dir")).toHaveLength(2));
    const dirRow = screen.getAllByTestId("panel-row-dir")[0]!;
    fireEvent.contextMenu(dirRow);
    await user.click(await screen.findByTestId("context-menu-bookmarkAdd"));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("bookmarks_add", {
        target: { kind: "remote", alias: "web", path: "/home/dir" },
        name: null,
        entryKind: "directory",
      }),
    );
  });
});

describe("DualPanelManager — контекстное меню фона панели", () => {
  const backgroundMenu = async (): Promise<HTMLElement> => {
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);
    return screen.findByTestId("context-menu");
  };

  function menuEntryKeys(menu: HTMLElement): string[] {
    return Array.from(menu.children).map((child) => {
      const key = child.getAttribute("data-menu-key");
      return key === null
        ? (child.getAttribute("data-testid") ?? "")
        : `context-menu-${key}`;
    });
  }

  it("содержит выбор, свойства, создание папки и терминал в заданном порядке", async () => {
    const deps = makeDeps({
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    const menu = await backgroundMenu();

    const labels = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect(labels).toEqual([
      "Выделить всё",
      "Свойства",
      "Копировать полный путь",
      "Создать папку",
      "Открыть в терминале",
    ]);
  });

  it("пункты фона получают иконки там, где символ однозначен", async () => {
    const deps = makeDeps({
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    await backgroundMenu();

    for (const key of [
      "selectAll",
      "directoryProperties",
      "copyPath",
      "mkdir",
      "openInTerminal",
    ]) {
      expect(screen.getByTestId(`context-menu-icon-${key}`)).toBeInTheDocument();
    }
  });

  it("делит меню фона на смысловые группы", async () => {
    const deps = makeDeps({
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    const menu = await backgroundMenu();

    expect(menuEntryKeys(menu)).toEqual([
      "context-menu-selectAll",
      "context-menu-separator-beforeInfo",
      "context-menu-directoryProperties",
      "context-menu-copyPath",
      "context-menu-separator-beforeModify",
      "context-menu-mkdir",
      "context-menu-separator-beforeOpenExternal",
      "context-menu-openInTerminal",
    ]);
  });

  it("выделяет буфер обмена в отдельную группу меню фона", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    await user.click(within(screen.getAllByTestId("panel-list-left")[0]!).getByTestId("panel-row-a.txt"));
    await user.keyboard("{Control>}c{/Control}");
    const menu = await backgroundMenu();

    expect(menuEntryKeys(menu)).toEqual([
      "context-menu-selectAll",
      "context-menu-separator-beforeClipboard",
      "context-menu-clipPaste",
      "context-menu-separator-beforeInfo",
      "context-menu-directoryProperties",
      "context-menu-copyPath",
      "context-menu-separator-beforeModify",
      "context-menu-mkdir",
      "context-menu-separator-beforeOpenExternal",
      "context-menu-openInTerminal",
    ]);
  });

  it("добавляет «Вставить» после выделения, если буфер непуст", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      copyToClipboard: vi.fn(() => Promise.resolve()),
      openTerminal: vi.fn(() => Promise.resolve()),
    });
    await renderReady(deps);
    await user.click(within(screen.getAllByTestId("panel-list-left")[0]!).getByTestId("panel-row-a.txt"));
    await user.keyboard("{Control>}c{/Control}");

    const menu = await backgroundMenu();
    const labels = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect(labels).toEqual([
      "Выделить всё",
      "Вставить",
      "Свойства",
      "Копировать полный путь",
      "Создать папку",
      "Открыть в терминале",
    ]);
  });

  it("«Выделить всё» выделяет содержимое именно той панели, где открыт фон", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-right")[0]!);
    await user.click(await screen.findByTestId("context-menu-selectAll"));

    const right = screen.getAllByTestId("panel-list-right")[0]!;
    const left = screen.getAllByTestId("panel-list-left")[0]!;
    await waitFor(() => {
      expect(within(right).getByTestId("panel-row-a.txt")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(within(right).getByTestId("panel-row-dir")).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    expect(within(left).getByTestId("panel-row-a.txt")).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("«Свойства» показывает свойства текущей директории", async () => {
    const user = userEvent.setup();
    const statPath = vi.fn(() => Promise.resolve(file("home", "directory")));
    const deps = makeDeps({ statPath });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);
    await user.click(await screen.findByTestId("context-menu-directoryProperties"));

    expect(await screen.findByTestId("properties-dialog")).toBeInTheDocument();
    expect(statPath).toHaveBeenCalledWith({ kind: "local" }, "/home");
  });

  it("«Копировать полный путь» копирует путь текущей директории", async () => {
    const user = userEvent.setup();
    const copyToClipboard = vi.fn(() => Promise.resolve());
    const notify = vi.fn();
    const deps = makeDeps({ copyToClipboard });
    render(<DualPanelManager deps={deps} initialPath="/home" notify={notify} />);
    await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);
    await user.click(await screen.findByTestId("context-menu-copyPath"));

    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith("/home"));
    expect(notify).toHaveBeenCalledWith("Путь скопирован в буфер обмена", "success");
  });

  it("«Создать папку» создаёт директорию текущего пути", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ promptName: vi.fn(() => Promise.resolve("newdir")) });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);
    await user.click(await screen.findByTestId("context-menu-mkdir"));

    await waitFor(() =>
      expect(deps.makeDir).toHaveBeenCalledWith({ kind: "local" }, "/home/newdir"),
    );
  });

  it("«Создать папку» заблокирована в read-only директории", async () => {
    const deps = makeDeps({
      checkWriteAccess: vi.fn(() =>
        Promise.resolve({
          writable: false,
          sticky: false,
          dirUid: 1000,
          currentUid: 1000,
          isRoot: false,
        }),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />);
    await screen.findAllByTestId("panel-row-a.txt");
    await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);

    expect(await screen.findByTestId("context-menu-mkdir")).toBeDisabled();
  });

  it("«Открыть в терминале» вызывает открытие терминала по пути панели", async () => {
    const user = userEvent.setup();
    const openTerminal = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ openTerminal });
    await renderReady(deps);
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);
    await user.click(await screen.findByTestId("context-menu-openInTerminal"));

    await waitFor(() => expect(openTerminal).toHaveBeenCalledWith("/home"));
  });

  it("ошибка открытия терминала репортится через onError", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const deps = makeDeps({ openTerminal: vi.fn(() => Promise.reject(new Error("нет терминала"))) });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);
    await user.click(await screen.findByTestId("context-menu-openInTerminal"));

    await waitFor(() => expect(onError).toHaveBeenCalledWith("нет терминала"));
  });

  it("«Открыть в терминале» заблокирована для remote-пути", async () => {
    const openTerminal = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ openTerminal });
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        leftSource={{ kind: "remote", alias: "web" }}
      />,
    );
    await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(screen.getAllByTestId("panel-list-left")[0]!);

    expect(await screen.findByTestId("context-menu-openInTerminal")).toBeDisabled();
  });
});

describe("DualPanelManager — хост-селектор (HostSelector) и TOFU-подключение", () => {
  // HostSelector использует дефолтные зависимости (services/sshInventory →
  // invoke("ssh_list_hosts")), не пробрасываемые через DualPanelDeps — мокаем
  // Tauri IPC напрямую.
  beforeEach(() => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "ssh_list_hosts"
          ? [{ alias: "web", hostname: "10.0.0.1", user: null, port: 22, identityFile: null }]
          : cmd === "bookmarks_list"
            ? []
            : undefined,
      ),
    );
  });

  it("хост-селектор рендерится над тулбаром для каждой панели", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    expect(screen.getAllByTestId("host-selector-trigger")).toHaveLength(2);
  });

  it("выбор local не требует подключения — переключает источник немедленно", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ connect: vi.fn() });
    await renderReady(deps);
    const trigger = screen.getAllByTestId("host-selector-trigger")[0]!;
    await user.click(trigger);
    await user.click(screen.getAllByTestId("host-selector-local")[0]!);
    expect(deps.connect).not.toHaveBeenCalled();
  });

  // Регрессия: device-источник не имел своей ветки в resolveInitialPathFor и
  // открывался на initialPath (домашняя директория ЛОКАЛЬНОГО пользователя,
  // "/home") — листинг телефона строится из снимка с относительными ключами
  // ("" — корень), поэтому панель оставалась пустой на чужом пути.
  it("выбор «Устройство» открывает корень расшаренной папки (/), а не local home", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "device"
            ? [file("DCIM", "directory"), file("photo.jpg")]
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(screen.getByTestId("host-selector-device"));
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith({ kind: "device" }, "/"));
    expect(await screen.findByTestId("panel-row-photo.jpg")).toBeInTheDocument();
    // local-строк в ЛЕВОЙ панели больше нет (правая остаётся local).
    expect(screen.getByTestId("panel-list-left").querySelector('[data-testid="panel-row-a.txt"]')).toBeNull();
    // ПКМ по device-записи не должен пытаться строить цель избранного.
    fireEvent.contextMenu(screen.getByTestId("panel-row-photo.jpg"));
    expect(await screen.findByTestId("context-menu")).toBeInTheDocument();
    expect(screen.queryByTestId("context-menu-bookmarkAdd")).not.toBeInTheDocument();
  });

  // Регрессия: панель, переключённая на «Устройство» ДО расшаривания папки,
  // оставалась пустой навсегда — событие deviceDirListed никто не транслировал
  // в перезагрузку листинга (его слушал только открытый DuoleafLinkDialog).
  it("deviceDirListed перезагружает device-панель — папка появляется без пере-выбора источника", async () => {
    const user = userEvent.setup();
    let deviceShared = false;
    let onLinkEvent: ((event: DuoleafLinkEvent) => void) | undefined;
    const deps = makeDeps({
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "device"
            ? deviceShared
              ? [file("dc.jpg")]
              : []
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
      listenLinkEvents: vi.fn((onEvent: (event: DuoleafLinkEvent) => void): Promise<() => void> => {
        onLinkEvent = onEvent;
        return Promise.resolve(() => {});
      }),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(screen.getByTestId("host-selector-device"));
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith({ kind: "device" }, "/"));
    // Снимок ещё не пришёл — панель пуста.
    expect(
      screen.getByTestId("panel-list-left").querySelector('[data-testid="panel-row-dc.jpg"]'),
    ).toBeNull();
    // Устройство расшарил папку — событие доходит до менеджера, панель обновляется.
    deviceShared = true;
    onLinkEvent?.({
      kind: "deviceDirListed",
      root: "DCIM",
      dirs: { "": [{ name: "dc.jpg", kind: "file", size: 1 }] },
    });
    expect(await screen.findByTestId("panel-row-dc.jpg")).toBeInTheDocument();
  });

  it("без deps.connect переключение на remote-источник происходит немедленно", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    const trigger = screen.getAllByTestId("host-selector-trigger")[0]!;
    await user.click(trigger);
    await user.click(await screen.findByTestId("host-selector-web"));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
  });

  it("успешное подключение (connected: true) переключает панель на remote", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
  });

  // Регрессия: во время SSH-handshake панель продолжала показывать старый
  // local-листинг без каких-либо признаков активности — долгий connect
  // выглядел как зависание приложения. Теперь на время connect контент
  // панели заменяется лоадером (см. `FilePanel.connectingSource`).
  it("во время connect панель показывает лоадер подключения вместо старого листинга", async () => {
    const user = userEvent.setup();
    let resolveConnect: ((result: ConnectResult) => void) | null = null;
    const connect = vi.fn(
      () =>
        new Promise<ConnectResult>((resolve) => {
          resolveConnect = resolve;
        }),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    // Правая панель — сценарий из отчёта о «зависании» при подключении.
    await user.click(screen.getAllByTestId("host-selector-trigger")[1]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String));
    // connect ещё висит — лоадер с текстом «Подключение к web…» на месте,
    // старый local-листинг правой панели скрыт.
    expect(await screen.findByTestId("panel-connecting-right")).toHaveTextContent(
      "Подключение к web…",
    );
    expect(screen.getByTestId("panel-connecting-spinner-right")).toBeInTheDocument();
    expect(screen.queryByTestId("panel-list-right")).not.toBeInTheDocument();
    // Любой активный handshake блокирует смену хоста и пользователя на обеих
    // панелях: это предотвращает второе подключение и гонку источников.
    for (const trigger of screen.getAllByTestId("host-selector-trigger")) {
      expect(trigger).toBeDisabled();
    }
    for (const trigger of screen.getAllByTestId("user-selector-trigger")) {
      expect(trigger).toBeDisabled();
    }

    // connect завершился успехом — лоадер исчез, панель переключилась на remote.
    act(() => {
      resolveConnect?.({ connected: true, hostKeyDecision: null, needsPassword: false });
    });
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
    expect(screen.queryByTestId("panel-connecting-right")).not.toBeInTheDocument();
    expect(screen.getByTestId("panel-list-right")).toBeInTheDocument();
    expect(screen.getByTestId("panel-row-remote-file")).toBeInTheDocument();
    expect(
      screen
        .getAllByTestId("host-selector-trigger")
        .every((trigger) => !trigger.hasAttribute("disabled")),
    ).toBe(true);
    // Левый UserSelector — постоянный informational-disabled для local;
    // правый remote-селектор должен разблокироваться после handshake.
    expect(screen.getAllByTestId("user-selector-trigger")[0]).toBeDisabled();
    expect(screen.getAllByTestId("user-selector-trigger")[1]).not.toBeDisabled();
  });

  // Верхняя полоса (HostSelector/UserSelector) во время подключения показывает
  // цель, а не старый источник: иначе «Локальная ФС» висит всю попытку, пока
  // бейдж ниже уже пишет «Подключение к web…». При сбое — возврат к текущему.
  it("во время connect host-селектор показывает подключаемый хост", async () => {
    const user = userEvent.setup();
    let resolveConnect: ((result: ConnectResult) => void) | null = null;
    const connect = vi.fn(
      () =>
        new Promise<ConnectResult>((resolve) => {
          resolveConnect = resolve;
        }),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    const trigger = screen.getAllByTestId("host-selector-trigger")[1]!;
    expect(trigger).toHaveTextContent("Локальная ФС");

    await user.click(trigger);
    await user.click(await screen.findByTestId("host-selector-web"));
    // connect ещё висит — селектор уже показывает цель подключения.
    await waitFor(() => expect(trigger).toHaveTextContent("web"));
    expect(trigger).not.toHaveTextContent("Локальная ФС");

    // Подключение упало (ни host-key, ни пароль не нужны — защитная ветка) —
    // источник не сменился, селектор честно возвращается к «Локальная ФС».
    act(() => {
      resolveConnect?.({ connected: false, hostKeyDecision: null, needsPassword: false });
    });
    await waitFor(() => expect(trigger).toHaveTextContent("Локальная ФС"));
  });

  // Кнопка «Отмена» в бейдже подключения: попытка сбрасывается немедленно,
  // cancelConnect уходит в backend по id попытки, а поздний успешный результат
  // отменённой попытки НЕ переключает панель (stale-guard по id).
  it("отмена подключения: cancelConnect вызван, поздний успех не применяет панель", async () => {
    const user = userEvent.setup();
    let resolveConnect: ((result: ConnectResult) => void) | null = null;
    const connect = vi.fn(
      () =>
        new Promise<ConnectResult>((resolve) => {
          resolveConnect = resolve;
        }),
    );
    const cancelConnect = vi.fn(() => Promise.resolve(true));
    const deps = makeDeps({ connect, cancelConnect });
    await renderReady(deps);

    await user.click(screen.getAllByTestId("host-selector-trigger")[1]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await waitFor(() =>
      expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String)),
    );
    expect(await screen.findByTestId("panel-connecting-right")).toBeInTheDocument();

    await user.click(screen.getByTestId("panel-connecting-cancel-right"));
    expect(cancelConnect).toHaveBeenCalledWith(expect.stringMatching(/^connect-/));
    // Бейдж исчез сразу, панель вернулась к прежнему local-источнику.
    await waitFor(() =>
      expect(screen.queryByTestId("panel-connecting-right")).not.toBeInTheDocument(),
    );
    const trigger = screen.getAllByTestId("host-selector-trigger")[1]!;
    await waitFor(() => expect(trigger).toHaveTextContent("Локальная ФС"));

    // Поздний «успешный» результат отменённой попытки не должен переключить
    // панель на remote: loadDir с remote-источником не вызывается, панель
    // остаётся на локальном листинге.
    act(() => {
      resolveConnect?.({
        connected: true,
        hostKeyDecision: null,
        needsPassword: false,
        cancelled: true,
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(deps.loadDir).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: "remote" }),
      expect.anything(),
    );
    expect(trigger).toHaveTextContent("Локальная ФС");
  });

  // Лоадер — на время собственно handshake: когда connect вернул решение по
  // host-key, он сменяется интерактивным HostKeyPrompt (лоадер сброшен).
  it("hostKeyDecision: лоадер подключения скрыт, пока открыт HostKeyPrompt", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({
        connected: false,
        hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
        needsPassword: false,
      }),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[1]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    expect(await screen.findByTestId("host-key-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId("panel-connecting-right")).not.toBeInTheDocument();
  });

  // Повторный connect после подтверждения host-key — тоже скрытый await:
  // лоадер должен появиться снова на время retry, а не только на первом
  // подключении.
  it("подтверждение HostKeyPrompt снова показывает лоадер на время повторного connect", async () => {
    const user = userEvent.setup();
    let resolveRetry: ((result: ConnectResult) => void) | null = null;
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      trustUnknown
        ? new Promise<ConnectResult>((resolve) => {
            resolveRetry = resolve;
          })
        : Promise.resolve({
            connected: false,
            hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
            needsPassword: false,
          } satisfies ConnectResult),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[1]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("host-key-prompt");
    await user.click(screen.getByText("Доверять и подключиться"));
    expect(connect).toHaveBeenCalledWith("web", true, undefined, expect.any(String));
    // Retry-connect ещё висит — лоадер снова на месте (prompt уже закрыт).
    expect(await screen.findByTestId("panel-connecting-right")).toBeInTheDocument();
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
    act(() => {
      resolveRetry?.({ connected: true, hostKeyDecision: null, needsPassword: false });
    });
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
    expect(screen.queryByTestId("panel-connecting-right")).not.toBeInTheDocument();
    expect(screen.getByTestId("panel-row-remote-file")).toBeInTheDocument();
  });

  it("успешное подключение с deps.remoteHomeDir грузит домашнюю директорию remote-пользователя, не старый local-путь", async () => {
    // Regression test: без этого фикса панель после подключения к remote
    // оставалась на initialPath (домашняя директория ЛОКАЛЬНОГО пользователя,
    // напр. "/home/egor") и получала "No such file" от SFTP-сервера, где
    // такого пути нет — см. историю задачи (eist_cruiser, remote user
    // e.zenkin, ожидаемый путь "/home/e.zenkin").
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const remoteHomeDir = vi.fn(() => Promise.resolve("/home/e.zenkin"));
    const deps = makeDeps({
      connect,
      remoteHomeDir,
      loadDir: vi.fn((source: PanelSource, path: string) =>
        Promise.resolve(
          source.kind === "remote" && path === "/home/e.zenkin"
            ? [file("remote-file")]
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String));
    await waitFor(() => expect(remoteHomeDir).toHaveBeenCalledWith("web", undefined));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home/e.zenkin"),
    );
    // Старый local-путь панели НЕ должен запрашиваться у remote-источника.
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home");
    expect(await screen.findByTestId("path-input-left")).toHaveValue("/home/e.zenkin/");
  });

  // Регрессия «в ssh-окне видна локальная папка соседнего окна + „Путь не
  // найден"» (воспроизведено на Windows): если home-резолв (`fs_remote_home_dir`
  // → SFTP realpath ".") падает после УСПЕШНОГО подключения, панель не должна
  // оставаться с путём прежнего локального источника и ошибкой о пути, который
  // на сервер не отправлялся. Деградация — на корень SFTP + warning-toast.
  it("сбой remoteHomeDir после подключения деградирует на корень SFTP, не оставляя локальный путь", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const remoteHomeDir = vi.fn(() =>
      Promise.reject(new FsError("notFound", "realpath . failed")),
    );
    const loadDir = vi.fn((source: PanelSource) =>
      Promise.resolve(
        source.kind === "remote"
          ? [file("remote-file")]
          : [file("a.txt"), file("dir", "directory")],
      ),
    );
    const deps = makeDeps({ connect, remoteHomeDir, loadDir });
    render(<DualPanelManager deps={deps} initialPath="/home" notify={notify} />);
    await screen.findAllByTestId("panel-row-a.txt");
    vi.mocked(loadDir).mockClear();

    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-connect-ssh"));
    await user.type(screen.getByTestId("ssh-connect-user"), "deploy");
    await user.type(screen.getByTestId("ssh-connect-host"), "10.0.0.9");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    await waitFor(() => expect(remoteHomeDir).toHaveBeenCalled());
    await waitFor(() =>
      expect(vi.mocked(loadDir)).toHaveBeenCalledWith({ kind: "remote", alias: "deploy@10.0.0.9" }, "/"),
    );
    // Панель рабочая: путь корневой, листинг загружен, блока ошибки нет.
    expect(await screen.findByTestId("panel-row-remote-file")).toBeInTheDocument();
    expect(await screen.findByTestId("path-input-left")).toHaveValue("/");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // Причина деградации не проглочена молча — warning-toast.
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("домашнюю директорию"), "warning");
  });

  // Регрессия 2 того же репорта: home определился, но листинг упал («Путь не
  // найден»). Повторное подключение (кнопка «Подключиться») не должно
  // отправлять на сервер ЗАСТЫВШИЙ локальный путь панели (path не коммитится
  // при неуспешной загрузке) — только заново резолвить home.
  it("повторное подключение после сбоя первого листинга не отправляет локальный путь", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const remoteHomeDir = vi.fn(() => Promise.resolve("/home/deploy"));
    const loadDir = vi.fn((source: PanelSource, _path: string) =>
      source.kind === "remote"
        ? Promise.reject(new FsError("notFound", "no such file"))
        : Promise.resolve([file("a.txt"), file("dir", "directory")]),
    );
    const deps = makeDeps({ connect, remoteHomeDir, loadDir });
    await renderReady(deps);
    vi.mocked(loadDir).mockClear();

    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-connect-ssh"));
    await user.type(screen.getByTestId("ssh-connect-user"), "deploy");
    await user.type(screen.getByTestId("ssh-connect-host"), "10.0.0.9");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    await waitFor(() => expect(remoteHomeDir).toHaveBeenCalled());
    await waitFor(() =>
      expect(vi.mocked(loadDir)).toHaveBeenCalledWith({ kind: "remote", alias: "deploy@10.0.0.9" }, "/home/deploy"),
    );
    // Панель показывает ошибку и кнопку повторного подключения.
    expect(screen.getByRole("alert")).toHaveTextContent("Путь не найден");
    vi.mocked(loadDir).mockClear();
    await user.click(screen.getByTestId("panel-reconnect"));

    // Reconnect повторяет connect и заново резолвит home; застывший
    // локальный путь `/home` на сервер НЕ отправляется.
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(remoteHomeDir).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(vi.mocked(loadDir)).toHaveBeenCalledWith({ kind: "remote", alias: "deploy@10.0.0.9" }, "/home/deploy"),
    );
    expect(vi.mocked(loadDir)).not.toHaveBeenCalledWith({ kind: "remote", alias: "deploy@10.0.0.9" }, "/home");
  });

  // Обратная сторона того же правила: если remote-панель УСПЕШНО навигировалась
  // (panel.path — реально открытая директория) и соединение оборвалось,
  // «Подключиться» возвращает панель в ТУ ЖЕ директорию, а не на home.
  it("повторное подключение после разрыва возвращает панель в текущую директорию", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const remoteHomeDir = vi.fn(() => Promise.resolve("/home/deploy"));
    let broken = false;
    const loadDir = vi.fn((source: PanelSource, path: string) => {
      if (source.kind === "local") {
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }
      if (broken) {
        return Promise.reject(new FsError("notFound", "connection lost"));
      }
      return Promise.resolve([file(path === "/srv/data" ? "srv-item" : "remote-file")]);
    });
    const deps = makeDeps({ connect, remoteHomeDir, loadDir });
    await renderReady(deps);

    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await waitFor(() => expect(screen.getByTestId("panel-row-remote-file")).toBeInTheDocument());

    // Успешная навигация на другую директорию сервера через строку пути.
    const pathInput = screen.getByTestId("path-input-left");
    await user.clear(pathInput);
    await user.type(screen.getByTestId("path-input-left"), "/srv/data");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("panel-row-srv-item")).toBeInTheDocument());

    // Разрыв: любой листинг remote теперь падает; F2 показывает ошибку.
    broken = true;
    // Фокус в панели (не в поле ввода — шорткат F2 игнорирует input-таргеты).
    await user.click(screen.getByTestId("panel-row-srv-item"));
    await user.keyboard("{F2}");
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    vi.mocked(loadDir).mockClear();

    await user.click(screen.getByTestId("panel-reconnect"));
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    broken = false;
    await waitFor(() =>
      expect(vi.mocked(loadDir)).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/srv/data"),
    );
  });

  // Регрессия проводки user: смена SSH-пользователя (UserSelector) открывает
  // ОТДЕЛЬНУЮ сессию по составному ключу (alias, user), и home-резолв обязан
  // идти в неё — с user override, а не в сессию инвентарного пользователя
  // (иначе «нет активной сессии», а после введённой деградации — молча «/»).
  it("смена пользователя резолвит home выбранной сессии с user override", async () => {
    const user = userEvent.setup();
    // Инвентарный пользователь — deploy; кандидаты селектора: deploy и root.
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "ssh_list_hosts"
          ? [{ alias: "web", hostname: "10.0.0.1", user: "deploy", port: 22, identityFile: null }]
          : cmd === "bookmarks_list"
            ? []
            : undefined,
      ),
    );
    const connect = vi.fn((_alias: string, _trust: boolean, _userOverride?: string) =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const remoteHomeDir = vi.fn((_alias: string, user?: string) =>
      Promise.resolve(user === "root" ? "/root" : "/home/deploy"),
    );
    const loadDir = vi.fn((source: PanelSource, _path: string) =>
      Promise.resolve(
        source.kind === "remote"
          ? [file(`home-of-${source.user ?? "deploy"}`)]
          : [file("a.txt"), file("dir", "directory")],
      ),
    );
    const deps = makeDeps({ connect, remoteHomeDir, loadDir });
    await renderReady(deps);

    // Подключение под инвентарным пользователем.
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await waitFor(() => expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String)));
    await waitFor(() => expect(screen.getByTestId("panel-row-home-of-deploy")).toBeInTheDocument());
    expect(remoteHomeDir).toHaveBeenCalledWith("web", undefined);

    // Смена пользователя панели на root.
    await user.click(screen.getAllByTestId("user-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("user-selector-root"));
    await waitFor(() => expect(connect).toHaveBeenCalledWith("web", false, "root", expect.any(String)));
    await waitFor(() => expect(remoteHomeDir).toHaveBeenCalledWith("web", "root"));
    await waitFor(() =>
      expect(vi.mocked(loadDir)).toHaveBeenCalledWith(
        { kind: "remote", alias: "web", user: "root" },
        "/root",
      ),
    );
    expect(await screen.findByTestId("panel-row-home-of-root")).toBeInTheDocument();
    expect(await screen.findByTestId("path-input-left")).toHaveValue("/root/");
  });

  it("host-key unknown — показывает HostKeyPrompt вместо немедленного переключения", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({
        connected: false,
        hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
        needsPassword: false,
      }),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    expect(await screen.findByTestId("host-key-prompt")).toBeInTheDocument();
    expect(screen.getByTestId("host-key-fingerprint")).toHaveTextContent("SHA256:abc");
    // Панель ещё не переключилась на remote — loadDir с remote source не вызван.
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home");
  });

  it("подтверждение HostKeyPrompt повторяет connect с trustUnknown=true и переключает панель", async () => {
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : {
              connected: false,
              hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
              needsPassword: false,
            },
      ),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("host-key-prompt");
    await user.click(screen.getByText("Доверять и подключиться"));
    expect(connect).toHaveBeenCalledWith("web", true, undefined, expect.any(String));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
  });

  it("отклонение HostKeyPrompt не переключает панель", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({
        connected: false,
        hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
        needsPassword: false,
      }),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("host-key-prompt");
    await user.click(screen.getByText("Отклонить"));
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home");
  });

  it("ошибка connect (не host-key) репортится через onError, не открывает HostKeyPrompt", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const connect = vi.fn(() => Promise.reject(new Error("хост не найден в инвентаре: web")));
    const deps = makeDeps({ connect });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(expect.stringContaining("не найден")),
    );
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
  });

  it("needsPassword: true — показывает PasswordPrompt вместо ошибки", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: false, hostKeyDecision: null, needsPassword: true }),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    expect(await screen.findByTestId("password-prompt")).toBeInTheDocument();
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home");
  });

  it("ввод пароля сохраняет его через setPassword и повторяет connect с trustUnknown=true", async () => {
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : { connected: false, hostKeyDecision: null, needsPassword: true },
      ),
    );
    const setPassword = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      connect,
      setPassword,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    expect(setPassword).toHaveBeenCalledWith("web", "s3cret");
    expect(connect).toHaveBeenCalledWith("web", true, undefined, expect.any(String));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
    expect(screen.queryByTestId("password-prompt")).not.toBeInTheDocument();
  });

  it("неверный пароль — PasswordPrompt остаётся открытым с inline-ошибкой", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: false, hostKeyDecision: null, needsPassword: true }),
    );
    const deps = makeDeps({ connect, setPassword: vi.fn(() => Promise.resolve()) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.type(screen.getByTestId("password-prompt-input"), "wrong");
    await user.click(screen.getByTestId("password-prompt-submit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Пароль не подошёл");
    expect(screen.getByTestId("password-prompt")).toBeInTheDocument();
  });

  // Сбой сохранения пароля / повторного подключения обязан показываться
  // переведённым по коду, а не техническим текстом от ОС/чужой библиотеки.
  it("сбой повторного подключения переводится по коду в inline-ошибке промпта", async () => {
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      trustUnknown
        ? Promise.reject(new FsError("sshAuthFailed", "аутентификация не удалась"))
        : Promise.resolve({ connected: false, hostKeyDecision: null, needsPassword: true }),
    );
    const deps = makeDeps({ connect, setPassword: vi.fn(() => Promise.resolve()) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Аутентификация не удалась");
    expect(screen.getByTestId("password-prompt")).toBeInTheDocument();
  });

  // Регрессия моста совместимости: Tauri реджектит ЗНАЧЕНИЕМ, а не Error —
  // без нормализации в промпте оказалось бы "[object Object]".
  it("сырой payload реджекта не превращается в [object Object] в промпте", async () => {
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      trustUnknown
        ? // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          Promise.reject({
            code: "sshHostNotFound",
            params: { alias: "web" },
            message: "хост не найден в инвентаре: web",
          })
        : Promise.resolve({ connected: false, hostKeyDecision: null, needsPassword: true }),
    );
    const deps = makeDeps({ connect, setPassword: vi.fn(() => Promise.resolve()) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Хост «web» не найден в инвентаре");
    expect(alert).not.toHaveTextContent("[object Object]");
  });

  it("отмена PasswordPrompt не переключает панель", async () => {
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: false, hostKeyDecision: null, needsPassword: true }),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.click(screen.getByTestId("password-prompt-cancel"));
    expect(screen.queryByTestId("password-prompt")).not.toBeInTheDocument();
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home");
  });

  it("submit без deps.setPassword всё равно повторяет connect (пропускает сохранение)", async () => {
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : { connected: false, hostKeyDecision: null, needsPassword: true },
      ),
    );
    // deps без setPassword — тестируем ветку, где сохранение просто пропускается.
    const { setPassword: _unused, ...depsWithoutSetPassword } = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(depsWithoutSetPassword);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    expect(connect).toHaveBeenCalledWith("web", true, undefined, expect.any(String));
    await waitFor(() =>
      expect(depsWithoutSetPassword.loadDir).toHaveBeenCalledWith(
        { kind: "remote", alias: "web" },
        "/home",
      ),
    );
  });

  it("сетевая ошибка при submit пароля — PasswordPrompt остаётся открытым с сообщением ошибки", async () => {
    const user = userEvent.setup();
    const connect = vi.fn()
      .mockResolvedValueOnce({ connected: false, hostKeyDecision: null, needsPassword: true })
      .mockRejectedValueOnce(new Error("сеть недоступна"));
    const deps = makeDeps({ connect, setPassword: vi.fn(() => Promise.resolve()) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("password-prompt");
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("сеть недоступна");
    expect(screen.getByTestId("password-prompt")).toBeInTheDocument();
  });

  it("подтверждение HostKeyPrompt: если после принятия ключа аутентификация не удалась — показывает PasswordPrompt", async () => {
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: false, hostKeyDecision: null, needsPassword: true }
          : {
              connected: false,
              hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
              needsPassword: false,
            },
      ),
    );
    const deps = makeDeps({ connect });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("host-selector-trigger")[0]!);
    await user.click(await screen.findByTestId("host-selector-web"));
    await screen.findByTestId("host-key-prompt");
    await user.click(screen.getByText("Доверять и подключиться"));
    expect(await screen.findByTestId("password-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
  });

  it("хост-селектор правой панели независим от левой", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      connect: vi.fn(() =>
        Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
      ),
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    const rightTrigger = screen.getAllByTestId("host-selector-trigger")[1]!;
    await user.click(rightTrigger);
    await user.click(await screen.findByTestId("host-selector-web"));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home"),
    );
    // Левая панель осталась local.
    expect(screen.getAllByTestId("host-selector-trigger")[0]!).toHaveTextContent("Локальная ФС");
  });
});

describe("DualPanelManager — строка функциональных клавиш (F-bar)", () => {
  it("рендерит F-bar внизу менеджера", async () => {
    await renderReady(makeDeps());
    expect(screen.getByTestId("function-key-bar")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-copy")).toBeInTheDocument();
  });

  it("клик по F5 копирует цель активной (левой) панели в правую (move=false) + reload правой", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!); // выделяем в левой
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    await user.click(screen.getByTestId("fkey-copy"));
    await waitFor(() =>
      expect(deps.copyEntries).toHaveBeenCalledWith(
        { kind: "local" },
        { kind: "local" },
        "/home",
        "/home",
        expect.arrayContaining([expect.objectContaining({ name: "a.txt" })]),
        false,
        expect.anything(),
      ),
    );
    // Приёмник (правая) перезагружается после копирования.
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalled());
  });

  it("клик по F6 перемещает (move=true)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(screen.getByTestId("fkey-move"));
    await waitFor(() => expect(deps.copyEntries).toHaveBeenCalled());
    const call = vi.mocked(deps.copyEntries).mock.calls[0]!;
    expect(call[5]).toBe(true);
  });

  it("клик по F7 создаёт директорию через prompt", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getByTestId("fkey-mkdir"));
    await waitFor(() =>
      expect(deps.makeDir).toHaveBeenCalledWith({ kind: "local" }, "/home/newdir"),
    );
  });

  it("клик по F8 удаляет выделенное после подтверждения", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(screen.getByTestId("fkey-delete"));
    await waitFor(() =>
      expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
    );
  });

  it("клик по F3 открывает просмотрщик для выделенного файла", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await user.click(screen.getByTestId("fkey-view"));
    expect(await screen.findByTestId("file-viewer")).toBeInTheDocument();
  });

  it("без цели view/copy/move/delete отключены, mkdir доступна", async () => {
    await renderReady(makeDeps());
    // Ничего не выделено, курсора нет → hasTarget=false.
    expect(screen.getByTestId("fkey-view")).toBeDisabled();
    expect(screen.getByTestId("fkey-copy")).toBeDisabled();
    expect(screen.getByTestId("fkey-move")).toBeDisabled();
    expect(screen.getByTestId("fkey-delete")).toBeDisabled();
    expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
  });

  it("настройка showFunctionKeyBar=false скрывает F-bar целиком", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      showFunctionKeyBar: false,
    });
    await screen.findAllByTestId("panel-row-a.txt");
    expect(screen.queryByTestId("function-key-bar")).not.toBeInTheDocument();
  });

  it("настраиваемый набор действий F-bar рендерит только выбранные кнопки", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      functionKeyBarActions: ["refresh", "selectAll"],
    });
    await screen.findAllByTestId("panel-row-a.txt");
    expect(screen.getByTestId("fkey-refresh")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-selectAll")).toBeInTheDocument();
    expect(screen.queryByTestId("fkey-view")).not.toBeInTheDocument();
    expect(screen.queryByTestId("fkey-copy")).not.toBeInTheDocument();
  });

  it("клик по кнопке действия вне фиксированной шестёрки (refresh) вызывает reload активной панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      functionKeyBarActions: ["refresh"],
    });
    await screen.findAllByTestId("panel-row-a.txt");
    (deps.loadDir as ReturnType<typeof vi.fn>).mockClear();
    await user.click(screen.getByTestId("fkey-refresh"));
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalled());
  });
});

describe("DualPanelManager — гейтинг удаления/переименования по правам ФС", () => {
  const readOnly = {
    writable: false,
    sticky: false,
    dirUid: 1000,
    currentUid: 1000,
    isRoot: false,
  };
  const writable = { ...readOnly, writable: true };
  // Sticky-каталог чужого владельца: файл с uid 1000 (см. `file()`) свой,
  // а файл с чужим uid трогать нельзя.
  const stickyForeignDir = {
    writable: true,
    sticky: true,
    dirUid: 0,
    currentUid: 1000,
    isRoot: false,
  };

  it("без прав на запись кнопки rename/delete тулбара задизейблены, copy — нет", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() => expect(screen.getAllByTestId("action-rename")[0]!).toBeDisabled());
    expect(screen.getAllByTestId("action-delete")[0]!).toBeDisabled();
    // Копирование не пишет в исходную директорию — не гейтится.
    expect(screen.getAllByTestId("action-copy")[0]!).toBeEnabled();
    expect(screen.getAllByTestId("action-mkdir")[0]!).toBeEnabled();
    expect(screen.getAllByTestId("action-search")[0]!).toBeEnabled();
  });

  it("с правами на запись кнопки rename/delete активны", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(writable)) });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() => expect(screen.getAllByTestId("action-rename")[0]!).toBeEnabled());
    expect(screen.getAllByTestId("action-delete")[0]!).toBeEnabled();
  });

  it("без deps.checkWriteAccess поведение прежнее (permissive)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    expect(deps.checkWriteAccess).toBeUndefined();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    expect(screen.getAllByTestId("action-rename")[0]!).toBeEnabled();
    expect(screen.getAllByTestId("action-delete")[0]!).toBeEnabled();
  });

  it("ошибка проверки прав деградирует в permissive (кнопки активны, без toast)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      checkWriteAccess: vi.fn(() => Promise.reject(new Error("путь исчез"))),
    });
    const onError = vi.fn();
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
    expect(screen.getAllByTestId("action-rename")[0]!).toBeEnabled();
    // Второстепенный запрос не должен спамить toast.
    expect(onError).not.toHaveBeenCalled();
  });

  it("sticky-каталог: своя запись доступна, смешанное выделение с чужой — нет", async () => {
    const user = userEvent.setup();
    // a.txt — uid 1000 (свой), foreign.txt — uid 2000 (чужой).
    const deps = makeDeps({
      loadDir: vi.fn(() =>
        Promise.resolve([file("a.txt"), { ...file("foreign.txt"), uid: 2000 }]),
      ),
      checkWriteAccess: vi.fn(() => Promise.resolve(stickyForeignDir)),
    });
    await renderReady(deps);
    // Только своя запись — доступно.
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() => expect(screen.getAllByTestId("action-rename")[0]!).toBeEnabled());
    // Добавляем чужую в выделение (Ctrl+клик) — вся операция блокируется.
    await user.keyboard("{Control>}");
    await user.click(screen.getAllByTestId("panel-row-foreign.txt")[0]!);
    await user.keyboard("{/Control}");
    await waitFor(() => expect(screen.getAllByTestId("action-rename")[0]!).toBeDisabled());
    expect(screen.getAllByTestId("action-delete")[0]!).toBeDisabled();
  });

  it("F-bar: delete/trash/rename задизейблены без прав, view/copy/mkdir — нет", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      functionKeyBarActions: ["view", "copy", "mkdir", "delete", "trash", "rename"],
    });
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() => expect(screen.getByTestId("fkey-delete")).toBeDisabled());
    expect(screen.getByTestId("fkey-trash")).toBeDisabled();
    expect(screen.getByTestId("fkey-rename")).toBeDisabled();
    expect(screen.getByTestId("fkey-view")).toBeEnabled();
    expect(screen.getByTestId("fkey-copy")).toBeEnabled();
    expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
  });

  it("F-bar гейтится по правам АКТИВНОЙ панели", async () => {
    const user = userEvent.setup();
    // /home read-only, /home/dir — writable.
    const deps = makeDeps({
      checkWriteAccess: vi.fn((_source: PanelSource, path: string) =>
        Promise.resolve(path === "/home" ? readOnly : writable),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      functionKeyBarActions: ["delete"],
    });
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() => expect(screen.getByTestId("fkey-delete")).toBeDisabled());
    // Уводим правую панель в writable-каталог и делаем её активной.
    await user.dblClick(screen.getAllByTestId("panel-row-dir")[1]!);
    await waitFor(() =>
      expect(deps.checkWriteAccess).toHaveBeenCalledWith({ kind: "local" }, "/home/dir"),
    );
    await user.click(screen.getAllByTestId("panel-row-a.txt")[1]!);
    await waitFor(() => expect(screen.getByTestId("fkey-delete")).toBeEnabled());
  });

  it("контекстное меню: rename/delete задизейблены без прав, прочие — нет", async () => {
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
    await renderReady(deps);
    await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");
    await waitFor(() => expect(screen.getByTestId("context-menu-rename")).toBeDisabled());
    expect(screen.getByTestId("context-menu-delete")).toBeDisabled();
    expect(screen.getByTestId("context-menu-properties")).toBeEnabled();
    expect(screen.getByTestId("context-menu-clipCopy")).toBeEnabled();
    // Multi-Rename Tool не гейтится (диалог открывается всегда).
    expect(screen.getByTestId("context-menu-multiRename")).toBeEnabled();
  });

  it("контекстное меню: клик по задизейбленному «Удалить» не вызывает deletePath", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
    await renderReady(deps);
    await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await screen.findByTestId("context-menu");
    await waitFor(() => expect(screen.getByTestId("context-menu-delete")).toBeDisabled());
    await user.click(screen.getByTestId("context-menu-delete"));
    // Задизейбленный родитель не раскрывает подменю и не выполняет действие.
    expect(screen.queryByTestId("context-menu-deletePermanently")).not.toBeInTheDocument();
    expect(deps.deletePath).not.toHaveBeenCalled();
  });

  it("контекстное меню с правами на запись оставляет пункты активными", async () => {
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(writable)) });
    await renderReady(deps);
    await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
    fireEvent.contextMenu(screen.getAllByTestId("panel-row-a.txt")[1]!);
    await screen.findByTestId("context-menu");
    expect(screen.getByTestId("context-menu-delete")).toBeEnabled();
    expect(screen.getByTestId("context-menu-rename")).toBeEnabled();
  });

  it("проверка прав перезапрашивается при навигации панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(writable)) });
    await renderReady(deps);
    await waitFor(() =>
      expect(deps.checkWriteAccess).toHaveBeenCalledWith({ kind: "local" }, "/home"),
    );
    await user.dblClick(screen.getAllByTestId("panel-row-dir")[0]!);
    await waitFor(() =>
      expect(deps.checkWriteAccess).toHaveBeenCalledWith({ kind: "local" }, "/home/dir"),
    );
  });

  // Клавиша и кнопка — одно действие: если кнопка задизейблена по правам, то и
  // шорткат не должен выполнять операцию (иначе UI противоречит сам себе).
  describe("клавиатурные шорткаты гейтятся так же, как кнопки", () => {
    it("F8 не удаляет без прав на запись", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      await user.keyboard("{F8}");
      // Не дошло даже до подтверждения — операция отсечена раньше диалога.
      expect(deps.confirm).not.toHaveBeenCalled();
      expect(deps.deletePath).not.toHaveBeenCalled();
    });

    it("Delete не отправляет в корзину без прав на запись", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      await user.keyboard("{Delete}");
      expect(deps.confirm).not.toHaveBeenCalled();
      expect(deps.trashPath).not.toHaveBeenCalled();
    });

    it("Shift+Delete не удаляет безвозвратно без прав на запись", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      await user.keyboard("{Shift>}{Delete}{/Shift}");
      expect(deps.deletePath).not.toHaveBeenCalled();
    });

    it("Shift+F6 не переименовывает без прав на запись", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      await user.keyboard("{Shift>}{F6}{/Shift}");
      // Диалог переименования не открывается вовсе.
      expect(deps.promptName).not.toHaveBeenCalled();
      expect(deps.renamePath).not.toHaveBeenCalled();
    });

    it("F8 удаляет, когда права есть (гейт не ломает обычный путь)", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(writable)) });
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      await user.keyboard("{F8}");
      await waitFor(() =>
        expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
      );
    });

    it("негейтящиеся шорткаты (F5/Ctrl+M) работают и без прав на запись", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ checkWriteAccess: vi.fn(() => Promise.resolve(readOnly)) });
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      // Копирование не пишет в исходную директорию.
      await user.keyboard("{F5}");
      await waitFor(() => expect(deps.copyEntries).toHaveBeenCalled());
      // Multi-Rename Tool осознанно вне гейтинга — диалог открывается всегда.
      await user.keyboard("{Control>}m{/Control}");
      expect(await screen.findByTestId("multi-rename-dialog")).toBeInTheDocument();
    });

    it("sticky-каталог: F8 по своей записи работает, по чужой — нет", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({
        loadDir: vi.fn(() =>
          Promise.resolve([file("a.txt"), { ...file("foreign.txt"), uid: 2000 }]),
        ),
        checkWriteAccess: vi.fn(() => Promise.resolve(stickyForeignDir)),
      });
      await renderReady(deps);
      // Чужая запись — операция отсечена.
      await user.click(screen.getAllByTestId("panel-row-foreign.txt")[0]!);
      await waitFor(() => expect(deps.checkWriteAccess).toHaveBeenCalled());
      await user.keyboard("{F8}");
      expect(deps.deletePath).not.toHaveBeenCalled();
      // Своя запись в том же sticky-каталоге — удаление проходит.
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await user.keyboard("{F8}");
      await waitFor(() =>
        expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false),
      );
    });

    it("гейт применяется к правам АКТИВНОЙ панели, а не всегда левой", async () => {
      const user = userEvent.setup();
      // /home — read-only, /home/dir — writable.
      const deps = makeDeps({
        checkWriteAccess: vi.fn((_source: PanelSource, path: string) =>
          Promise.resolve(path === "/home" ? readOnly : writable),
        ),
      });
      await renderReady(deps);
      // Уводим правую панель в writable-каталог и делаем её активной.
      await user.dblClick(screen.getAllByTestId("panel-row-dir")[1]!);
      await waitFor(() =>
        expect(deps.checkWriteAccess).toHaveBeenCalledWith({ kind: "local" }, "/home/dir"),
      );
      await user.click(screen.getAllByTestId("panel-row-a.txt")[1]!);
      await user.keyboard("{F8}");
      await waitFor(() =>
        expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/dir/a.txt", false),
      );
    });

    it("без deps.checkWriteAccess шорткаты работают как раньше (permissive)", async () => {
      const user = userEvent.setup();
      const deps = makeDeps();
      await renderReady(deps);
      await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
      await user.keyboard("{F8}");
      await waitFor(() => expect(deps.deletePath).toHaveBeenCalled());
    });
  });
});

describe("DualPanelManager — статус-бар (сводка активной панели)", () => {
  it("рендерит статус-бар внизу менеджера", async () => {
    await renderReady(makeDeps());
    expect(screen.getByTestId("status-bar")).toBeInTheDocument();
  });

  it("без выделения показывает итоги активной панели (1 файл, 1 папка)", async () => {
    // makeDeps().loadDir → [a.txt (file, size 10), dir (directory)].
    await renderReady(makeDeps());
    // Активна левая панель по умолчанию. Ничего не выделено.
    expect(screen.getByTestId("status-bar")).toHaveTextContent(
      "0 Б из 10 Б, файлов: 0 из 1, папок: 0 из 1",
    );
  });

  it("выделение файла в активной панели отражается в статус-баре", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    // Клик по a.txt в левой (активной) панели.
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() =>
      expect(screen.getByTestId("status-bar")).toHaveTextContent(
        "10 Б из 10 Б, файлов: 1 из 1, папок: 0 из 1",
      ),
    );
  });

  it("переключение активной панели меняет статистику на её выделение", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const fileRows = screen.getAllByTestId("panel-row-a.txt");
    // Выделяем в левой панели.
    await user.click(fileRows[0]!);
    await waitFor(() =>
      expect(screen.getByTestId("status-bar")).toHaveTextContent("файлов: 1 из 1"),
    );
    // Кликаем строку правой панели → активной становится правая (её выделение).
    await user.click(fileRows[1]!);
    await waitFor(() =>
      expect(screen.getByTestId("status-bar")).toHaveTextContent(
        "10 Б из 10 Б, файлов: 1 из 1, папок: 0 из 1",
      ),
    );
  });
});

describe("DualPanelManager — эксклюзивное выделение между панелями", () => {
  it("выделение в правой панели сбрасывает выделение левой", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    const fileRows = screen.getAllByTestId("panel-row-a.txt");
    // Выделяем в левой панели.
    await user.click(fileRows[0]!);
    await waitFor(() => expect(fileRows[0]!).toHaveAttribute("aria-selected", "true"));
    // Кликаем в правой панели → активной становится правая, левое выделение сбрасывается.
    await user.click(fileRows[1]!);
    await waitFor(() => expect(fileRows[1]!).toHaveAttribute("aria-selected", "true"));
    await waitFor(() =>
      expect(screen.getAllByTestId("panel-row-a.txt")[0]!).toHaveAttribute(
        "aria-selected",
        "false",
      ),
    );
  });

  it("возврат фокуса на левую панель сбрасывает выделение правой", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    // Выделяем в правой панели.
    await user.click(screen.getAllByTestId("panel-row-a.txt")[1]!);
    await waitFor(() =>
      expect(screen.getAllByTestId("panel-row-a.txt")[1]!).toHaveAttribute("aria-selected", "true"),
    );
    // Кликаем в левой панели → правое выделение сбрасывается.
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    await waitFor(() =>
      expect(screen.getAllByTestId("panel-row-a.txt")[1]!).toHaveAttribute(
        "aria-selected",
        "false",
      ),
    );
  });
});

describe("DualPanelManager — вкладки директорий (folder tabs)", () => {
  it("каждая панель стартует с одной вкладки", async () => {
    await renderReady(makeDeps());
    expect(screen.getByTestId("panel-tab-left-0")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tab-right-0")).toBeInTheDocument();
    // «×» присутствует в DOM (стабильная высота чипа), но недоступен для
    // закрытия при единственной вкладке.
    expect(screen.getByTestId("panel-tab-close-left-0")).toBeDisabled();
  });

  it("Ctrl+T добавляет вкладку активной (левой) панели, правая не задета", async () => {
    await renderReady(makeDeps());
    // Левая активна по умолчанию.
    fireEvent.keyDown(window, { key: "t", ctrlKey: true });
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    // Правая панель по-прежнему с одной вкладкой.
    expect(screen.queryByTestId("panel-tab-right-1")).not.toBeInTheDocument();
  });

  it("Ctrl+T на активной правой панели добавляет вкладку именно ей", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    // Делаем правую панель активной кликом по её строке.
    await user.click(screen.getAllByTestId("panel-row-a.txt")[1]!);
    fireEvent.keyDown(window, { key: "t", ctrlKey: true });
    await waitFor(() => expect(screen.getByTestId("panel-tab-right-1")).toBeInTheDocument());
    expect(screen.queryByTestId("panel-tab-left-1")).not.toBeInTheDocument();
  });

  it("клик по «+» левой панели открывает новую вкладку", async () => {
    const user = userEvent.setup();
    await renderReady(makeDeps());
    await user.click(screen.getByTestId("panel-tab-new-left"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    // Теперь «×» становится доступен для закрытия (вкладок > 1).
    expect(screen.getByTestId("panel-tab-close-left-0")).not.toBeDisabled();
  });

  it("Ctrl+W закрывает активную вкладку, но не последнюю", async () => {
    await renderReady(makeDeps());
    // Открываем вторую вкладку слева.
    fireEvent.keyDown(window, { key: "t", ctrlKey: true });
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    // Ctrl+W закрывает активную (вторую).
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    await waitFor(() => expect(screen.queryByTestId("panel-tab-left-1")).not.toBeInTheDocument());
    expect(screen.getByTestId("panel-tab-left-0")).toBeInTheDocument();
    // Ещё раз Ctrl+W — последняя вкладка не закрывается.
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    expect(screen.getByTestId("panel-tab-left-0")).toBeInTheDocument();
  });

  it("клик по чипу переключает вкладку и активирует её панель", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/home/dir") {
          return Promise.resolve([file("inner")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
    });
    await renderReady(deps);
    // Новая вкладка слева, уводим её внутрь /home/dir.
    await user.click(screen.getByTestId("panel-tab-new-left"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await user.dblClick(screen.getAllByTestId("panel-row-dir")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/dir/"));
    // Клик по первой вкладке — возврат на /home.
    await user.click(screen.getByTestId("panel-tab-left-0"));
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));
  });

  it("F2: выделение сохраняется при переключении вкладок активной панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);

    // Выделяем запись в левой панели (вкладка 0).
    const row = screen.getAllByTestId("panel-row-a.txt")[0]!;
    await user.click(row);
    await waitFor(() => expect(row).toHaveAttribute("aria-selected", "true"));

    // Новая вкладка (чистый вид — выделение сбрасывается).
    await user.click(screen.getByTestId("panel-tab-new-left"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getAllByTestId("panel-row-a.txt")[0]!).toHaveAttribute(
        "aria-selected",
        "false",
      ),
    );

    // Возврат на вкладку 0 — выделение восстановлено (F2).
    await user.click(screen.getByTestId("panel-tab-left-0"));
    await waitFor(() =>
      expect(screen.getAllByTestId("panel-row-a.txt")[0]!).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  });

  it("средний клик по директории открывает её в новой вкладке той же панели", async () => {
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/home/dir") {
          return Promise.resolve([file("inner")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
    });
    await renderReady(deps);
    // Левая панель активна по умолчанию, стартует с одной вкладкой.
    expect(screen.queryByTestId("panel-tab-left-1")).not.toBeInTheDocument();

    fireEvent(
      screen.getAllByTestId("panel-row-dir")[0]!,
      new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }),
    );
    // Новая вкладка появилась и стала активной, панель перешла в /home/dir.
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/dir/"));

    // Исходная вкладка (0) осталась на /home — переключение возвращает путь.
    await userEvent.setup().click(screen.getByTestId("panel-tab-left-0"));
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));
  });

  it("средний клик по директории правой панели открывает вкладку именно у неё, не трогая левую", async () => {
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/home/dir") {
          return Promise.resolve([file("inner")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
    });
    await renderReady(deps);

    fireEvent(
      screen.getAllByTestId("panel-row-dir")[1]!,
      new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }),
    );
    await waitFor(() => expect(screen.getByTestId("panel-tab-right-1")).toBeInTheDocument());
    expect(screen.queryByTestId("panel-tab-left-1")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("path-input-right")).toHaveValue("/home/dir/"));
  });

  it("средний клик по файлу не открывает новую вкладку", async () => {
    await renderReady(makeDeps());
    fireEvent(
      screen.getAllByTestId("panel-row-a.txt")[0]!,
      new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }),
    );
    expect(screen.queryByTestId("panel-tab-left-1")).not.toBeInTheDocument();
  });
});

describe("DualPanelManager — вкладки фильтруются по группе «хост + диск»", () => {
  const disks = [
    { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
    { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
  ];

  function makeDisksDeps(overrides?: Partial<DualPanelDeps>): DualPanelDeps {
    return makeDeps({
      listDisks: vi.fn(() => Promise.resolve(disks)),
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/media/user/USB") {
          return Promise.resolve([file("usb-file"), file("usb-dir", "directory")]);
        }
        if (path === "/media/user/USB/usb-dir") {
          return Promise.resolve([file("inner.txt")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
      ...overrides,
    });
  }

  /** Открывает popover-список дисков панели `side` (0=left, 1=right) кликом по триггеру. */
  async function openDiskMenu(user: ReturnType<typeof userEvent.setup>, side: 0 | 1): Promise<void> {
    await user.click(screen.getAllByTestId("disk-selector-trigger")[side]!);
  }

  it("переход на другой локальный диск открывает ЕГО вкладку и скрывает вкладки исходного диска", async () => {
    const user = userEvent.setup();
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");

    // Новая вкладка слева (дубль /home на диске "/"), затем переходим на USB-диск.
    await user.click(screen.getByTestId("panel-tab-new-left"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/"));

    // Вкладки диска "/" (0 и 1) скрыты — видна только НОВАЯ вкладка USB-диска.
    // Смена диска не утаскивает текущую вкладку в другую группу (иначе её путь
    // был бы затёрт корнем нового диска), а открывает отдельную вкладку.
    expect(screen.queryByTestId("panel-tab-left-0")).not.toBeInTheDocument();
    expect(screen.queryByTestId("panel-tab-left-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("panel-tab-left-2")).toBeInTheDocument();
  });

  it("возврат на диск исходной вкладки снова показывает её вкладки с их путями", async () => {
    const user = userEvent.setup();
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");

    await user.click(screen.getByTestId("panel-tab-new-left"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/"));
    expect(screen.queryByTestId("panel-tab-left-0")).not.toBeInTheDocument();

    // Возврат на диск "/" через селектор дисков: активируется существующая
    // вкладка этого диска со СВОИМ путём (/home), а не корень диска.
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));
    expect(screen.getByTestId("panel-tab-left-0")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument();
    // Вкладка USB-диска снова скрыта (она в другой группе).
    expect(screen.queryByTestId("panel-tab-left-2")).not.toBeInTheDocument();
  });

  it("возврат на диск сохраняет ПУТИ его вкладок (вкладка не превращается в дубль корня)", async () => {
    // Регрессия: смена диска через DiskSelector делала `panel.navigateTo(root)`
    // на ЖИВОЙ панели, утаскивая активную вкладку в группу другого диска и
    // затирая её путь корнем. Вернувшись на исходный диск, пользователь видел
    // вместо вкладки «Program Files» второй дубль корня диска.
    const user = userEvent.setup();
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");

    // Уходим на USB-диск и открываем там вложенную директорию во второй вкладке.
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/"));
    await user.click(screen.getByTestId("panel-tab-new-left"));
    await user.dblClick(await screen.findByTestId("panel-row-usb-dir"));
    await waitFor(() =>
      expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/usb-dir/"),
    );

    // Уходим на корневой диск и возвращаемся обратно на USB.
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);

    // Вкладка вернулась на СВОЙ путь, а не на корень диска, и метки вкладок
    // USB-диска различаются (нет двух одинаковых «USB»).
    await waitFor(() =>
      expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/usb-dir/"),
    );
    const labels = [...screen.getByTestId("panel-tabs-left").querySelectorAll("[role=tab]")].map(
      (el) => el.textContent ?? "",
    );
    expect(labels.some((l) => l.includes("usb-dir"))).toBe(true);
  });

  it("возврат на диск активирует ТУ вкладку, с которой ушли (а не последнюю в списке)", async () => {
    // При нескольких вкладках одного диска пользователь ожидает вернуться
    // туда, где был, а не на последнюю созданную вкладку этого диска.
    const user = userEvent.setup();
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");

    // Диск "/": вкладка0=/home (оставим её активной), вкладка1=/home/dir.
    // `panel-row-dir` есть в обеих панелях — берём строку именно левой.
    await user.click(screen.getByTestId("panel-tab-new-left"));
    await user.dblClick(
      screen.getByTestId("panel-list-left").querySelector('[data-testid="panel-row-dir"]')!,
    );
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/dir/"));
    await user.click(screen.getByTestId("panel-tab-left-0"));
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));

    // Уходим на USB и возвращаемся — должны попасть на вкладку0 (/home).
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/"));
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));
    expect(screen.getByTestId("panel-tab-left-0")).toHaveAttribute("aria-selected", "true");
  });

  it("три диска: каждая группа помнит свою вкладку, пути не смешиваются", async () => {
    const user = userEvent.setup();
    const threeDisks = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
      { name: "NTFS", path: "/media/user/NTFS", mounted: true, device: "/dev/sdc1" },
    ];
    await renderReady(
      makeDisksDeps({
        listDisks: vi.fn(() => Promise.resolve(threeDisks)),
        loadDir: vi.fn((_src: PanelSource, path: string) =>
          Promise.resolve(
            path.startsWith("/media/user/NTFS")
              ? [file("ntfs-dir", "directory")]
              : path.startsWith("/media/user/USB")
                ? [file("usb-dir", "directory")]
                : [file("a.txt"), file("dir", "directory")],
          ),
        ),
      }),
    );
    await screen.findAllByTestId("disk-selector");

    // USB: углубляемся в usb-dir.
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/"));
    await user.dblClick(await screen.findByTestId("panel-row-usb-dir"));
    await waitFor(() =>
      expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/usb-dir/"),
    );

    // NTFS: углубляемся в ntfs-dir.
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/NTFS")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/NTFS/"));
    await user.dblClick(await screen.findByTestId("panel-row-ntfs-dir"));
    await waitFor(() =>
      expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/NTFS/ntfs-dir/"),
    );

    // Обход всех трёх дисков — каждый возвращает СВОЙ путь.
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/"));
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() =>
      expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/usb-dir/"),
    );
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/NTFS")[0]!);
    await waitFor(() =>
      expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/NTFS/ntfs-dir/"),
    );
    // В группе NTFS видна ровно одна вкладка — вкладки других дисков скрыты.
    expect(
      screen.getByTestId("panel-tabs-left").querySelectorAll("[role=tab]"),
    ).toHaveLength(1);
  });

  it("повторный клик по УЖЕ активному диску не сбрасывает путь вкладки в корень", async () => {
    const user = userEvent.setup();
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");
    expect(screen.getByTestId("path-input-left")).toHaveValue("/home/");

    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/")[0]!);
    // Панель осталась в /home — клик по текущему диску не «схлопывает» путь.
    expect(screen.getByTestId("path-input-left")).toHaveValue("/home/");
  });

  it("Ctrl+Tab не переключает на вкладку скрытого (другого) диска", async () => {
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");
    const user = userEvent.setup();

    await user.click(screen.getByTestId("panel-tab-new-left"));
    await waitFor(() => expect(screen.getByTestId("panel-tab-left-1")).toBeInTheDocument());
    await openDiskMenu(user, 0);
    await user.click(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/"));

    // Единственная видимая вкладка (USB) — Ctrl+Tab не должен увести на диск "/".
    fireEvent.keyDown(window, { key: "Tab", ctrlKey: true });
    expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/USB/");
  });

  it("правая панель фильтруется независимо от левой", async () => {
    const user = userEvent.setup();
    await renderReady(makeDisksDeps());
    await screen.findAllByTestId("disk-selector");

    // Переводим ПРАВУЮ панель на USB-диск; левая остаётся на диске "/".
    // Открыт только popover правой панели — единственный пункт в DOM.
    await openDiskMenu(user, 1);
    await user.click(screen.getByTestId("disk-selector-/media/user/USB"));
    await waitFor(() => expect(screen.getByTestId("path-input-right")).toHaveValue("/media/user/USB/"));
    // Левая панель по-прежнему на диске "/" с единственной вкладкой видимой.
    expect(screen.getByTestId("panel-tab-left-0")).toBeInTheDocument();
    expect(screen.getByTestId("path-input-left")).toHaveValue("/home/");
  });
});

describe("DualPanelManager — контекстное меню селектора дисков (Смонтировать/Размонтировать)", () => {
  const disksWithUnmounted = [
    { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
    { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
    { name: "Games", path: "", mounted: false, device: "/dev/sdc1" },
  ];

  function makeMountDeps(overrides?: Partial<DualPanelDeps>): DualPanelDeps {
    return makeDeps({
      listDisks: vi.fn(() => Promise.resolve(disksWithUnmounted)),
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/media/user/Games" || path === "/media/user/USB") {
          return Promise.resolve([file("x")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
      ...overrides,
    });
  }

  it("пункт «Смонтировать» контекстного меню монтирует диск и переходит в него", async () => {
    const user = userEvent.setup();
    const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
    await renderReady(makeMountDeps({ mountDisk }));
    await screen.findAllByTestId("disk-selector");
    await user.click(screen.getAllByTestId("disk-selector-trigger")[0]!);

    fireEvent.contextMenu(screen.getAllByTestId("disk-selector-/dev/sdc1")[0]!, {
      clientX: 5,
      clientY: 5,
    });
    await user.click(await screen.findByTestId("context-menu-mount"));
    expect(mountDisk).toHaveBeenCalledWith("/dev/sdc1");
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/media/user/Games/"));
  });

  it("пункт «Размонтировать» контекстного меню размонтирует диск, не содержащий текущий путь", async () => {
    const user = userEvent.setup();
    const unmountDisk = vi.fn(() => Promise.resolve());
    await renderReady(makeMountDeps({ unmountDisk }));
    await screen.findAllByTestId("disk-selector");
    await user.click(screen.getAllByTestId("disk-selector-trigger")[0]!);

    fireEvent.contextMenu(screen.getAllByTestId("disk-selector-/media/user/USB")[0]!, {
      clientX: 5,
      clientY: 5,
    });
    await user.click(await screen.findByTestId("context-menu-unmount"));
    await waitFor(() => expect(unmountDisk).toHaveBeenCalledWith("/dev/sdb1"));
    // Путь панели не менялся — левая панель была на /home, не на USB.
    expect(screen.getByTestId("path-input-left")).toHaveValue("/home/");
  });

  it("ошибка монтирования/размонтирования показывается toast-предупреждением", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    const mountDisk = vi.fn(() => Promise.reject(new Error("авторизация отклонена")));
    const deps = makeMountDeps({ mountDisk });
    render(<DualPanelManager deps={deps} initialPath="/home" notify={notify} />);
    await screen.findAllByTestId("disk-selector");
    await user.click(screen.getAllByTestId("disk-selector-trigger")[0]!);

    fireEvent.contextMenu(screen.getAllByTestId("disk-selector-/dev/sdc1")[0]!, {
      clientX: 5,
      clientY: 5,
    });
    await user.click(await screen.findByTestId("context-menu-mount"));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("авторизация отклонена", "warning"));
  });
});

describe("DualPanelManager — вертикальный порядок колонки панели", () => {
  const disks = [{ name: "/", path: "/", mounted: true, device: "/dev/sda1" }];

  it("хост-селектор → селектор дисков → вкладки → FilePanel (local-источник)", async () => {
    await renderReady(makeDeps({ listDisks: vi.fn(() => Promise.resolve(disks)) }));
    await screen.findAllByTestId("disk-selector");

    const hostTrigger = screen.getAllByTestId("host-selector-trigger")[0]!;
    const diskSelector = screen.getAllByTestId("disk-selector")[0]!;
    const tab = screen.getAllByTestId("panel-tab-left-0")[0]!;
    const filePanel = screen.getAllByTestId("file-panel-local")[0]!;

    // DOCUMENT_POSITION_FOLLOWING (4) — второй аргумент идёт ПОСЛЕ первого в DOM.
    expect(hostTrigger.compareDocumentPosition(diskSelector) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(diskSelector.compareDocumentPosition(tab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tab.compareDocumentPosition(filePanel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("без дисков (listDisks не задан) панель файлов всё равно рендерится и следует за вкладками", async () => {
    await renderReady(makeDeps());

    expect(screen.queryByTestId("disk-selector")).not.toBeInTheDocument();

    const hostTrigger = screen.getAllByTestId("host-selector-trigger")[0]!;
    const tab = screen.getAllByTestId("panel-tab-left-0")[0]!;
    const filePanel = screen.getAllByTestId("file-panel-local")[0]!;

    expect(hostTrigger.compareDocumentPosition(tab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tab.compareDocumentPosition(filePanel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("DualPanelManager — файловый буфер обмена (Ctrl+C/X/V)", () => {
  it("Ctrl+C затем Ctrl+V копирует (move=false) в текущую директорию", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!); // выделяем в левой
    fireEvent.keyDown(window, { key: "c", ctrlKey: true }); // копировать в буфер
    fireEvent.keyDown(window, { key: "v", ctrlKey: true }); // вставить
    await waitFor(() =>
      expect(deps.copyEntries).toHaveBeenCalledWith(
        { kind: "local" },
        { kind: "local" },
        "/home",
        "/home",
        expect.arrayContaining([expect.objectContaining({ name: "a.txt" })]),
        false,
        expect.anything(),
      ),
    );
  });

  it("Ctrl+X затем Ctrl+V в ту же директорию — no-op (перемещать некуда)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    fireEvent.keyDown(window, { key: "x", ctrlKey: true }); // вырезать
    fireEvent.keyDown(window, { key: "v", ctrlKey: true }); // вставить туда же
    // copyEntries не вызывается — источник и приёмник совпадают.
    expect(deps.copyEntries).not.toHaveBeenCalled();
  });

  it("Ctrl+X затем навигация + Ctrl+V перемещает (move=true)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/home/dir") {
          return Promise.resolve([file("inner")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
    });
    await renderReady(deps);
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!); // выделяем a.txt в левой
    fireEvent.keyDown(window, { key: "x", ctrlKey: true }); // вырезать (источник /home)
    // Уводим активную (левую) панель в /home/dir.
    await user.dblClick(screen.getAllByTestId("panel-row-dir")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/dir/"));
    fireEvent.keyDown(window, { key: "v", ctrlKey: true }); // вставить в /home/dir
    await waitFor(() =>
      expect(deps.copyEntries).toHaveBeenCalledWith(
        { kind: "local" },
        { kind: "local" },
        "/home",
        "/home/dir",
        expect.arrayContaining([expect.objectContaining({ name: "a.txt" })]),
        true,
        expect.anything(),
      ),
    );
  });

  it("Ctrl+V без буфера — no-op", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "v", ctrlKey: true });
    expect(deps.copyEntries).not.toHaveBeenCalled();
  });

  it("Ctrl+C без цели ничего не копирует (последующая вставка — no-op)", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    // Ничего не выделено, курсора нет.
    fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    fireEvent.keyDown(window, { key: "v", ctrlKey: true });
    expect(deps.copyEntries).not.toHaveBeenCalled();
  });

  it("после Ctrl+X вырезанная запись затемняется в панели-источнике", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const row = screen.getAllByTestId("panel-row-a.txt")[0]!;
    await user.click(row);
    fireEvent.keyDown(window, { key: "x", ctrlKey: true });
    await waitFor(() => expect(row.className).toMatch(/cutRow/));
  });

  it("ошибка вставки репортится через onError", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) => {
        if (path === "/home/dir") {
          return Promise.resolve([file("inner")]);
        }
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }),
      copyEntries: vi.fn(() => Promise.reject(new Error("нет доступа"))),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" onError={onError} />);
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    await user.dblClick(screen.getAllByTestId("panel-row-dir")[0]!);
    await waitFor(() => expect(screen.getByTestId("path-input-left")).toHaveValue("/home/dir/"));
    fireEvent.keyDown(window, { key: "v", ctrlKey: true });
    await waitFor(() => expect(onError).toHaveBeenCalledWith("нет доступа"));
  });
});

describe("DualPanelManager — общий тулбар режимов отображения", () => {
  it("тулбар режимов один на обе панели", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    // Единственный общий тулбар (не по одному на панель).
    expect(screen.getAllByTestId("view-mode-toolbar")).toHaveLength(1);
  });

  it("кнопка быстрого доступа больше не рендерится в тулбаре менеджера", async () => {
    await renderReady(makeDeps());
    expect(screen.getByTestId("view-mode-toolbar")).toBeInTheDocument();
    expect(screen.queryByTestId("favorites-button")).not.toBeInTheDocument();
    expect(screen.queryByTestId("history-button")).not.toBeInTheDocument();
  });

  it("переключение режима меняет обе панели", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    // По умолчанию — список: обе панели показывают табличный вид.
    expect(screen.getByTestId("panel-list-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-list-right")).toBeInTheDocument();

    await user.click(screen.getByTestId("view-mode-toolbar-tilesLarge"));

    // Обе панели переключились на плитки, списков больше нет.
    expect(screen.getByTestId("panel-tiles-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tiles-right")).toBeInTheDocument();
    expect(screen.queryByTestId("panel-list-left")).toBeNull();
    expect(screen.queryByTestId("panel-list-right")).toBeNull();
  });
});

describe("DualPanelManager — навигация стрелками в режиме плиток", () => {
  // По умолчанию foldersFirst=true: в sortedEntries директория идёт первой
  // ("dir", затем "a.txt") — курсор двигается в этом порядке.
  it("ArrowRight/ArrowLeft двигают курсор по плиткам", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getByTestId("view-mode-toolbar-tilesSmall"));
    const tileDir = screen.getAllByTestId("panel-tile-dir")[0]!;
    const tileA = screen.getAllByTestId("panel-tile-a.txt")[0]!;
    await user.click(tileDir);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(tileA.className).toMatch(/cursorTile/);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(tileDir.className).toMatch(/cursorTile/);
  });

  it("ArrowDown/ArrowUp в режиме плиток двигают курсор (jsdom без layout — шаг 1)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    await user.click(screen.getByTestId("view-mode-toolbar-tilesSmall"));
    const tileDir = screen.getAllByTestId("panel-tile-dir")[0]!;
    const tileA = screen.getAllByTestId("panel-tile-a.txt")[0]!;
    await user.click(tileDir);
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(tileA.className).toMatch(/cursorTile/);
  });

  it("ArrowLeft/ArrowRight в списочном режиме — no-op", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const rowA = screen.getAllByTestId("panel-row-a.txt")[0]!;
    await user.click(rowA);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(rowA.className).toMatch(/cursorRow/);
    expect(screen.getAllByTestId("panel-row-dir")[0]!.className).not.toMatch(/cursorRow/);
  });

  it("ArrowUp с первой записи ставит курсор на строку «..», ArrowDown возвращает", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);
    const rowDir = screen.getAllByTestId("panel-row-dir")[0]!;
    const rowUp = screen.getAllByTestId("panel-row-..")[0]!;
    await user.click(rowDir);
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(rowUp.className).toMatch(/cursorRow/);
    expect(rowDir.className).not.toMatch(/cursorRow/);
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(rowDir.className).toMatch(/cursorRow/);
    expect(rowUp.className).not.toMatch(/cursorRow/);
  });
});

describe("DualPanelManager — недавние файлы: удаление и перемещение", () => {
  it("F8 записывает действие deleted для удалённого файла", async () => {
    const deps = makeDeps({
      confirm: vi.fn(() => Promise.resolve(true)),
    });
    await renderReady(deps);
    vi.mocked(invoke).mockClear();
    await userEvent.setup().click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    fireEvent.keyDown(window, { key: "F8" });
    await waitFor(() =>
      expect(vi.mocked(invoke)).toHaveBeenCalledWith("recent_files_push", {
        target: { kind: "local", path: "/home/a.txt" },
        action: "deleted",
      }),
    );
    expect(deps.deletePath).toHaveBeenCalledWith({ kind: "local" }, "/home/a.txt", false);
  });

  it("F6 записывает действие moved для перемещённого файла", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    vi.mocked(invoke).mockClear();
    await userEvent.setup().click(screen.getAllByTestId("panel-row-a.txt")[0]!);
    fireEvent.keyDown(window, { key: "F6" });
    await waitFor(() =>
      expect(vi.mocked(invoke)).toHaveBeenCalledWith("recent_files_push", {
        target: { kind: "local", path: "/home/a.txt" },
        action: "moved",
      }),
    );
    expect(deps.copyEntries).toHaveBeenCalledWith(
      { kind: "local" },
      { kind: "local" },
      "/home",
      "/home",
      expect.anything(),
      true,
      expect.anything(),
    );
  });
});

describe("DualPanelManager — избранное (Ctrl+D)", () => {
  // FavoritesDialog использует дефолтные зависимости (services/bookmarks,
  // services/history → invoke("bookmarks_list"/"history_list")), не
  // пробрасываемые через DualPanelDeps — мокаем Tauri IPC напрямую (как и
  // хост-селектор в других тестах этого файла).
  beforeEach(() => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "ssh_list_hosts"
          ? [{ alias: "web", hostname: "10.0.0.1", user: null, port: 22, identityFile: null }]
          : cmd === "bookmarks_list" || cmd === "history_list" || cmd === "recent_files_list"
            ? []
            : undefined,
      ),
    );
  });

  it("Ctrl+D открывает избранное", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    expect(await screen.findByTestId("favorites-dialog")).toBeInTheDocument();
  });

  it("кнопка F-bar hotlist открывает избранное", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(
      <DualPanelManager deps={deps} initialPath="/home" />,
      { functionKeyBarActions: ["hotlist"] },
    );
    await screen.findAllByTestId("panel-row-a.txt");
    await user.click(screen.getByTestId("fkey-hotlist"));
    expect(await screen.findByTestId("favorites-dialog")).toBeInTheDocument();
  });

  it("запоминает активную вкладку между открытиями диалога", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    await renderReady(deps);

    // Первое открытие — переключаем на «Недавние файлы».
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    await screen.findByTestId("favorites-dialog");
    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(screen.getByTestId("hotlist-tab-files")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Закрываем (Escape).
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByTestId("favorites-dialog")).not.toBeInTheDocument(),
    );

    // Второе открытие — должна открыться та же вкладка «Недавние файлы».
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    expect(await screen.findByTestId("hotlist-tab-files")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("открытие local-записи навигирует активную панель и закрывает диалог", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "1", name: "srv", kind: "local", path: "/srv" }]
          : cmd === "history_list" || cmd === "recent_files_list"
            ? []
            : undefined,
      ),
    );
    const user = userEvent.setup();
    const deps = makeDeps({
      loadDir: vi.fn((_source: PanelSource, path: string) =>
        Promise.resolve(path === "/srv" ? [file("srv-file")] : [file("a.txt"), file("dir", "directory")]),
      ),
    });
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    await user.click(await screen.findByTestId("hotlist-bookmark-1"));
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/srv"));
    expect(screen.queryByTestId("favorites-dialog")).not.toBeInTheDocument();
  });

  it("открытие remote-цели с другим alias запускает TOFU-флоу подключения", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "2", name: "prod", kind: "remote", path: "/srv/app", alias: "web" }]
          : cmd === "history_list" || cmd === "recent_files_list"
            ? []
            : undefined,
      ),
    );
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    await user.click(await screen.findByTestId("hotlist-bookmark-2"));
    expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/srv/app"),
    );
    expect(screen.queryByTestId("favorites-dialog")).not.toBeInTheDocument();
  });

  // Граничный случай retryConnection: открытие remote-закладки прошло через
  // connect, но ПЕРВЫЙ листинг целевого пути упал. «Подключиться» не должно
  // отправлять на сервер застывший локальный путь панели (панель осталась на
  // нём, т.к. путь коммитится только успешной загрузкой) — целевой путь
  // закладки сохраняется в pending и применяется при повторном подключении.
  it("reconnect после несостоявшегося открытия remote-закладки открывает путь закладки", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "2", name: "prod", kind: "remote", path: "/srv/app", alias: "web" }]
          : cmd === "history_list" || cmd === "recent_files_list"
            ? []
            : undefined,
      ),
    );
    const user = userEvent.setup();
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    let broken = false;
    const loadDir = vi.fn((source: PanelSource, path: string) => {
      if (source.kind === "local") {
        return Promise.resolve([file("a.txt"), file("dir", "directory")]);
      }
      if (broken) {
        return Promise.reject(new FsError("notFound", "no such file"));
      }
      return Promise.resolve([file(path === "/srv/app" ? "app-file" : "remote-file")]);
    });
    const deps = makeDeps({ connect, loadDir });
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    // Connect проходит, первый листинг целевого пути падает сразу.
    broken = true;
    await user.click(await screen.findByTestId("hotlist-bookmark-2"));
    await waitFor(() => expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String)));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    // Загрузка не удалась — panel.path остался на прежнем local-пути.
    expect(screen.getByTestId("path-input-left")).toHaveValue("/home/");
    vi.mocked(loadDir).mockClear();

    // Повторное подключение: застывший "/home" на сервер не отправляется,
    // целевым остаётся путь закладки.
    broken = false;
    await user.click(screen.getByTestId("panel-reconnect"));
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/srv/app"),
    );
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/home");
    expect(await screen.findByTestId("panel-row-app-file")).toBeInTheDocument();
  });

  it("открытие remote-цели, требующей TOFU-подтверждения, показывает HostKeyPrompt перед переходом", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "2", name: "prod", kind: "remote", path: "/srv/app", alias: "web" }]
          : cmd === "history_list" || cmd === "recent_files_list"
            ? []
            : undefined,
      ),
    );
    const user = userEvent.setup();
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : {
              connected: false,
              hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
              needsPassword: false,
            },
      ),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    await user.click(await screen.findByTestId("hotlist-bookmark-2"));
    expect(await screen.findByTestId("host-key-prompt")).toBeInTheDocument();
    await user.click(screen.getByText("Доверять и подключиться"));
    expect(connect).toHaveBeenCalledWith("web", true, undefined, expect.any(String));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/srv/app"),
    );
  });

  it("открытие цели того же источника, что активная панель — просто навигация, без connect", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "bookmarks_list"
          ? [{ id: "1", name: "srv", kind: "local", path: "/srv" }]
          : cmd === "history_list" || cmd === "recent_files_list"
            ? []
            : undefined,
      ),
    );
    const user = userEvent.setup();
    const connect = vi.fn();
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((_source: PanelSource, path: string) =>
        Promise.resolve(path === "/srv" ? [file("srv-file")] : [file("a.txt"), file("dir", "directory")]),
      ),
    });
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    await user.click(await screen.findByTestId("hotlist-bookmark-1"));
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/srv"));
    expect(connect).not.toHaveBeenCalled();
  });

  it("Escape закрывает избранное", async () => {
    const deps = makeDeps();
    await renderReady(deps);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    await screen.findByTestId("favorites-dialog");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("favorites-dialog")).not.toBeInTheDocument();
  });
});

describe("DualPanelManager — сохранение вкладок после перезапуска (restoreTabsOnStartup)", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("без сохранённой сессии стартует как обычно, даже когда настройка включена", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await screen.findAllByTestId("panel-row-a.txt");
    expect(screen.getByTestId("panel-tabs-left").querySelectorAll("[role=tab]")).toHaveLength(1);
  });

  it("восстанавливает local-вкладки панели без подключения (connect не вызывается)", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [
          { source: { kind: "local" }, path: "/home", pinned: true },
          { source: { kind: "local" }, path: "/other", pinned: false },
        ],
        activeIndex: 1,
      }),
    );
    const connect = vi.fn();
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((_source: PanelSource, path: string) =>
        Promise.resolve(path === "/other" ? [file("other-file")] : [file("a.txt"), file("dir", "directory")]),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    // Активная вкладка сессии (/other) должна загрузиться сразу, без connect
    // (local не требует подключения).
    await screen.findByTestId("panel-row-other-file");
    expect(connect).not.toHaveBeenCalled();
    // Обе вкладки восстановлены (2 чипа в PanelTabsBar), первая закреплена.
    const tabsBar = screen.getByTestId("panel-tabs-left");
    expect(tabsBar.querySelectorAll("[role=tab]")).toHaveLength(2);
    expect(screen.getByTestId("panel-tab-pin-left-0")).toBeInTheDocument();
  });

  it("восстанавливает remote-вкладку панели через успешный bootstrap-connect без промптов", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "web" }, path: "/var/www", pinned: false }],
        activeIndex: 0,
      }),
    );
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await waitFor(() => expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String)));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www"),
    );
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
    expect(screen.queryByTestId("password-prompt")).not.toBeInTheDocument();
  });

  it("bootstrap remote-вкладки, требующей пароль, показывает PasswordPrompt при старте; ввод пароля восстанавливает вкладку", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "web" }, path: "/var/www", pinned: false }],
        activeIndex: 0,
      }),
    );
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : { connected: false, hostKeyDecision: null, needsPassword: true },
      ),
    );
    const setPassword = vi.fn(() => Promise.resolve());
    const deps = makeDeps({
      connect,
      setPassword,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    const user = userEvent.setup();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    expect(await screen.findByTestId("password-prompt")).toBeInTheDocument();
    await user.type(screen.getByTestId("password-prompt-input"), "secret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    await waitFor(() => expect(setPassword).toHaveBeenCalledWith("web", "secret"));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www"),
    );
    expect(screen.queryByTestId("password-prompt")).not.toBeInTheDocument();
  });

  it("отклонение bootstrap HostKeyPrompt оставляет путь/pinned вкладки как есть, панель показывает ошибку с кнопкой «Подключиться»", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "web" }, path: "/var/www", pinned: true }],
        activeIndex: 0,
      }),
    );
    const connect = vi.fn(() =>
      Promise.resolve({
        connected: false,
        hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
        needsPassword: false,
      }),
    );
    const deps = makeDeps({ connect });
    const user = userEvent.setup();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    expect(await screen.findByTestId("host-key-prompt")).toBeInTheDocument();
    await user.click(screen.getByText("Отклонить"));
    expect(screen.queryByTestId("host-key-prompt")).not.toBeInTheDocument();
    // Вкладка остаётся восстановленной (pinned сохранён, чип виден), но
    // листинг не загружен — панель показывает ошибку с кнопкой «Подключиться».
    expect(screen.getByTestId("panel-tab-pin-left-0")).toBeInTheDocument();
    expect(await screen.findByTestId("panel-reconnect")).toBeInTheDocument();
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www");
  });

  it("кнопка «Подключиться» в блоке ошибки повторяет connect и восстанавливает листинг", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "web" }, path: "/var/www", pinned: false }],
        activeIndex: 0,
      }),
    );
    let shouldSucceed = false;
    const connect = vi.fn(() =>
      Promise.resolve(
        shouldSucceed
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : {
              connected: false,
              hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
              needsPassword: false,
            },
      ),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    const user = userEvent.setup();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await screen.findByTestId("host-key-prompt");
    await user.click(screen.getByText("Отклонить"));
    const reconnectButton = await screen.findByTestId("panel-reconnect");
    // До подтверждения листинг заблокирован — реальный loadDir на remote не звался.
    expect(deps.loadDir).not.toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www");
    // Хост стал доверенным (напр. ключ добавлен в known_hosts вне приложения) —
    // повторное подключение проходит сразу и возвращает панель на
    // ВОССТАНОВЛЕННЫЙ путь вкладки, а не на home удалённого пользователя.
    shouldSucceed = true;
    await user.click(reconnectButton);
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www"),
    );
    expect(await screen.findByTestId("panel-row-remote-file")).toBeInTheDocument();
  });

  it("повторное подключение через кнопку заново показывает HostKeyPrompt, если ключ всё ещё не подтверждён", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "web" }, path: "/var/www", pinned: false }],
        activeIndex: 0,
      }),
    );
    const connect = vi.fn((_alias: string, trustUnknown: boolean) =>
      Promise.resolve(
        trustUnknown
          ? { connected: true, hostKeyDecision: null, needsPassword: false }
          : {
              connected: false,
              hostKeyDecision: { decision: "unknown" as const, fingerprint: "SHA256:abc" },
              needsPassword: false,
            },
      ),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? [file("remote-file")] : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    const user = userEvent.setup();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await screen.findByTestId("host-key-prompt");
    await user.click(screen.getByText("Отклонить"));
    await user.click(await screen.findByTestId("panel-reconnect"));
    // Ключ по-прежнему неизвестен — TOFU-диалог показывается снова; после
    // подтверждения листинг грузится на восстановленном пути.
    expect(await screen.findByTestId("host-key-prompt")).toBeInTheDocument();
    await user.click(screen.getByText("Доверять и подключиться"));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www"),
    );
  });

  it("bootstrap подключается к remote-хостам обеих панелей последовательно (максимум 2 диалога)", async () => {
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "web" }, path: "/var/www", pinned: false }],
        activeIndex: 0,
      }),
    );
    localStorage.setItem(
      "duoleaf.session.right",
      JSON.stringify({
        tabs: [{ source: { kind: "remote", alias: "db" }, path: "/etc", pinned: false }],
        activeIndex: 0,
      }),
    );
    const connect = vi.fn(() =>
      Promise.resolve({ connected: true, hostKeyDecision: null, needsPassword: false }),
    );
    const deps = makeDeps({
      connect,
      loadDir: vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote"
            ? [file(`${(source as { alias: string }).alias}-file`)]
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await waitFor(() => expect(connect).toHaveBeenCalledWith("web", false, undefined, expect.any(String)));
    await waitFor(() => expect(connect).toHaveBeenCalledWith("db", false, undefined, expect.any(String)));
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "web" }, "/var/www"),
    );
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "remote", alias: "db" }, "/etc"),
    );
  });

  it("сохраняет сессию вкладок при закреплении/дублировании (round-trip через localStorage)", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await screen.findAllByTestId("panel-row-a.txt");
    fireEvent.contextMenu(screen.getByTestId("panel-tab-left-0"));
    await userEvent.setup().click(screen.getByTestId("context-menu-pin"));
    await waitFor(() => {
      const raw = localStorage.getItem("duoleaf.session.left");
      expect(raw).not.toBeNull();
      const saved = JSON.parse(raw!) as { tabs: { pinned: boolean }[] };
      expect(saved.tabs[0]!.pinned).toBe(true);
    });
  });

  it("восстанавливает вкладки на НЕкорневом локальном диске (диск активной вкладки, а не initialPath)", async () => {
    // Регрессия: панель восстанавливалась на `initialPath` (корневой диск `/`),
    // из-за чего группа вкладок «хост + диск» вычислялась для `/`, и вкладки
    // сохранённой сессии (на USB-диске) не показывались — пользователь видел
    // одну «чужую» вкладку вместо своего списка.
    const disks = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
    ];
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [
          { source: { kind: "local" }, path: "/media/user/USB", pinned: false },
          { source: { kind: "local" }, path: "/media/user/USB/docs", pinned: true },
        ],
        activeIndex: 1,
      }),
    );
    const deps = makeDeps({
      listDisks: vi.fn(() => Promise.resolve(disks)),
      loadDir: vi.fn((_src: PanelSource, path: string) =>
        Promise.resolve(
          path.startsWith("/media/user/USB")
            ? [file("usb-file")]
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    // Активная вкладка сессии — /media/user/USB/docs, панель должна открыться
    // именно на ней (а не на /home с корневого диска).
    await screen.findAllByTestId("panel-row-usb-file");
    await waitFor(() =>
      expect(deps.loadDir).toHaveBeenCalledWith({ kind: "local" }, "/media/user/USB/docs"),
    );
    // Обе вкладки USB-диска видны: группа «хост + диск» совпала с активной.
    await waitFor(() =>
      expect(screen.getByTestId("panel-tabs-left").querySelectorAll("[role=tab]")).toHaveLength(2),
    );
    expect(screen.getByTestId("panel-tab-pin-left-1")).toBeInTheDocument();
  });

  it("в StrictMode (двойной прогон эффектов) панель остаётся на восстановленном пути, а не уходит на initialPath", async () => {
    // Регрессия: `pendingPathRef` расходовался деструктивно при первом чтении,
    // и второй прогон эффекта смены источника (React StrictMode монтирует
    // компоненты дважды в dev) получал `null` → панель уходила на
    // `initialPath`. Для пользователя это выглядело как «сбросился выбранный
    // диск, не видно списка сохранённых вкладок».
    const disks = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
    ];
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [
          { source: { kind: "local" }, path: "/media/user/USB", pinned: false },
          { source: { kind: "local" }, path: "/media/user/USB/docs", pinned: false },
        ],
        activeIndex: 1,
      }),
    );
    const deps = makeDeps({
      listDisks: vi.fn(() => Promise.resolve(disks)),
      loadDir: vi.fn((_src: PanelSource, path: string) =>
        Promise.resolve(
          path.startsWith("/media/user/USB")
            ? [file("usb-file")]
            : [file("a.txt"), file("dir", "directory")],
        ),
      ),
    });
    render(
      <StrictMode>
        <DualPanelManager deps={deps} initialPath="/home" />
      </StrictMode>,
      { restoreTabsOnStartup: true },
    );
    await screen.findAllByTestId("panel-row-usb-file");
    // Обе вкладки USB-диска остаются видимыми — группа «хост + диск» посчитана
    // для восстановленного диска, а не для корневого.
    await waitFor(() =>
      expect(screen.getByTestId("panel-tabs-left").querySelectorAll("[role=tab]")).toHaveLength(2),
    );
    // И ЛЕВАЯ панель не «сползла» обратно на initialPath после второго прогона
    // (правая панель без сохранённой сессии остаётся на /home — это нормально,
    // поэтому проверка ограничена списком именно левой панели).
    const leftList = screen.getByTestId("panel-list-left");
    expect(leftList.querySelector('[data-testid="panel-row-usb-file"]')).not.toBeNull();
    expect(leftList.querySelector('[data-testid="panel-row-a.txt"]')).toBeNull();
  });

  it("сбой загрузки восстановленного пути НЕ затирает сохранённую сессию (диск не теряется)", async () => {
    // Регрессия: `usePanel` коммитит путь только на успешную загрузку, поэтому
    // при недоступном сохранённом пути (диск ещё не смонтирован, каталог
    // удалён) панель остаётся на `initialPath` — и persist-эффект записывал
    // ЭТОТ путь в сессию. Следующий запуск открывался на корневом диске, а
    // вкладки сохранённого диска пропадали из виду (группа «хост + диск»
    // считалась для другого диска) — «при перезагрузке не сохраняется выбранный
    // диск, не вижу списка последних открытых вкладок».
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [
          { source: { kind: "local" }, path: "/media/user/USB", pinned: false },
          { source: { kind: "local" }, path: "/media/user/USB/docs", pinned: false },
        ],
        activeIndex: 1,
      }),
    );
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) =>
        path.startsWith("/media")
          ? Promise.reject(new FsError("notFound", "нет такого пути"))
          : Promise.resolve([file("a.txt"), file("dir", "directory")]),
      ),
      listDisks: vi.fn(() =>
        Promise.resolve([{ name: "/", path: "/", mounted: true, device: "/dev/sda1" }]),
      ),
    });
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    await screen.findAllByTestId("panel-row-a.txt");
    await waitFor(() => {
      const raw = localStorage.getItem("duoleaf.session.left");
      expect(raw).not.toBeNull();
      const saved = JSON.parse(raw!) as { tabs: { path: string }[] };
      // Сохранённые пути остались нетронутыми — при следующем запуске диск и
      // список вкладок восстановятся.
      expect(saved.tabs.map((t) => t.path)).toEqual([
        "/media/user/USB",
        "/media/user/USB/docs",
      ]);
    });
  });

  it("после успешной загрузки восстановленной вкладки навигация снова обновляет сохранённый путь", async () => {
    // Обратная сторона предыдущего теста: «заморозка» пути действует только до
    // первой успешной загрузки — дальше сессия обязана следовать за навигацией.
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "local" }, path: "/media/user/USB", pinned: false }],
        activeIndex: 0,
      }),
    );
    const deps = makeDeps({
      loadDir: vi.fn((_src: PanelSource, path: string) =>
        Promise.resolve(
          path === "/media/user/USB"
            ? [file("docs", "directory")]
            : path === "/media/user/USB/docs"
              ? [file("inner.txt")]
              : [file("a.txt"), file("dir", "directory")],
        ),
      ),
      listDisks: vi.fn(() =>
        Promise.resolve([
          { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
          { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
        ]),
      ),
    });
    const user = userEvent.setup();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: true,
    });
    // Вкладка восстановилась и успешно загрузилась.
    const row = await screen.findByTestId("panel-row-docs");
    await user.dblClick(row);
    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem("duoleaf.session.left")!) as {
        tabs: { path: string }[];
      };
      expect(saved.tabs[0]!.path).toBe("/media/user/USB/docs");
    });
  });

  it("без настройки (restoreTabsOnStartup: false) изменения вкладок НЕ пишутся в localStorage", async () => {
    const deps = makeDeps();
    render(<DualPanelManager deps={deps} initialPath="/home" />, {
      restoreTabsOnStartup: false,
    });
    await screen.findAllByTestId("panel-row-a.txt");
    await userEvent.setup().click(screen.getByTestId("panel-tab-new-left"));
    expect(localStorage.getItem("duoleaf.session.left")).toBeNull();
  });
});

describe("DualPanelManager — Phone Link", () => {
  const runningStatus = {
    running: true,
    port: 53123,
    host: "pc",
    root: "/home",
    tvPairingCode: "ABCD-EFGH",
    idleSecs: 0,
    endpoints: [],
    tlsFingerprint: null,
  };

  it("duoleafLinkOpen рендерит диалог с целью активной локальной панели", async () => {
    const deps = makeDeps();
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        duoleafLinkOpen
        onDuoleafLinkClose={vi.fn()}
      />,
    );
    await screen.findAllByTestId("panel-row-a.txt");
    expect(await screen.findByTestId("duoleaf-link-dialog")).toBeInTheDocument();
    // Дефолтная цель — путь активной панели (persists нет, панель local).
    expect(screen.getByTestId("duoleaf-link-target")).toHaveValue("/home");
  });

  it("duoleafLinkOpen использует текущий путь панели вместо последней сохранённой цели", async () => {
    localStorage.clear();
    localStorage.setItem("duoleaf.link.target", "/tmp/last-used");
    const deps = makeDeps();
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        duoleafLinkOpen
        onDuoleafLinkClose={vi.fn()}
      />,
    );
    await screen.findAllByTestId("panel-row-a.txt");
    expect(await screen.findByTestId("duoleaf-link-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("duoleaf-link-target")).toHaveValue("/home");
    localStorage.removeItem("duoleaf.link.target");
  });

  it("uploadDone в папке панели перезагружает локальную панель", async () => {
    const deps = makeDeps();
    const invokeMock = vi.mocked(invoke);
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "duoleaf_link_status"
          ? runningStatus
          : cmd === "ssh_list_hosts" || cmd === "bookmarks_list" || cmd === "history_list"
            ? []
            : undefined,
      ),
    );
    let handler: ((e: { payload: unknown }) => void) | undefined;
    vi.mocked(listen).mockImplementation(
      ((event: string, h: (e: { payload: unknown }) => void) => {
        if (event === "duoleafLink://event") {
          handler = h;
        }
        return Promise.resolve(() => {});
      }) as unknown as typeof listen,
    );
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        duoleafLinkOpen
        onDuoleafLinkClose={vi.fn()}
      />,
    );
    // Статус применён: канал running с корнем /home.
    expect(await screen.findByText(/Канал запущен/)).toBeInTheDocument();
    const before = (deps.loadDir as ReturnType<typeof vi.fn>).mock.calls.length;
    handler?.({
      payload: { kind: "uploadDone", id: "x1", name: "f.bin", finalName: "f.bin", bytes: 1 },
    });
    await waitFor(() => {
      const after = (deps.loadDir as ReturnType<typeof vi.fn>).mock.calls.length;
      expect(after).toBeGreaterThan(before);
    });
  });

  it("цель применяется в другом пути — панель не перезагружается", async () => {
    const deps = makeDeps();
    const invokeMock = vi.mocked(invoke);
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "duoleaf_link_status"
          ? { ...runningStatus, root: "/tmp/other" }
          : cmd === "ssh_list_hosts" || cmd === "bookmarks_list" || cmd === "history_list"
            ? []
            : undefined,
      ),
    );
    let handler: ((e: { payload: unknown }) => void) | undefined;
    vi.mocked(listen).mockImplementation(
      ((event: string, h: (e: { payload: unknown }) => void) => {
        if (event === "duoleafLink://event") {
          handler = h;
        }
        return Promise.resolve(() => {});
      }) as unknown as typeof listen,
    );
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        duoleafLinkOpen
        onDuoleafLinkClose={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Канал запущен/)).toBeInTheDocument();
    const before = (deps.loadDir as ReturnType<typeof vi.fn>).mock.calls.length;
    handler?.({
      payload: { kind: "uploadDone", id: "x2", name: "f.bin", finalName: "f.bin", bytes: 1 },
    });
    // Панель показывает /home, приём шёл в /tmp/other — reload не нужен.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const after = (deps.loadDir as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(after).toBe(before);
  });

  it("применённая цель персистится в localStorage", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const deps = makeDeps();
    const invokeMock = vi.mocked(invoke);
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "duoleaf_link_status"
          ? runningStatus
          : cmd === "duoleaf_link_set_root"
            ? { ...runningStatus, root: "/tmp/new" }
            : cmd === "ssh_list_hosts" || cmd === "bookmarks_list" || cmd === "history_list"
              ? []
              : undefined,
      ),
    );
    render(
      <DualPanelManager
        deps={deps}
        initialPath="/home"
        duoleafLinkOpen
        onDuoleafLinkClose={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Канал запущен/)).toBeInTheDocument();
    // Смена цели кнопкой «Применить» — пользовательский выбор, он персистится.
    const input = await screen.findByTestId("duoleaf-link-target");
    await user.clear(input);
    await user.type(input, "/tmp/new");
    await user.click(screen.getByTestId("duoleaf-link-apply"));
    await waitFor(() => {
      expect(localStorage.getItem("duoleaf.link.target")).toBe("/tmp/new");
    });
    await waitFor(() => {
      expect(localStorage.getItem("duoleaf.link.targetHistory")).toBe(
        JSON.stringify(["/tmp/new"]),
      );
    });
  });
});

describe("DualPanelManager — сайдбар дефолтных папок", () => {
  function dirStat(_source: PanelSource, path: string): Promise<FileEntry> {
    return Promise.resolve(file(path.split("/").pop() ?? path, "directory"));
  }

  function sidebarDeps(): DualPanelDeps {
    return makeDeps({
      localHomeDir: () => Promise.resolve("/home"),
      statPath: vi.fn(dirStat),
    });
  }

  it("у каждой панели своя кнопка сайдбара в её тулбаре", async () => {
    const user = userEvent.setup();
    await renderReady(sidebarDeps());
    expect(screen.getByTestId("sidebar-toggle-left")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-toggle-right")).toBeInTheDocument();
    // Сайдбар смонтирован всегда (для анимации сворачивания), но закрыт:
    // контейнер есть, пунктов нет (закрытый не ходит в ФС), класс-модификатор.
    expect(screen.getByTestId("panel-sidebar-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-sidebar-right")).toBeInTheDocument();
    expect(screen.queryByTestId("sidebar-item-left-home")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sidebar-item-right-home")).not.toBeInTheDocument();
    expect(screen.getByTestId("panel-sidebar-left").className).toMatch(/sidebarClosed/);
    expect(screen.getByTestId("panel-sidebar-right").className).toMatch(/sidebarClosed/);

    await user.click(screen.getByTestId("sidebar-toggle-left"));
    expect(await screen.findByTestId("sidebar-item-left-home")).toBeInTheDocument();
    expect(screen.getByTestId("panel-sidebar-left").className).not.toMatch(/sidebarClosed/);
    // Сайдбары независимы: правый остаётся закрытым.
    expect(screen.getByTestId("panel-sidebar-right").className).toMatch(/sidebarClosed/);
    expect(screen.queryByTestId("sidebar-item-right-home")).not.toBeInTheDocument();

    // Кнопка правой панели открывает её сайдбар, не трогая левый.
    await user.click(screen.getByTestId("sidebar-toggle-right"));
    expect(await screen.findByTestId("sidebar-item-right-home")).toBeInTheDocument();
    expect(screen.getByTestId("panel-sidebar-right").className).not.toMatch(/sidebarClosed/);
    expect(screen.getByTestId("panel-sidebar-left").className).not.toMatch(/sidebarClosed/);

    // В РАЗВЁНУТОМ виде кнопка скрытия живёт ВНУТРИ сайдбара (шапка сверху),
    // а кнопки в тулбарах исчезают (не дублируем управление).
    expect(screen.queryByTestId("sidebar-toggle-left")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sidebar-toggle-right")).not.toBeInTheDocument();
    expect(screen.getByTestId("sidebar-close-left")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-close-right")).toBeInTheDocument();

    // Внутренняя кнопка правого сайдбара закрывает только его.
    await user.click(screen.getByTestId("sidebar-close-right"));
    await waitFor(() =>
      expect(screen.getByTestId("panel-sidebar-right").className).toMatch(/sidebarClosed/),
    );
    expect(screen.getByTestId("panel-sidebar-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-sidebar-left").className).not.toMatch(/sidebarClosed/);
    expect(screen.getByTestId("sidebar-item-left-home")).toBeInTheDocument();
    // Левый сайдбар закрываем его же внутренней кнопкой.
    await user.click(screen.getByTestId("sidebar-close-left"));
    await waitFor(() =>
      expect(screen.getByTestId("panel-sidebar-left").className).toMatch(/sidebarClosed/),
    );
    // Обе панели снова закрыты: кнопки открытия вернулись в тулбары.
    expect(screen.getByTestId("sidebar-toggle-left")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-toggle-right")).toBeInTheDocument();
    // Внутренние кнопки скрытия остаются в DOM (сайдбар смонтирован для
    // анимации), но закрытый сайдбар inert — subtree недоступен.
    expect(screen.getByTestId("panel-sidebar-left")).toHaveAttribute("inert");
    expect(screen.getByTestId("panel-sidebar-right")).toHaveAttribute("inert");
  });

  it("клик по дефолтной папке навигирует свою панель на её путь", async () => {
    const user = userEvent.setup();
    // Локаций сайдбара: конфиг user-dirs в тестовой среде нет (readTextFile
    // не задан → дефолт падает → null), поэтому fallback-листинг home должен
    // содержать известную папку (русское имя, как на локализованных системах).
    const loadDir = vi.fn((_source: PanelSource, path: string) =>
      Promise.resolve(
        path === "/home"
          ? [file("a.txt"), file("Документы", "directory")]
          : [file("a.txt")],
      ),
    );
    const deps = makeDeps({
      loadDir,
      localHomeDir: () => Promise.resolve("/home"),
      statPath: vi.fn(dirStat),
    });
    await renderReady(deps);

    await user.click(screen.getByTestId("sidebar-toggle-left"));
    await user.click(await screen.findByTestId("sidebar-item-left-documents"));
    await waitFor(() =>
      expect(loadDir).toHaveBeenCalledWith({ kind: "local" }, "/home/Документы"),
    );
  });
});
