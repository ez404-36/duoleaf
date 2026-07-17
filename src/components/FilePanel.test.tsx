import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { PanelController } from "@/hooks/usePanel";
import { renderWithProviders } from "@/test/renderWithProviders";
import { loadColumnConfig } from "@/settings/panelColumns";
import { FilePanel } from "./FilePanel";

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
    path: "/home",
    entries,
    sortedEntries: overrides?.sortedEntries ?? entries,
    sort: { key: "name", dir: "asc" },
    selected: overrides?.selected ?? new Set(),
    loading: false,
    error: overrides?.error ?? null,
    cursor: overrides?.cursor ?? null,
    canGoBack: false,
    canGoForward: false,
    reload: vi.fn(() => Promise.resolve()),
    navigateInto: vi.fn(() => Promise.resolve()),
    navigateUp: vi.fn(() => Promise.resolve()),
    navigateTo: vi.fn(() => Promise.resolve()),
    navigateBack: vi.fn(() => Promise.resolve()),
    navigateForward: vi.fn(() => Promise.resolve()),
    setSort: vi.fn(),
    setCursor: vi.fn(),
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
  beforeEach(() => {
    localStorage.clear();
  });

  it("рендерит путь и записи", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByTestId("path-input-local")).toHaveValue("/home");
    expect(screen.getByTestId("panel-row-a.txt")).toBeInTheDocument();
    expect(screen.getByTestId("panel-row-dir")).toBeInTheDocument();
  });

  it("показывает размер, права, дату", () => {
    renderWithProviders(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByText("1 Кб")).toBeInTheDocument();
    expect(screen.getAllByText("rw-r--r--").length).toBeGreaterThan(0);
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
    expect(await screen.findByText("3 объект(ов)")).toBeInTheDocument();
    expect(countDir).toHaveBeenCalledWith("/home/dir");
  });

  it("countDir не вызывается для файлов, только для директорий", async () => {
    const countDir = vi.fn(() => Promise.resolve(0));
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} countDir={countDir} />,
    );
    await screen.findByText("0 объект(ов)");
    expect(countDir).not.toHaveBeenCalledWith("/home/a.txt");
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

  it("показывает ошибку", () => {
    renderWithProviders(
      <FilePanel panel={makeController({ error: "нет доступа" })} active onActivate={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("нет доступа");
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

  it("двойной клик по файлу вызывает onOpenFile", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} onOpenFile={onOpenFile} />,
    );
    await user.dblClick(screen.getByTestId("panel-row-a.txt"));
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ name: "a.txt" }));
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

  it("resize-ручка меняет ширину колонки в шаблоне грида", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} />,
    );
    const handle = screen.getByTestId("column-resize-size");
    // Перетаскиваем вправо на 40px.
    await user.pointer([
      { keys: "[MouseLeft>]", target: handle, coords: { clientX: 100, clientY: 0 } },
      { target: document.body, coords: { clientX: 140, clientY: 0 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 140, clientY: 0 } },
    ]);
    const header = container.querySelector<HTMLElement>("[class*='columns']");
    expect(header?.style.gridTemplateColumns).toContain("140px");
    expect(loadColumnConfig(localStorage, { kind: "local" }).widths.size).toBe(140);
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
});
