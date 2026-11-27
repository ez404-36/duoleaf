import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { PanelController, PanelSnapshot } from "@/hooks/usePanel";
import { FsError } from "@/types/fsError";
import { renderWithProviders } from "@/test/renderWithProviders";
import { loadColumnConfig } from "@/settings/panelColumns";
import { FilePanel } from "./FilePanel";

/**
 * Клик неосновной кнопкой мыши (`button`, MouseEvent.button — 1 = средняя/
 * колесо). `fireEvent` из `@testing-library/dom` не имеет встроенного
 * `auxClick` (в отличие от `click`/`dblClick`), поэтому событие собирается
 * напрямую через нативный конструктор `MouseEvent`.
 */
function fireAuxClick(element: Element, button = 1): void {
  fireEvent(
    element,
    new MouseEvent("auxclick", { bubbles: true, cancelable: true, button }),
  );
}

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 1024,
    uid: 1000,
    gid: 1000,
    permissions: 0o644,
    atime: 100,
    mtime: 1_609_459_200,
    birthtime: 1_609_459_200,
  };
}

function makeController(overrides?: Partial<PanelController>): PanelController {
  const entries = overrides?.entries ?? [file("a.txt"), file("dir", "directory")];
  return {
    source: { kind: "local" },
    path: overrides?.path ?? "/home",
    entries,
    sortedEntries: overrides?.sortedEntries ?? entries,
    sort: { key: "name", dir: "asc" },
    selected: overrides?.selected ?? new Set(),
    loading: false,
    error: overrides?.error ?? null,
    cursor: overrides?.cursor ?? null,
    filter: overrides?.filter ?? "",
    filterFocusRequest: overrides?.filterFocusRequest ?? 0,
    reloadGeneration: 0,
    canGoBack: false,
    canGoForward: false,
    reload: vi.fn(() => Promise.resolve()),
    navigateInto: vi.fn(() => Promise.resolve()),
    navigateUp: vi.fn(() => Promise.resolve()),
    navigateTo: vi.fn(() => Promise.resolve()),
    navigateFresh: vi.fn(() => Promise.resolve()),
    navigateBack: vi.fn(() => Promise.resolve()),
    navigateForward: vi.fn(() => Promise.resolve()),
    setSort: vi.fn(),
    applySort: vi.fn(),
    snapshot: vi.fn(
      (): PanelSnapshot => ({
        source: { kind: "local" },
        path: "/home",
        entries,
        sort: { key: "name", dir: "asc" },
        selected: new Set(),
        cursor: null,
        filter: "",
        backStack: [],
        forwardStack: [],
        anchor: null,
      }),
    ),
    restore: vi.fn(),
    setCursor: vi.fn(),
    moveCursor: vi.fn(),
    setFilter: vi.fn(),
    clearFilter: vi.fn(),
    requestFilterFocus: vi.fn(),
    toggleSelected: vi.fn(),
    selectOnly: vi.fn(),
    selectRange: vi.fn(),
    selectAll: vi.fn(),
    clearSelection: vi.fn(),
    selectedEntries: vi.fn(() => []),
    ...overrides,
  };
}

describe("FilePanel", () => {
  it("при открытом сайдбаре компактный грид: сжата последняя колонка, не имя", () => {
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} sidebarOpen />,
    );
    const header = screen.getByTestId("panel-columns");
    // mtime 170 − 180 → кламп до 48px; имя остаётся гибким.
    expect(header.style.gridTemplateColumns).toContain("48px");
    expect(header.style.gridTemplateColumns).toContain("100px");
    expect(header.style.gridTemplateColumns).toContain("110px");
    expect(header.style.gridTemplateColumns).toContain(
      `minmax(40px, 1fr)`,
    );
  });

  beforeEach(() => {
    localStorage.clear();
  });

  it("рендерит путь и записи", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByTestId("path-input-local")).toHaveValue("/home/");
    expect(screen.getByTestId("panel-row-a.txt")).toBeInTheDocument();
    expect(screen.getByTestId("panel-row-dir")).toBeInTheDocument();
  });

  it("connectingSource заменяет контент панели лоадером подключения к remote-хосту", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        connectingSource={{ kind: "remote", alias: "web" }}
      />,
    );
    // Лоадер: спиннер + текст «Подключение к {alias}…».
    expect(screen.getByTestId("panel-connecting-right")).toHaveTextContent("Подключение к web…");
    expect(screen.getByTestId("panel-connecting-spinner-right")).toBeInTheDocument();
    // Старый листинг скрыт на время подключения.
    expect(screen.queryByTestId("panel-list-right")).not.toBeInTheDocument();
  });

  it("без connectingSource лоадер подключения не рендерится", () => {
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} idSuffix="right" />,
    );
    expect(screen.queryByTestId("panel-connecting-right")).not.toBeInTheDocument();
    expect(screen.getByTestId("panel-list-right")).toBeInTheDocument();
  });

  it("без onCancelConnecting бейдж подключения без кнопки отмены", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        connectingSource={{ kind: "remote", alias: "web" }}
      />,
    );
    expect(screen.queryByTestId("panel-connecting-cancel-right")).not.toBeInTheDocument();
  });

  it("кнопка «Отмена» в бейдже подключения вызывает onCancelConnecting", async () => {
    const user = userEvent.setup();
    const onCancelConnecting = vi.fn();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        connectingSource={{ kind: "remote", alias: "web" }}
        onCancelConnecting={onCancelConnecting}
      />,
    );
    await user.click(screen.getByTestId("panel-connecting-cancel-right"));
    expect(onCancelConnecting).toHaveBeenCalledTimes(1);
  });

  it("показывает размер, права, дату", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByText("1 Кб")).toBeInTheDocument();
    expect(screen.getAllByText("rw-r--r--").length).toBeGreaterThan(0);
  });

  it("рендерит kind-фолбэк иконку для записей без известного расширения", () => {
    // Имена без расширения (и не спец-имена) → монохромный kind-фолбэк.
    const entries = [
      file("noext", "file"),
      file("dir", "directory"),
      file("link", "symlink"),
      file("sock", "other"),
    ];
    renderWithProviders(
      <FilePanel panel={makeController({ entries })} active onActivate={vi.fn()} />,
    );
    expect(screen.getByTestId("file-icon-file")).toBeInTheDocument();
    expect(screen.getByTestId("file-icon-directory")).toBeInTheDocument();
    expect(screen.getByTestId("file-icon-symlink")).toBeInTheDocument();
    expect(screen.getByTestId("file-icon-other")).toBeInTheDocument();
  });

  it("рендерит цветную иконку по расширению; файл без расширения — фолбэк", () => {
    const entries = [file("main.ts", "file"), file("plain", "file")];
    renderWithProviders(
      <FilePanel panel={makeController({ entries })} active onActivate={vi.fn()} />,
    );
    // main.ts → цветной ассет (typescript); plain → монохромный фолбэк file.
    expect(screen.getByTestId("file-icon-ext-typescript")).toBeInTheDocument();
    expect(screen.getByTestId("file-icon-file")).toBeInTheDocument();
  });

  it("имя директории рендерится без префикса «/» (иконка заменила его)", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    const dirRow = screen.getByTestId("panel-row-dir");
    // Имя присутствует, но без ведущего слэша (иконка заменила текстовый префикс).
    expect(dirRow).toHaveTextContent("dir");
    expect(dirRow.textContent?.includes("/dir")).toBe(false);
  });

  it("директория показывает <DIR>, если countDir не задан", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByText("<DIR>")).toBeInTheDocument();
  });

  it("директория показывает количество объектов после подсчёта (countDir задан)", async () => {
    const countDir = vi.fn(() => Promise.resolve(3));
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} countDir={countDir} />,
    );
    // До резолва промиса — всё ещё <DIR> (не блокирует рендер).
    expect(screen.getByText("<DIR>")).toBeInTheDocument();
    expect(await screen.findByText("3 объекта")).toBeInTheDocument();
    expect(countDir).toHaveBeenCalledWith("/home/dir");
  });

  it("countDir не вызывается для файлов, только для директорий", async () => {
    const countDir = vi.fn(() => Promise.resolve(0));
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} countDir={countDir} />,
    );
    await screen.findByText("0 объектов");
    expect(countDir).not.toHaveBeenCalledWith("/home/a.txt");
  });

  it("после удаления содержимого папки родитель показывает свежий счётчик (без «Обновить»)", async () => {
    // Воспроизведение бага: посчитали /parent/folder, вошли внутрь, удалили
    // всё, вернулись наверх — колонка «Размер» не должна показывать старое
    // значение: листинг самой папки (0 записей) перекрывает кэш.
    const countDir = vi.fn((path: string) =>
      path === "/parent/folder" ? Promise.resolve(5) : Promise.resolve(0),
    );
    const dirEntry = file("folder", "directory");
    const inParent = makeController({
      path: "/parent",
      entries: [dirEntry],
      sortedEntries: [dirEntry],
    });
    const insideEmpty = makeController({
      path: "/parent/folder",
      entries: [],
      sortedEntries: [],
    });
    const backInParent = makeController({
      path: "/parent",
      entries: [dirEntry],
      sortedEntries: [dirEntry],
    });
    const { rerender } = renderWithProviders(
      <FilePanel panel={inParent} active onActivate={vi.fn()} countDir={countDir} />,
    );
    expect(await screen.findByText("5 объектов")).toBeInTheDocument();

    // Вошли в опустевшую папку (успешный листинг: 0 записей).
    rerender(<FilePanel panel={insideEmpty} active onActivate={vi.fn()} countDir={countDir} />);

    // Вернулись наверх: 0, а не закэшированная «пятёрка»; повторного запроса
    // не потребовалось — значение взято из листинга самой папки.
    rerender(<FilePanel panel={backInParent} active onActivate={vi.fn()} countDir={countDir} />);
    expect(await screen.findByText("0 объектов")).toBeInTheDocument();
    expect(countDir).toHaveBeenCalledTimes(1);
  });

  it("пустое состояние", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController({ entries: [], sortedEntries: [] })}
        active
        onActivate={vi.fn()}
      />,
    );
    expect(screen.getByText("Директория пуста.")).toBeInTheDocument();
  });

  it("ошибка с известным кодом показывается переводом, а не техтекстом ОС", () => {
    // Регрессия бага: пользователь видел «ошибка ввода-вывода: Отказано в
    // доступе (os error 13)» — дамп io::Error в локали ОС мимо i18n.
    const error = new FsError(
      "permissionDenied",
      "ошибка ввода-вывода: Отказано в доступе (os error 13)",
    );
    renderWithProviders(
      <FilePanel panel={makeController({ error })} active onActivate={vi.fn()} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("os error 13");
  });

  it("ошибка с кодом other показывается своим техническим текстом", () => {
    // Категории нет — терять диагностическую информацию нельзя.
    const error = new FsError("other", "нет активной сессии для web");
    renderWithProviders(
      <FilePanel panel={makeController({ error })} active onActivate={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("нет активной сессии для web");
  });

  describe("кнопка «Подключиться» (onReconnect) при ошибке remote-панели", () => {
    it("показывается для remote-источника с ошибкой, если onReconnect задан", () => {
      const error = new FsError("other", "нет активной сессии для web");
      const panel = makeController({ error, source: { kind: "remote", alias: "web" } });
      renderWithProviders(
        <FilePanel panel={panel} active onActivate={vi.fn()} onReconnect={vi.fn()} />,
      );
      expect(screen.getByTestId("panel-reconnect")).toHaveTextContent("Подключиться");
    });

    it("не показывается для local-источника, даже если onReconnect задан", () => {
      const error = new FsError("other", "какая-то ошибка");
      const panel = makeController({ error, source: { kind: "local" } });
      renderWithProviders(
        <FilePanel panel={panel} active onActivate={vi.fn()} onReconnect={vi.fn()} />,
      );
      expect(screen.queryByTestId("panel-reconnect")).not.toBeInTheDocument();
    });

    it("не показывается без onReconnect, даже для remote-источника с ошибкой", () => {
      const error = new FsError("other", "нет активной сессии для web");
      const panel = makeController({ error, source: { kind: "remote", alias: "web" } });
      renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
      expect(screen.queryByTestId("panel-reconnect")).not.toBeInTheDocument();
    });

    it("не показывается без ошибки, даже для remote-источника с onReconnect", () => {
      const panel = makeController({ error: null, source: { kind: "remote", alias: "web" } });
      renderWithProviders(
        <FilePanel panel={panel} active onActivate={vi.fn()} onReconnect={vi.fn()} />,
      );
      expect(screen.queryByTestId("panel-reconnect")).not.toBeInTheDocument();
    });

    it("клик по кнопке вызывает onReconnect", async () => {
      const user = userEvent.setup();
      const onReconnect = vi.fn();
      const error = new FsError("other", "нет активной сессии для web");
      const panel = makeController({ error, source: { kind: "remote", alias: "web" } });
      renderWithProviders(
        <FilePanel panel={panel} active onActivate={vi.fn()} onReconnect={onReconnect} />,
      );
      await user.click(screen.getByTestId("panel-reconnect"));
      expect(onReconnect).toHaveBeenCalledTimes(1);
    });
  });

  it("обычный клик по записи заменяет выделение ею и ставит курсор", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByTestId("panel-row-a.txt"));
    expect(panel.setCursor).toHaveBeenCalledWith("a.txt");
    expect(panel.selectOnly).toHaveBeenCalledWith("a.txt");
    expect(panel.toggleSelected).not.toHaveBeenCalled();
  });

  it("Ctrl+клик переключает выделение только этой записи (не заменяет)", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.keyboard("[ControlLeft>]");
    await user.click(screen.getByTestId("panel-row-a.txt"));
    await user.keyboard("[/ControlLeft]");
    expect(panel.toggleSelected).toHaveBeenCalledWith("a.txt");
    expect(panel.selectOnly).not.toHaveBeenCalled();
  });

  it("Shift+клик выделяет диапазон от якоря", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.keyboard("[ShiftLeft>]");
    await user.click(screen.getByTestId("panel-row-dir"));
    await user.keyboard("[/ShiftLeft]");
    expect(panel.selectRange).toHaveBeenCalledWith("dir", false);
  });

  it("Ctrl+Shift+клик выделяет диапазон, объединяя с текущим выделением", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.keyboard("[ControlLeft>][ShiftLeft>]");
    await user.click(screen.getByTestId("panel-row-dir"));
    await user.keyboard("[/ShiftLeft][/ControlLeft]");
    expect(panel.selectRange).toHaveBeenCalledWith("dir", true);
  });

  it("двойной клик по директории навигирует внутрь", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.dblClick(screen.getByTestId("panel-row-dir"));
    expect(panel.navigateInto).toHaveBeenCalled();
  });

  it("строка «..» рендерится первой в списке, если путь не корень", () => {
    renderWithProviders(<FilePanel panel={makeController({ path: "/home" })} active onActivate={vi.fn()} />);
    const list = screen.getByTestId("panel-list-local");
    const rows = list.querySelectorAll("li");
    expect(rows[0]).toBe(screen.getByTestId("panel-row-.."));
  });

  it("строка «..» не рендерится в корне ФС", () => {
    renderWithProviders(<FilePanel panel={makeController({ path: "/" })} active onActivate={vi.fn()} />);
    expect(screen.queryByTestId("panel-row-..")).toBeNull();
  });

  it("клик по строке «..» вызывает navigateUp", async () => {
    const user = userEvent.setup();
    const panel = makeController({ path: "/home" });
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByTestId("panel-row-.."));
    expect(panel.navigateUp).toHaveBeenCalled();
  });

  it("курсор на «..» подсвечивает строку «..»", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController({ path: "/home", cursor: ".." })}
        active
        onActivate={vi.fn()}
      />,
    );
    expect(screen.getByTestId("panel-row-..").className).toMatch(/cursorRow/);
    // Заливка как у строки под курсором (обводка + заливка, как в TC).
    expect(screen.getByTestId("panel-row-..").className).toMatch(/selectedRow/);
    expect(screen.getByTestId("panel-row-a.txt").className).not.toMatch(/cursorRow/);
  });

  it("двойной клик по строке «..» вызывает navigateUp", async () => {
    const user = userEvent.setup();
    const panel = makeController({ path: "/home" });
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.dblClick(screen.getByTestId("panel-row-.."));
    expect(panel.navigateUp).toHaveBeenCalled();
  });

  it("двойной клик по файлу вызывает onOpenFile", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} onOpenFile={onOpenFile} />,
    );
    await user.dblClick(screen.getByTestId("panel-row-a.txt"));
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ name: "a.txt" }));
  });

  describe("клик колесом/средней кнопкой (открытие директории в новой вкладке)", () => {
    it("средний клик по директории вызывает onOpenInNewTab", () => {
      const onOpenInNewTab = vi.fn();
      renderWithProviders(
        <FilePanel
          panel={makeController()}
          active
          onActivate={vi.fn()}
          onOpenInNewTab={onOpenInNewTab}
        />,
      );
      fireAuxClick(screen.getByTestId("panel-row-dir"));
      expect(onOpenInNewTab).toHaveBeenCalledWith(expect.objectContaining({ name: "dir" }));
    });

    it("средний клик по файлу не вызывает onOpenInNewTab (нет цели для вкладки)", () => {
      const onOpenInNewTab = vi.fn();
      renderWithProviders(
        <FilePanel
          panel={makeController()}
          active
          onActivate={vi.fn()}
          onOpenInNewTab={onOpenInNewTab}
        />,
      );
      fireAuxClick(screen.getByTestId("panel-row-a.txt"));
      expect(onOpenInNewTab).not.toHaveBeenCalled();
    });

    it("средний клик по директории без onOpenInNewTab — no-op (не падает)", () => {
      renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
      expect(() => fireAuxClick(screen.getByTestId("panel-row-dir"))).not.toThrow();
    });

    it("клик другой неосновной кнопкой (не средней) не вызывает onOpenInNewTab", () => {
      const onOpenInNewTab = vi.fn();
      renderWithProviders(
        <FilePanel
          panel={makeController()}
          active
          onActivate={vi.fn()}
          onOpenInNewTab={onOpenInNewTab}
        />,
      );
      // button=3 (back-кнопка мыши) — не средняя, не должна открывать вкладку.
      fireAuxClick(screen.getByTestId("panel-row-dir"), 3);
      expect(onOpenInNewTab).not.toHaveBeenCalled();
    });
  });

  it("клик по заголовку колонки меняет сортировку", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByText("Размер"));
    expect(panel.setSort).toHaveBeenCalledWith("size");
  });

  it("клик по колонке «Права» сортирует по perms, а не по kind", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByText("Права"));
    expect(panel.setSort).toHaveBeenCalledWith("perms");
  });

  it("активация неактивной панели по клику", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    renderWithProviders(
      <FilePanel panel={makeController()} active={false} onActivate={onActivate} />,
    );
    await user.click(screen.getByTestId("file-panel-local"));
    expect(onActivate).toHaveBeenCalled();
  });

  it("подсвечивает курсор и выделение", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController({ cursor: "a.txt", selected: new Set(["a.txt"]) })}
        active
        onActivate={vi.fn()}
      />,
    );
    const row = screen.getByTestId("panel-row-a.txt");
    expect(row).toHaveAttribute("aria-selected", "true");
  });

  it("рендерит крайний правый столбец «Избранное» и кнопки для файлов и папок", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        favorites={[]}
        onToggleFavorite={vi.fn()}
      />,
    );
    // Служебная колонка не имеет текстового заголовка.
    expect(screen.queryByText("Избранное")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
    expect(screen.getByTestId("favorite-a.txt")).toBeInTheDocument();
    expect(screen.getByTestId("favorite-dir")).toBeInTheDocument();
  });

  it("помечает существующее избранное и передаёт тип каталога при снятии", async () => {
    const user = userEvent.setup();
    const onToggleFavorite = vi.fn();
    const panel = makeController();
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        favorites={[
          { id: "1", name: "dir", kind: "local", path: "/home/dir", entryKind: "directory" },
        ]}
        onToggleFavorite={onToggleFavorite}
      />,
    );
    const button = screen.getByTestId("favorite-dir");
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(button).toHaveAccessibleName("Удалить «dir» из избранного");
    await user.click(button);
    expect(onToggleFavorite).toHaveBeenCalledWith(
      { kind: "local", path: "/home/dir" },
      "directory",
    );
  });

  it("клик по звезде файла передаёт целевой путь и тип файла", async () => {
    const user = userEvent.setup();
    const onToggleFavorite = vi.fn();
    const panel = makeController();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        favorites={[]}
        onToggleFavorite={onToggleFavorite}
      />,
    );
    await user.click(screen.getByTestId("favorite-a.txt"));
    expect(onToggleFavorite).toHaveBeenCalledWith(
      { kind: "local", path: "/home/a.txt" },
      "file",
    );
    expect(panel.setCursor).not.toHaveBeenCalled();
  });

  it("не строит цель избранного для неподдерживаемых MTP-источников", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController({ source: { kind: "mtp", deviceId: "phone", storageId: 1 } })}
        active
        onActivate={vi.fn()}
        favorites={[]}
        onToggleFavorite={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("favorite-a.txt")).not.toBeInTheDocument();
  });

  it("выключение колонки скрывает её значения и персистит", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    // Дата присутствует изначально (форматируется в локальной зоне — матчим по дате).
    const dateMatcher = /^2021-01-01 \d{2}:\d{2}$/;
    expect(screen.getAllByText(dateMatcher).length).toBeGreaterThan(0);
    await user.click(screen.getByTestId("column-menu-trigger"));
    await user.click(screen.getByTestId("column-toggle-mtime"));
    expect(screen.queryAllByText(dateMatcher).length).toBe(0);
    // Персист в localStorage per source.
    expect(localStorage.getItem("duoleaf.columns.local")).not.toBeNull();
    expect(loadColumnConfig(localStorage, { kind: "local" }).visibility.mtime).toBe(false);
  });

  it("без listDir строка пути работает без подсказок (fallback-листер пуст)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    const input = screen.getByTestId("path-input-local");
    await user.clear(input);
    await user.type(input, "/var/l");
    // Дебаунс + промис отрабатывают; список подсказок не появляется.
    await new Promise((r) => setTimeout(r, 250));
    expect(screen.queryByTestId("path-suggest-local")).not.toBeInTheDocument();
  });

  it("resize-ручка после Размер сужает Права при перетаскивании вправо (ручка всегда ресайзит следующую колонку)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    const handle = screen.getByTestId("column-resize-size");
    // Перетаскиваем вправо на 40px — разделитель следует за курсором, значит
    // должна сузиться СЛЕДУЮЩАЯ колонка (Права: 110 → 70), а не Размер.
    await user.pointer([
      { keys: "[MouseLeft>]", target: handle, coords: { clientX: 100, clientY: 0 } },
      { target: document.body, coords: { clientX: 140, clientY: 0 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 140, clientY: 0 } },
    ]);
    const header = screen.getByTestId("panel-columns");
    expect(header.style.gridTemplateColumns).toContain("70px");
    expect(loadColumnConfig(localStorage, { kind: "local" }).widths.perms).toBe(70);
    expect(loadColumnConfig(localStorage, { kind: "local" }).widths.size).toBe(100);
  });

  it("resize-ручка между Права и Изменён сужает Изменён при перетаскивании вправо", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    const handle = screen.getByTestId("column-resize-perms");
    // Перетаскиваем вправо на 40px: Изменён (mtime) 170 → 130.
    await user.pointer([
      { keys: "[MouseLeft>]", target: handle, coords: { clientX: 100, clientY: 0 } },
      { target: document.body, coords: { clientX: 140, clientY: 0 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 140, clientY: 0 } },
    ]);
    const header = screen.getByTestId("panel-columns");
    expect(header.style.gridTemplateColumns).toContain("130px");
    expect(loadColumnConfig(localStorage, { kind: "local" }).widths.mtime).toBe(130);
  });

  it("resize-ручка после name сужает size при перетаскивании вправо (визуально растягивает name)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    const handle = screen.getByTestId("column-resize-name");
    // Перетаскиваем вправо на 30px — визуально растягиваем name, реально
    // сужая size (инвертированный знак смещения).
    await user.pointer([
      { keys: "[MouseLeft>]", target: handle, coords: { clientX: 100, clientY: 0 } },
      { target: document.body, coords: { clientX: 130, clientY: 0 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 130, clientY: 0 } },
    ]);
    const header = screen.getByTestId("panel-columns");
    expect(header.style.gridTemplateColumns).toContain("70px");
    expect(loadColumnConfig(localStorage, { kind: "local" }).widths.size).toBe(70);
  });

  it("служебная колонка избранного не получает resize-ручку", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.queryByTestId("column-resize-mtime")).not.toBeInTheDocument();
    expect(screen.getByTestId("panel-columns").style.gridTemplateColumns).toContain("24px");
  });

  it("resize не даёт растянуть колонку за пределы видимой ширины панели", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    const header = screen.getByTestId("panel-columns");
    // jsdom не считает layout — эмулируем контейнер шириной 400px без padding.
    Object.defineProperty(header, "clientWidth", { value: 400, configurable: true });
    // DEFAULT: size=100, perms=110, mtime=170, favorites=24. Ручка
    // column-resize-size ресайзит СЛЕДУЮЩУЮ колонку (perms). Резерв под
    // остальные фиксированные (size 100 + mtime 170 + favorites 24) и минимум
    // name (40) = 334. Максимум для perms в контейнере 400px: 400 - 334 = 66.
    const handle = screen.getByTestId("column-resize-size");
    // sign=-1: чтобы РАСТЯНУТЬ perms (а не сузить), нужно тащить курсор ВЛЕВО.
    await user.pointer([
      { keys: "[MouseLeft>]", target: handle, coords: { clientX: 100, clientY: 0 } },
      { target: document.body, coords: { clientX: -500, clientY: 0 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: -500, clientY: 0 } },
    ]);
    expect(header.style.gridTemplateColumns).toContain("66px");
    expect(header.style.gridTemplateColumns).not.toContain("710px");
    expect(loadColumnConfig(localStorage, { kind: "local" }).widths.perms).toBe(66);
  });

  it("без contextMenuItems правый клик не открывает меню", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    fireEvent.contextMenu(screen.getByTestId("panel-row-a.txt"));
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
  });

  it("ПКМ по записи открывает меню, построенное из contextMenuItems", () => {
    const contextMenuItems = vi.fn((entry: FileEntry) => [
      { key: "custom", label: `Действие для ${entry.name}`, onSelect: vi.fn() },
    ]);
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        contextMenuItems={contextMenuItems}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-row-a.txt"));
    expect(screen.getByTestId("context-menu")).toHaveTextContent("Действие для a.txt");
    expect(contextMenuItems).toHaveBeenCalledWith(expect.objectContaining({ name: "a.txt" }));
  });

  it("ПКМ по записи вне выделения заменяет выделение ею", () => {
    const panel = makeController({ selected: new Set(["dir"]) });
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        contextMenuItems={() => [{ key: "x", label: "X", onSelect: vi.fn() }]}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-row-a.txt"));
    expect(panel.selectOnly).toHaveBeenCalledWith("a.txt");
    expect(panel.setCursor).toHaveBeenCalledWith("a.txt");
  });

  it("ПКМ по записи внутри текущего выделения не меняет выделение", () => {
    const panel = makeController({ selected: new Set(["a.txt", "dir"]) });
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        contextMenuItems={() => [{ key: "x", label: "X", onSelect: vi.fn() }]}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-row-a.txt"));
    expect(panel.selectOnly).not.toHaveBeenCalled();
  });

  it("Escape закрывает контекстное меню", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        contextMenuItems={() => [{ key: "x", label: "X", onSelect: vi.fn() }]}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-row-a.txt"));
    expect(screen.getByTestId("context-menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
  });

  it("клик по пустой области списка сбрасывает выделение", async () => {
    const user = userEvent.setup();
    const panel = makeController({ selected: new Set(["a.txt"]) });
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByTestId("panel-list-local"));
    expect(panel.clearSelection).toHaveBeenCalled();
  });

  it("клик по записи не сбрасывает выделение (stopPropagation)", async () => {
    const user = userEvent.setup();
    const panel = makeController({ selected: new Set(["a.txt"]) });
    renderWithProviders(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByTestId("panel-row-a.txt"));
    expect(panel.clearSelection).not.toHaveBeenCalled();
  });

  it("вырезанные записи (cutNames) получают класс затемнения", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        cutNames={new Set(["a.txt"])}
      />,
    );
    expect(screen.getByTestId("panel-row-a.txt").className).toMatch(/cutRow/);
    // Прочие записи не затемнены.
    expect(screen.getByTestId("panel-row-dir").className).not.toMatch(/cutRow/);
  });

  it("ПКМ по фону панели открывает меню фона (Вставить), не меняя выделение", () => {
    const panel = makeController();
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        backgroundContextMenuItems={[{ key: "clipPaste", label: "Вставить", onSelect: vi.fn() }]}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-list-local"));
    expect(screen.getByTestId("context-menu")).toHaveTextContent("Вставить");
    // Фоновое меню не трогает выделение (в отличие от ПКМ по записи).
    expect(panel.selectOnly).not.toHaveBeenCalled();
  });

  it("ПКМ по фону не открывает меню при пустых backgroundContextMenuItems", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        backgroundContextMenuItems={[]}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-list-local"));
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
  });

  it("ПКМ по фону плиток открывает меню фона", () => {
    const panel = makeController({ entries: [], sortedEntries: [] });
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        backgroundContextMenuItems={[{ key: "selectAll", label: "Выделить всё", onSelect: vi.fn() }]}
      />,
      { viewMode: "tilesSmall" },
    );

    fireEvent.contextMenu(screen.getByText("Директория пуста."));

    expect(screen.getByTestId("context-menu")).toHaveTextContent("Выделить всё");
  });

  it("ПКМ по записи не открывает фоновое меню (stopPropagation)", () => {
    const bgSelect = vi.fn();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        contextMenuItems={() => [{ key: "row", label: "Строка", onSelect: vi.fn() }]}
        backgroundContextMenuItems={[{ key: "clipPaste", label: "Вставить", onSelect: bgSelect }]}
      />,
    );
    fireEvent.contextMenu(screen.getByTestId("panel-row-a.txt"));
    // Открыто меню записи, а не фона.
    expect(screen.getByTestId("context-menu")).toHaveTextContent("Строка");
    expect(screen.getByTestId("context-menu")).not.toHaveTextContent("Вставить");
  });

  describe("inline-фильтр", () => {
    it("рендерит поле фильтра", () => {
      renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
      expect(screen.getByTestId("panel-filter-local")).toBeInTheDocument();
    });

    it("набор в поле фильтра вызывает setFilter", async () => {
      const setFilter = vi.fn();
      renderWithProviders(
        <FilePanel panel={makeController({ setFilter })} active onActivate={vi.fn()} />,
      );
      const input = screen.getByTestId("panel-filter-local");
      await userEvent.type(input, "z");
      expect(setFilter).toHaveBeenCalledWith("z");
    });

    it("отфильтрованный sortedEntries сужает видимые строки, поле показывает значение", () => {
      const entries = [file("apple"), file("banana")];
      renderWithProviders(
        <FilePanel
          panel={makeController({ entries, sortedEntries: [file("apple")], filter: "app" })}
          active
          onActivate={vi.fn()}
        />,
      );
      expect(screen.getByTestId("panel-filter-local")).toHaveValue("app");
      expect(screen.getByTestId("panel-row-apple")).toBeInTheDocument();
      expect(screen.queryByTestId("panel-row-banana")).not.toBeInTheDocument();
    });

    it("Escape в поле фильтра очищает фильтр", () => {
      const clearFilter = vi.fn();
      renderWithProviders(
        <FilePanel
          panel={makeController({ filter: "app", clearFilter })}
          active
          onActivate={vi.fn()}
        />,
      );
      const input = screen.getByTestId("panel-filter-local");
      fireEvent.keyDown(input, { key: "Escape" });
      expect(clearFilter).toHaveBeenCalled();
    });

    it("Escape при пустом фильтре не зовёт clearFilter (просто blur)", () => {
      const clearFilter = vi.fn();
      renderWithProviders(
        <FilePanel panel={makeController({ filter: "", clearFilter })} active onActivate={vi.fn()} />,
      );
      const input = screen.getByTestId("panel-filter-local");
      fireEvent.keyDown(input, { key: "Escape" });
      expect(clearFilter).not.toHaveBeenCalled();
    });

    it("фокусирует поле при росте filterFocusRequest", () => {
      const { rerender } = renderWithProviders(
        <FilePanel
          panel={makeController({ filterFocusRequest: 0 })}
          active
          onActivate={vi.fn()}
        />,
      );
      const input = screen.getByTestId("panel-filter-local");
      expect(input).not.toHaveFocus();
      rerender(
        <FilePanel
          panel={makeController({ filterFocusRequest: 1 })}
          active
          onActivate={vi.fn()}
        />,
      );
      expect(input).toHaveFocus();
    });
  });

  describe("режимы отображения", () => {
    it("list (по умолчанию) рендерит табличный список и заголовки колонок", () => {
      renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
      expect(screen.getByTestId("panel-list-local")).toBeInTheDocument();
      expect(screen.getByTestId("column-menu-trigger")).toBeInTheDocument();
    });

    it("tree рендерит дерево и скрывает меню колонок", async () => {
      // Корень дерева ("/") — не panel.path ("/home") — грузится через
      // loadChildren; панель подсевает свою собственную директорию ("/home")
      // из panel.entries напрямую, без похода через loadChildren.
      const loadChildren = vi.fn((path: string) =>
        Promise.resolve(path === "/" ? [file("home", "directory")] : []),
      );
      renderWithProviders(
        <FilePanel
          panel={makeController()}
          active
          onActivate={vi.fn()}
          loadChildren={loadChildren}
        />,
        { viewMode: "tree" },
      );
      expect(screen.getByTestId("panel-tree-local")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId("panel-tree-row-a.txt")).toBeInTheDocument());
      expect(screen.queryByTestId("panel-list-local")).toBeNull();
      expect(screen.queryByTestId("column-menu-trigger")).toBeNull();
    });

    it("tilesSmall рендерит сетку плиток", () => {
      renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />, {
        viewMode: "tilesSmall",
      });
      expect(screen.getByTestId("panel-tiles-local")).toBeInTheDocument();
      expect(screen.getByTestId("panel-tile-a.txt")).toBeInTheDocument();
      expect(screen.queryByTestId("panel-list-local")).toBeNull();
    });

    it("tilesLarge рендерит сетку плиток", () => {
      renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />, {
        viewMode: "tilesLarge",
      });
      expect(screen.getByTestId("panel-tiles-local")).toBeInTheDocument();
    });

    it("переключатель режимов в шапку панели не встроен (он в общем тулбаре)", async () => {
      renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />, {
        viewMode: "tree",
      });
      expect(screen.queryByTestId("view-mode-toolbar")).toBeNull();
      // Без loadChildren хук всё равно асинхронно резолвит пустой корень
      // (emptyLoadChildren) — дожидаемся оседания, чтобы не оставить
      // setState вне act() после конца теста.
      await waitFor(() => expect(screen.getByTestId("panel-tree-local")).toBeInTheDocument());
    });

    it("cutNames затемняет плитку в режиме tiles", () => {
      renderWithProviders(
        <FilePanel
          panel={makeController()}
          active
          onActivate={vi.fn()}
          cutNames={new Set(["a.txt"])}
        />,
        { viewMode: "tilesSmall" },
      );
      expect(screen.getByTestId("panel-tile-a.txt").className).toMatch(/cutTile/);
      expect(screen.getByTestId("panel-tile-dir").className).not.toMatch(/cutTile/);
    });

    it("cutNames затемняет узел текущей директории в режиме tree", async () => {
      const loadChildren = vi.fn((path: string) =>
        Promise.resolve(path === "/" ? [file("home", "directory")] : []),
      );
      renderWithProviders(
        <FilePanel
          panel={makeController()}
          active
          onActivate={vi.fn()}
          cutNames={new Set(["a.txt"])}
          loadChildren={loadChildren}
        />,
        { viewMode: "tree" },
      );
      await waitFor(() => expect(screen.getByTestId("panel-tree-row-a.txt")).toBeInTheDocument());
      expect(screen.getByTestId("panel-tree-row-a.txt").className).toMatch(/cutRow/);
      expect(screen.getByTestId("panel-tree-row-dir").className).not.toMatch(/cutRow/);
    });

    it("клик по узлу дерева вне текущей директории переходит в её РЕАЛЬНУЮ директорию и выделяет узел там одиночным кликом", async () => {
      const user = userEvent.setup();
      // panel.path = "/home" (см. makeController). Корень дерева "/" содержит
      // "home" — сам узел текущей директории панели, но НЕ "в cwd" (его
      // родитель "/", не currentPath "/home") — клик по нему должен перевести
      // панель в "/" (где "home" реально лежит) и выделить именно "home" там.
      const loadChildren = vi.fn((path: string) =>
        Promise.resolve(path === "/" ? [file("home", "directory")] : []),
      );
      const navigateTo = vi.fn(() => Promise.resolve());
      const setCursor = vi.fn();
      const selectOnly = vi.fn();
      renderWithProviders(
        <FilePanel
          panel={makeController({ navigateTo, setCursor, selectOnly })}
          active
          onActivate={vi.fn()}
          loadChildren={loadChildren}
        />,
        { viewMode: "tree" },
      );
      await waitFor(() => expect(screen.getByTestId("panel-tree-row-home")).toBeInTheDocument());
      await user.click(screen.getByTestId("panel-tree-row-home"));
      expect(navigateTo).toHaveBeenCalledWith("/");
      await waitFor(() => expect(setCursor).toHaveBeenCalledWith("home"));
      expect(selectOnly).toHaveBeenCalledWith("home");
    });

    it("Ctrl+клик и Shift+клик по узлу вне текущей директории тоже переходят и выделяют одиночно (модификаторы игнорируются)", async () => {
      const loadChildren = vi.fn((path: string) =>
        Promise.resolve(path === "/" ? [file("home", "directory")] : []),
      );
      const navigateTo = vi.fn(() => Promise.resolve());
      const selectOnly = vi.fn();
      const toggleSelected = vi.fn();
      const selectRange = vi.fn();
      renderWithProviders(
        <FilePanel
          panel={makeController({ navigateTo, selectOnly, toggleSelected, selectRange })}
          active
          onActivate={vi.fn()}
          loadChildren={loadChildren}
        />,
        { viewMode: "tree" },
      );
      await waitFor(() => expect(screen.getByTestId("panel-tree-row-home")).toBeInTheDocument());
      fireEvent.click(screen.getByTestId("panel-tree-row-home"), { ctrlKey: true, shiftKey: true });
      // Модификаторы (Ctrl/Shift) для узлов вне cwd неразличимы — переход
      // всегда сбрасывает предыдущее выделение, поэтому вызывается тот же
      // selectOnly, а не toggleSelected/selectRange.
      expect(navigateTo).toHaveBeenCalledWith("/");
      await waitFor(() => expect(selectOnly).toHaveBeenCalledWith("home"));
      expect(toggleSelected).not.toHaveBeenCalled();
      expect(selectRange).not.toHaveBeenCalled();
    });
  });
});
