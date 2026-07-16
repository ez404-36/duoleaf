import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { PanelController } from "@/hooks/usePanel";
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
    reload: vi.fn(() => Promise.resolve()),
    navigateInto: vi.fn(() => Promise.resolve()),
    navigateUp: vi.fn(() => Promise.resolve()),
    navigateTo: vi.fn(() => Promise.resolve()),
    setSort: vi.fn(),
    setCursor: vi.fn(),
    toggleSelected: vi.fn(),
    clearSelection: vi.fn(),
    selectedEntries: vi.fn(() => []),
    ...overrides,
  };
}

describe("FilePanel", () => {
  it("рендерит путь и записи", () => {
    render(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByTestId("panel-path")).toHaveTextContent("/home");
    expect(screen.getByTestId("panel-row-a.txt")).toBeInTheDocument();
    expect(screen.getByTestId("panel-row-dir")).toBeInTheDocument();
  });

  it("показывает размер, права, дату", () => {
    render(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByText("1 КиБ")).toBeInTheDocument();
    expect(screen.getAllByText("rw-r--r--").length).toBeGreaterThan(0);
  });

  it("директория показывает <DIR>", () => {
    render(<FilePanel panel={makeController()} active onActivate={vi.fn()} />);
    expect(screen.getByText("<DIR>")).toBeInTheDocument();
  });

  it("пустое состояние", () => {
    render(
      <FilePanel
        panel={makeController({ entries: [], sortedEntries: [] })}
        active
        onActivate={vi.fn()}
      />,
    );
    expect(screen.getByText("Директория пуста.")).toBeInTheDocument();
  });

  it("показывает ошибку", () => {
    render(
      <FilePanel
        panel={makeController({ error: "нет доступа" })}
        active
        onActivate={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("нет доступа");
  });

  it("клик по записи выделяет и ставит курсор", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    render(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByTestId("panel-row-a.txt"));
    expect(panel.setCursor).toHaveBeenCalledWith("a.txt");
    expect(panel.toggleSelected).toHaveBeenCalledWith("a.txt");
  });

  it("двойной клик по директории навигирует внутрь", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    render(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.dblClick(screen.getByTestId("panel-row-dir"));
    expect(panel.navigateInto).toHaveBeenCalled();
  });

  it("двойной клик по файлу вызывает onOpenFile", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    render(
      <FilePanel panel={makeController()} active onActivate={vi.fn()} onOpenFile={onOpenFile} />,
    );
    await user.dblClick(screen.getByTestId("panel-row-a.txt"));
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ name: "a.txt" }));
  });

  it("клик по заголовку колонки меняет сортировку", async () => {
    const user = userEvent.setup();
    const panel = makeController();
    render(<FilePanel panel={panel} active onActivate={vi.fn()} />);
    await user.click(screen.getByText("Размер"));
    expect(panel.setSort).toHaveBeenCalledWith("size");
  });

  it("активация неактивной панели по клику", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(<FilePanel panel={makeController()} active={false} onActivate={onActivate} />);
    await user.click(screen.getByTestId("file-panel-local"));
    expect(onActivate).toHaveBeenCalled();
  });

  it("подсвечивает курсор и выделение", () => {
    render(
      <FilePanel
        panel={makeController({ cursor: "a.txt", selected: new Set(["a.txt"]) })}
        active
        onActivate={vi.fn()}
      />,
    );
    const row = screen.getByTestId("panel-row-a.txt");
    expect(row).toHaveAttribute("aria-selected", "true");
  });
});
