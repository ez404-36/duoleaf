import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { PanelController, PanelSnapshot } from "@/hooks/usePanel";
import { DRAG_MIME, decodeDragPayload } from "@/lib/dragPayload";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FilePanel } from "./FilePanel";

/**
 * Минимальный фейк DataTransfer — jsdom не реализует DnD. Хранит данные по MIME,
 * поддерживает types/getData/setData/setDragImage и эффекты.
 */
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

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 1,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

function makeController(over?: Partial<PanelController>): PanelController {
  const entries = over?.entries ?? [file("a.txt"), file("dir", "directory")];
  return {
    source: { kind: "local" },
    path: "/home",
    entries,
    sortedEntries: over?.sortedEntries ?? entries,
    sort: { key: "name", dir: "asc" },
    selected: over?.selected ?? new Set(),
    loading: false,
    error: null,
    cursor: over?.cursor ?? null,
    filter: over?.filter ?? "",
    filterFocusRequest: over?.filterFocusRequest ?? 0,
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
    selectedEntries: over?.selectedEntries ?? vi.fn(() => []),
    ...over,
  };
}

describe("FilePanel — drag-and-drop", () => {
  it("dragstart одиночной строки кладёт payload с этой записью", () => {
    const panel = makeController();
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        idSuffix="left"
        onDropEntries={vi.fn()}
      />,
    );
    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByTestId("panel-row-a.txt"), { dataTransfer: dt });
    const payload = decodeDragPayload(dt.getData(DRAG_MIME));
    expect(payload).toEqual({
      source: { kind: "local" },
      dir: "/home",
      entries: [{ name: "a.txt", kind: "file" }],
    });
  });

  it("dragstart строки из выделения тащит всё выделение", () => {
    const panel = makeController({
      selected: new Set(["a.txt", "dir"]),
      selectedEntries: vi.fn(() => [file("a.txt"), file("dir", "directory")]),
    });
    renderWithProviders(
      <FilePanel
        panel={panel}
        active
        onActivate={vi.fn()}
        idSuffix="left"
        onDropEntries={vi.fn()}
      />,
    );
    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByTestId("panel-row-a.txt"), { dataTransfer: dt });
    const payload = decodeDragPayload(dt.getData(DRAG_MIME));
    expect(payload?.entries).toHaveLength(2);
  });

  it("drop на директорию передаёт targetDir = путь папки (действие выберет модал)", () => {
    const onDropEntries = vi.fn();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        onDropEntries={onDropEntries}
      />,
    );
    const payloadJson = JSON.stringify({
      source: { kind: "local" },
      dir: "/other",
      entries: [{ name: "x.txt", kind: "file" }],
    });
    const dt = fakeDataTransfer({ [DRAG_MIME]: payloadJson });
    const dirRow = screen.getByTestId("panel-row-dir");
    fireEvent.dragOver(dirRow, { dataTransfer: dt });
    fireEvent.drop(dirRow, { dataTransfer: dt });
    expect(onDropEntries).toHaveBeenCalledWith(
      "/home/dir",
      expect.objectContaining({ dir: "/other" }),
    );
  });

  it("drop на тело списка передаёт текущую директорию панели", () => {
    const onDropEntries = vi.fn();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        onDropEntries={onDropEntries}
      />,
    );
    const payloadJson = JSON.stringify({
      source: { kind: "local" },
      dir: "/other",
      entries: [{ name: "x.txt", kind: "file" }],
    });
    const dt = fakeDataTransfer({ [DRAG_MIME]: payloadJson });
    const list = screen.getByTestId("panel-list-right");
    fireEvent.dragOver(list, { dataTransfer: dt });
    fireEvent.drop(list, { dataTransfer: dt });
    expect(onDropEntries).toHaveBeenCalledWith("/home", expect.objectContaining({ dir: "/other" }));
  });

  it("чужой MIME игнорируется (drop не срабатывает)", () => {
    const onDropEntries = vi.fn();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        onDropEntries={onDropEntries}
      />,
    );
    const dt = fakeDataTransfer({ "text/plain": "hello" });
    const list = screen.getByTestId("panel-list-right");
    fireEvent.dragOver(list, { dataTransfer: dt });
    fireEvent.drop(list, { dataTransfer: dt });
    expect(onDropEntries).not.toHaveBeenCalled();
  });

  it("без onDropEntries строки не draggable", () => {
    renderWithProviders(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} idSuffix="left" />,
    );
    expect(screen.getByTestId("panel-row-a.txt")).not.toHaveAttribute("draggable", "true");
  });

  it("чужой MIME на директории игнорируется", () => {
    const onDropEntries = vi.fn();
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        onDropEntries={onDropEntries}
      />,
    );
    const dt = fakeDataTransfer({ "text/plain": "hi" });
    const dirRow = screen.getByTestId("panel-row-dir");
    fireEvent.dragOver(dirRow, { dataTransfer: dt });
    fireEvent.drop(dirRow, { dataTransfer: dt });
    expect(onDropEntries).not.toHaveBeenCalled();
  });

  it("подсветка drop-таргета: dragOver на директории, dragLeave снимает", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        onDropEntries={vi.fn()}
      />,
    );
    const dt = fakeDataTransfer({
      [DRAG_MIME]: JSON.stringify({
        source: { kind: "local" },
        dir: "/other",
        entries: [{ name: "x", kind: "file" }],
      }),
    });
    const dirRow = screen.getByTestId("panel-row-dir");
    fireEvent.dragOver(dirRow, { dataTransfer: dt });
    expect(dirRow.className).toMatch(/dropRow/);
    fireEvent.dragLeave(dirRow, { dataTransfer: dt });
    expect(dirRow.className).not.toMatch(/dropRow/);
  });

  it("подсветка тела списка: dragOver добавляет dropBody, dragLeave снимает", () => {
    renderWithProviders(
      <FilePanel
        panel={makeController()}
        active
        onActivate={vi.fn()}
        idSuffix="right"
        onDropEntries={vi.fn()}
      />,
    );
    const dt = fakeDataTransfer({
      [DRAG_MIME]: JSON.stringify({
        source: { kind: "local" },
        dir: "/other",
        entries: [{ name: "x", kind: "file" }],
      }),
    });
    const list = screen.getByTestId("panel-list-right");
    fireEvent.dragOver(list, { dataTransfer: dt });
    expect(list.className).toMatch(/dropBody/);
    fireEvent.dragLeave(list, { dataTransfer: dt });
    expect(list.className).not.toMatch(/dropBody/);
  });
});
