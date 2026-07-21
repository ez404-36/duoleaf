import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry, FileKind } from "@/types/sftp";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import type { SortState } from "@/lib/fileSort";
import type { FileTreeController, TreeNodeState } from "@/hooks/useFileTree";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FileTree } from "./FileTree";

const SORT: SortState = { key: "name", dir: "asc" };

function entry(name: string, kind: FileKind = "file"): FileEntry {
  return {
    name,
    kind,
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

function makeHandlers(over?: Partial<RowHandlers>): RowHandlers {
  return {
    onClick: vi.fn(),
    onDouble: vi.fn(),
    onAuxClick: vi.fn(),
    onContextMenu: vi.fn(),
    onDragStart: vi.fn(),
    dndEnabled: false,
    allowDrop: vi.fn(() => false),
    onDropOnDir: vi.fn(),
    onEmptyClick: vi.fn(),
    ...over,
  };
}

/** Стаб контроллера дерева: фиксированный набор развёрнутых узлов и детей. */
function makeTree(over?: Partial<FileTreeController>): FileTreeController {
  return {
    isExpanded: () => false,
    nodeState: (): TreeNodeState | undefined => undefined,
    toggle: vi.fn(),
    ...over,
  };
}

describe("FileTree", () => {
  it("рендерит корневые записи", () => {
    renderWithProviders(
      <FileTree
        rootEntries={[entry("dir", "directory"), entry("a.txt")]}
        rootPath="/home"
        sort={SORT}
        tree={makeTree()}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tree-row-dir")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tree-row-a.txt")).toBeInTheDocument();
  });

  it("показывает детей развёрнутого узла", () => {
    const tree = makeTree({
      isExpanded: (p) => p === "/home/dir",
      nodeState: (p) =>
        p === "/home/dir"
          ? { loading: false, error: null, children: [entry("child.txt")] }
          : undefined,
    });
    renderWithProviders(
      <FileTree
        rootEntries={[entry("dir", "directory")]}
        rootPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-row-child.txt")).toBeInTheDocument();
  });

  it("клик по стрелке разворота зовёт toggle", async () => {
    const user = userEvent.setup();
    const toggle = vi.fn();
    const tree = makeTree({ toggle });
    renderWithProviders(
      <FileTree
        rootEntries={[entry("dir", "directory")]}
        rootPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        idSuffix="left"
      />,
    );
    await user.click(screen.getByTestId("panel-tree-twisty-dir"));
    expect(toggle).toHaveBeenCalledWith("/home/dir");
  });

  it("двойной клик по директории разворачивает, по файлу — открывает", async () => {
    const user = userEvent.setup();
    const toggle = vi.fn();
    const handlers = makeHandlers();
    const tree = makeTree({ toggle });
    renderWithProviders(
      <FileTree
        rootEntries={[entry("dir", "directory"), entry("a.txt")]}
        rootPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={handlers}
        idSuffix="left"
      />,
    );
    await user.dblClick(screen.getByTestId("panel-tree-row-dir"));
    expect(toggle).toHaveBeenCalledWith("/home/dir");
    await user.dblClick(screen.getByTestId("panel-tree-row-a.txt"));
    expect(handlers.onDouble).toHaveBeenCalled();
  });
});
