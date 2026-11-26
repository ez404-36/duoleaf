import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry, FileKind } from "@/types/sftp";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import type { SortState } from "@/lib/fileSort";
import type { FileTreeController, TreeNodeState } from "@/hooks/useFileTree";
import { FsError } from "@/types/fsError";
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
function makeTree(rootPath: string, over?: Partial<FileTreeController>): FileTreeController {
  return {
    rootPath,
    isExpanded: () => false,
    nodeState: (): TreeNodeState | undefined => undefined,
    toggle: vi.fn(),
    ...over,
  };
}

describe("FileTree", () => {
  it("рендерит записи корня дерева (nodeState(rootPath))", () => {
    const tree = makeTree("/home", {
      nodeState: (p) =>
        p === "/home"
          ? { loading: false, error: null, children: [entry("dir", "directory"), entry("a.txt")] }
          : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-left")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tree-row-dir")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tree-row-a.txt")).toBeInTheDocument();
  });

  it("показывает состояние загрузки, пока корень не загружен", () => {
    const tree = makeTree("/home");
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.queryByTestId("panel-tree-row-dir")).toBeNull();
  });

  it("показывает детей развёрнутого узла (не только корня)", () => {
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home" || p === "/home/dir",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [entry("dir", "directory")] };
        }
        if (p === "/home/dir") {
          return { loading: false, error: null, children: [entry("child.txt")] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-row-child.txt")).toBeInTheDocument();
  });

  it("клик по стрелке разворота зовёт toggle", async () => {
    const user = userEvent.setup();
    const toggle = vi.fn();
    const tree = makeTree("/home", {
      nodeState: (p) =>
        p === "/home"
          ? { loading: false, error: null, children: [entry("dir", "directory")] }
          : undefined,
      toggle,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    await user.click(screen.getByTestId("panel-tree-twisty-dir"));
    expect(toggle).toHaveBeenCalledWith("/home/dir");
  });

  it("двойной клик по файлу текущей директории вызывает handlers.onDouble", async () => {
    const user = userEvent.setup();
    const handlers = makeHandlers();
    const tree = makeTree("/home", {
      nodeState: (p) =>
        p === "/home"
          ? { loading: false, error: null, children: [entry("dir", "directory"), entry("a.txt")] }
          : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={handlers}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    await user.dblClick(screen.getByTestId("panel-tree-row-a.txt"));
    expect(handlers.onDouble).toHaveBeenCalled();
  });

  it("ПКМ по фону дерева вызывает фоновое меню", () => {
    const onBackgroundContextMenu = vi.fn();
    const tree = makeTree("/home", {
      nodeState: (p) =>
        p === "/home" ? { loading: false, error: null, children: [entry("a.txt")] } : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        onBackgroundContextMenu={onBackgroundContextMenu}
        idSuffix="left"
      />,
    );

    fireEvent.contextMenu(screen.getByTestId("panel-tree-left"));

    expect(onBackgroundContextMenu).toHaveBeenCalledTimes(1);
  });

  it("двойной клик по директории вызывает onNavigate с абсолютным путём", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const tree = makeTree("/home", {
      nodeState: (p) =>
        p === "/home"
          ? { loading: false, error: null, children: [entry("dir", "directory")] }
          : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={onNavigate}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    await user.dblClick(screen.getByTestId("panel-tree-row-dir"));
    expect(onNavigate).toHaveBeenCalledWith("/home/dir");
  });

  it("двойной клик по файлу ВНЕ текущей директории вызывает onNavigate с его родителем", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const handlers = makeHandlers();
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home" || p === "/home/dir",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [entry("dir", "directory")] };
        }
        if (p === "/home/dir") {
          return { loading: false, error: null, children: [entry("sibling.txt")] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={handlers}
        onNavigate={onNavigate}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    await user.dblClick(screen.getByTestId("panel-tree-row-sibling.txt"));
    expect(onNavigate).toHaveBeenCalledWith("/home/dir");
    expect(handlers.onDouble).not.toHaveBeenCalled();
  });

  it("клик по узлу вне текущей директории не вызывает handlers.onClick (не выделяет напрямую)", async () => {
    const user = userEvent.setup();
    const handlers = makeHandlers();
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home" || p === "/home/dir",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [entry("dir", "directory")] };
        }
        if (p === "/home/dir") {
          return { loading: false, error: null, children: [entry("sibling.txt")] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={handlers}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    await user.click(screen.getByTestId("panel-tree-row-sibling.txt"));
    expect(handlers.onClick).not.toHaveBeenCalled();
  });

  it("клик по узлу вне текущей директории вызывает onSelectOutside с директорией узла и самим узлом", async () => {
    const user = userEvent.setup();
    const onSelectOutside = vi.fn();
    const dirEntry = entry("dir", "directory");
    const siblingEntry = entry("sibling.txt");
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home" || p === "/home/dir",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [dirEntry] };
        }
        if (p === "/home/dir") {
          return { loading: false, error: null, children: [siblingEntry] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={onSelectOutside}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    // "sibling.txt" лежит в "/home/dir" (развёрнутая ветвь предка "dir"),
    // а не в текущей "/home" — клик по нему вызывает onSelectOutside с его
    // РЕАЛЬНОЙ родительской директорией ("/home/dir"), а не с currentPath.
    await user.click(screen.getByTestId("panel-tree-row-sibling.txt"));
    expect(onSelectOutside).toHaveBeenCalledWith("/home/dir", siblingEntry);
  });

  it("клик по директории вне текущей директории вызывает onSelectOutside с ЕЁ родителем (не с ней самой)", async () => {
    const user = userEvent.setup();
    const onSelectOutside = vi.fn();
    const dirEntry = entry("dir", "directory");
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home",
      nodeState: (p) =>
        p === "/home" ? { loading: false, error: null, children: [dirEntry] } : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home/other"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={onSelectOutside}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    // "dir" лежит в "/home" (родитель "/home", не "/home/other" — currentPath),
    // поэтому клик по ней вызывает onSelectOutside("/home", dir) — панель
    // перейдёт в "/home" (где эта директория реально лежит) и выделит саму
    // "dir" там, а НЕ перейдёт внутрь неё (это делает только двойной клик).
    await user.click(screen.getByTestId("panel-tree-row-dir"));
    expect(onSelectOutside).toHaveBeenCalledWith("/home", dirEntry);
  });

  it("узел текущей директории подсвечивается отдельным классом", () => {
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home",
      nodeState: (p) =>
        p === "/home"
          ? { loading: false, error: null, children: [entry("dir", "directory")] }
          : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home/dir"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-row-dir").className).toMatch(/currentDirRow/);
  });

  it("cursor/selected/cutNames применяются только к записям текущей директории", () => {
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home" || p === "/home/dir",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [entry("dir", "directory")] };
        }
        if (p === "/home/dir") {
          return { loading: false, error: null, children: [entry("a.txt")] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home/dir"
        sort={SORT}
        tree={tree}
        cursor="a.txt"
        selected={new Set(["a.txt"])}
        cutNames={new Set(["a.txt"])}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-row-a.txt").className).toMatch(
      /cursorRow.*selectedRow|selectedRow.*cursorRow/,
    );
    expect(screen.getByTestId("panel-tree-row-a.txt").className).toMatch(/cutRow/);
  });
});

describe("FileTree — Windows-пути (drive-letter и UNC)", () => {
  // JSX-атрибуты со строковым литералом (`attr="..."`) НЕ интерпретируют
  // экранирование обратного слэша как обычные JS-строки (в отличие от
  // `attr={"..."}`) — литерал `currentPath="C:\\Users"` в JSX содержал бы ДВА
  // обратных слэша в значении, а не один, из-за чего path-сравнения внутри
  // компонента ломались бы молча. Поэтому все Windows-пути ниже — именованные
  // JS-константы, переданные через `{expr}` (не голый строковый JSX-атрибут).
  const WIN_ROOT = "C:\\";
  const WIN_USERS = "C:\\Users";
  const WIN_USER_HOME = "C:\\Users\\egor";
  const UNC_ROOT = "\\\\server\\share";
  const UNC_DIR = "\\\\server\\share\\dir";
  const UNC_BACKUP_ROOT = "\\\\nas.local\\backup";

  it("рендерит дерево от корня диска (drive-letter), двойной клик по узлу вне cwd навигирует по абсолютному Windows-пути", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    // currentPath — "C:\Users\egor", корень дерева — "C:\" (drive-letter root).
    const tree = makeTree(WIN_ROOT, {
      isExpanded: (p) => p === WIN_ROOT || p === WIN_USERS || p === WIN_USER_HOME,
      nodeState: (p) => {
        if (p === WIN_ROOT) {
          return { loading: false, error: null, children: [entry("Users", "directory")] };
        }
        if (p === WIN_USERS) {
          return { loading: false, error: null, children: [entry("egor", "directory")] };
        }
        if (p === WIN_USER_HOME) {
          return { loading: false, error: null, children: [entry("Documents", "directory")] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath={WIN_USER_HOME}
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={onNavigate}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    // Узел "Users" (предок текущей директории, лежит в корне "C:\") видим и
    // помечен как узел ВНЕ cwd (его родитель — "C:\", не "C:\Users\egor").
    expect(screen.getByTestId("panel-tree-row-Users")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tree-row-Documents")).toBeInTheDocument();
    await user.dblClick(screen.getByTestId("panel-tree-row-Users"));
    expect(onNavigate).toHaveBeenCalledWith(WIN_USERS);
  });

  it("рендерит дерево от корня UNC-шары, двойной клик по узлу вне cwd навигирует по сетевому пути", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    // currentPath — "\\server\share\dir", корень дерева — "\\server\share" (UNC root).
    const tree = makeTree(UNC_ROOT, {
      isExpanded: (p) => p === UNC_ROOT || p === UNC_DIR,
      nodeState: (p) => {
        if (p === UNC_ROOT) {
          return { loading: false, error: null, children: [entry("dir", "directory")] };
        }
        if (p === UNC_DIR) {
          return { loading: false, error: null, children: [entry("report.docx")] };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath={UNC_DIR}
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={onNavigate}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tree-row-dir")).toBeInTheDocument();
    expect(screen.getByTestId("panel-tree-row-report.docx")).toBeInTheDocument();
    // "dir" — сам узел текущей директории — подсвечен как currentDirRow.
    expect(screen.getByTestId("panel-tree-row-dir").className).toMatch(/currentDirRow/);
    await user.dblClick(screen.getByTestId("panel-tree-row-dir"));
    // Двойной клик по УЖЕ текущей директории (dir === currentPath) —
    // по-прежнему директория, поэтому onNavigate вызывается с тем же путём
    // (идемпотентная навигация), а не handlers.onDouble.
    expect(onNavigate).toHaveBeenCalledWith(UNC_DIR);
  });

  it("drop на узел UNC-дерева передаёт полный сетевой путь как есть (без искажения разделителей)", () => {
    const onDropAt = vi.fn();
    const tree = makeTree(UNC_BACKUP_ROOT, {
      isExpanded: () => true,
      nodeState: (p) =>
        p === UNC_BACKUP_ROOT
          ? { loading: false, error: null, children: [entry("2024", "directory")] }
          : undefined,
    });
    const handlers = makeHandlers({ dndEnabled: true, allowDrop: vi.fn(() => true) });
    renderWithProviders(
      <FileTree
        currentPath={UNC_BACKUP_ROOT}
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={handlers}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={onDropAt}
        idSuffix="left"
      />,
    );
    const row = screen.getByTestId("panel-tree-row-2024");
    const dataTransfer = {
      types: ["application/x-duoleaf-entries"],
      getData: () => "",
      dropEffect: "",
    };
    row.dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer }),
    );
    expect(onDropAt).toHaveBeenCalledWith(`${UNC_BACKUP_ROOT}\\2024`, expect.anything());
  });

  // Регрессия бага: при разворачивании /root пользователь видел строку
  // «ошибка ввода-вывода: Отказано в доступе (os error 13)» — дамп io::Error
  // в локали ОС, минующий i18n. Показывается переводимый текст по коду.
  it("ошибка корня дерева показывается переводом по коду, а не текстом ОС", () => {
    const tree = makeTree("/home", {
      nodeState: (p) =>
        p === "/home"
          ? {
              loading: false,
              error: new FsError(
                "permissionDenied",
                "ошибка ввода-вывода: Отказано в доступе (os error 13)",
              ),
              children: null,
            }
          : undefined,
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("os error 13");
  });

  it("ошибка узла показывается переводом по коду", () => {
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home/root",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [entry("root", "directory")] };
        }
        if (p === "/home/root") {
          return {
            loading: false,
            error: new FsError("permissionDenied", "ошибка ввода-вывода: … (os error 13)"),
            children: null,
          };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("os error 13");
  });

  it("ошибка узла с кодом other показывается техническим текстом", () => {
    // Категории нет — диагностику терять нельзя.
    const tree = makeTree("/home", {
      isExpanded: (p) => p === "/home/dir",
      nodeState: (p) => {
        if (p === "/home") {
          return { loading: false, error: null, children: [entry("dir", "directory")] };
        }
        if (p === "/home/dir") {
          return {
            loading: false,
            error: new FsError("other", "нет активной сессии для web"),
            children: null,
          };
        }
        return undefined;
      },
    });
    renderWithProviders(
      <FileTree
        currentPath="/home"
        sort={SORT}
        tree={tree}
        cursor={null}
        selected={new Set()}
        handlers={makeHandlers()}
        onNavigate={vi.fn()}
        onSelectOutside={vi.fn()}
        onDropAt={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("нет активной сессии для web");
  });
});
