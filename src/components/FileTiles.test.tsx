import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry, FileKind } from "@/types/sftp";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FileTiles } from "./FileTiles";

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

describe("FileTiles", () => {
  it("рендерит плитку на каждую запись", () => {
    renderWithProviders(
      <FileTiles
        entries={[entry("a.txt"), entry("dir", "directory")]}
        cursor={null}
        selected={new Set()}
        size="small"
        handlers={makeHandlers()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tiles-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tile-a.txt")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tile-dir")).toBeInTheDocument();
  });

  it("отражает выделение через aria-selected", () => {
    renderWithProviders(
      <FileTiles
        entries={[entry("a.txt")]}
        cursor={null}
        selected={new Set(["a.txt"])}
        size="large"
        handlers={makeHandlers()}
        idSuffix="right"
      />,
    );
    expect(screen.getByTestId("panel-tile-a.txt")).toHaveAttribute("aria-selected", "true");
  });

  it("клик и двойной клик зовут общие обработчики", async () => {
    const user = userEvent.setup();
    const handlers = makeHandlers();
    renderWithProviders(
      <FileTiles
        entries={[entry("a.txt")]}
        cursor={null}
        selected={new Set()}
        size="small"
        handlers={handlers}
        idSuffix="left"
      />,
    );
    const tile = screen.getByTestId("panel-tile-a.txt");
    await user.click(tile);
    expect(handlers.onClick).toHaveBeenCalledTimes(1);
    await user.dblClick(tile);
    expect(handlers.onDouble).toHaveBeenCalled();
  });

  it("ПКМ по фону сетки вызывает фоновое меню", () => {
    const onBackgroundContextMenu = vi.fn();
    renderWithProviders(
      <FileTiles
        entries={[entry("a.txt")]}
        cursor={null}
        selected={new Set()}
        size="small"
        handlers={makeHandlers()}
        onBackgroundContextMenu={onBackgroundContextMenu}
        idSuffix="left"
      />,
    );

    fireEvent.contextMenu(screen.getByTestId("panel-tiles-left"));

    expect(onBackgroundContextMenu).toHaveBeenCalledTimes(1);
  });
});
