import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { PanelSidebarProps } from "./PanelSidebar";
import { PanelSidebar } from "./PanelSidebar";

function dirEntry(name: string): FileEntry {
  return {
    name,
    kind: "directory",
    size: null,
    uid: 1000,
    gid: 1000,
    permissions: 0o755,
    atime: 0,
    mtime: 0,
    birthtime: 0,
  };
}

describe("PanelSidebar", () => {
  /** Конфиг user-dirs.dirs с русскими именами (как на ru-системах). */
  const RU_CONFIG = [
    'XDG_DOWNLOAD_DIR="$HOME/Загрузки"',
    'XDG_DOCUMENTS_DIR="$HOME/Документы"',
    'XDG_MUSIC_DIR="$HOME/Музыка"',
    'XDG_PICTURES_DIR="$HOME/Изображения"',
    'XDG_VIDEOS_DIR="$HOME/Видео"',
  ].join("\n");

  function renderSidebar(
    props: Partial<PanelSidebarProps> & {
      idSuffix?: string;
    } = {},
  ) {
    const { idSuffix = "left", open = true, ...rest } = props;
    return renderWithProviders(
      <PanelSidebar
        open={open}
        source={{ kind: "local" }}
        currentPath="/home/user"
        onNavigate={vi.fn()}
        idSuffix={idSuffix}
        {...rest}
      />,
    );
  }

  it("имена папок берутся из user-dirs.dirs (локализованные), не из английских догадок", async () => {
    const statPath = vi.fn((_s: PanelSource, path: string) =>
      Promise.resolve(dirEntry(path.split("/").pop() ?? path)),
    );
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve(RU_CONFIG)),
      statPath,
    });
    for (const id of ["documents", "downloads", "music", "pictures", "videos"]) {
      expect(await screen.findByTestId(`sidebar-item-left-${id}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId("sidebar-item-left-documents")).toHaveTextContent("Документы");
    expect(screen.getByTestId("sidebar-item-left-videos")).toHaveTextContent("Видео");
    // lstat вызывается по реальным (русским) путям, а не по Documents/….
    expect(statPath).toHaveBeenCalledWith({ kind: "local" }, "/home/user/Документы");
    expect(statPath).toHaveBeenCalledWith({ kind: "local" }, "/home/user/Видео");
  });

  it("несуществующая папка из конфига скрывается, остальные показываются", async () => {
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve(RU_CONFIG)),
      statPath: vi.fn((_s: PanelSource, path: string) =>
        path.endsWith("/Музыка")
          ? Promise.reject(new Error("ENOENT"))
          : Promise.resolve(dirEntry(path.split("/").pop() ?? path)),
      ),
    });
    expect(await screen.findByTestId("sidebar-item-left-home")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-item-left-documents")).toBeInTheDocument();
    expect(screen.queryByTestId("sidebar-item-left-music")).not.toBeInTheDocument();
  });

  it("без user-dirs.dirs: один листинг home сопоставляется с известными именами", async () => {
    const listDir = vi.fn(() =>
      Promise.resolve([
        dirEntry("Документы"),
        dirEntry("Загрузки"),
        dirEntry("Музыка"),
        { ...dirEntry("Изображения.img"), kind: "file" as const },
        dirEntry("Видео"),
      ]),
    );
    const statPath = vi.fn();
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve(null)),
      listDir,
      statPath,
    });
    for (const id of ["documents", "downloads", "music", "videos"]) {
      expect(await screen.findByTestId(`sidebar-item-left-${id}`)).toBeInTheDocument();
    }
    // «Изображения.img» — файл, не директория: роль pictures не найдена.
    expect(screen.queryByTestId("sidebar-item-left-pictures")).not.toBeInTheDocument();
    // Конфига нет → lstat не нужен (пути уже из листинга существующих).
    expect(statPath).not.toHaveBeenCalled();
    expect(listDir).toHaveBeenCalledTimes(1);
    expect(listDir).toHaveBeenCalledWith({ kind: "local" }, "/home/user");
  });

  it("английские имена в fallback: macOS Movies → роль видео", async () => {
    renderSidebar({
      localHome: () => Promise.resolve("/Users/u"),
      readTextFile: vi.fn(() => Promise.resolve(null)),
      listDir: vi.fn(() =>
        Promise.resolve([
          dirEntry("Documents"),
          dirEntry("Downloads"),
          dirEntry("Music"),
          dirEntry("Pictures"),
          dirEntry("Movies"),
        ]),
      ),
      statPath: vi.fn(),
    });
    expect(await screen.findByTestId("sidebar-item-left-videos")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-item-left-documents")).toBeInTheDocument();
  });

  it("сосуществующие «Загрузки» и «Downloads» показываются обе (подписи — реальные имена)", async () => {
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve(null)),
      listDir: vi.fn(() =>
        Promise.resolve([dirEntry("Документы"), dirEntry("Загрузки"), dirEntry("Downloads")]),
      ),
      statPath: vi.fn(),
    });
    expect(await screen.findByTestId("sidebar-item-left-downloads")).toHaveTextContent(
      "Загрузки",
    );
    // Вторая папка той же роли — отдельный пункт с суффиксом в testid.
    expect(screen.getByTestId("sidebar-item-left-downloads-2")).toHaveTextContent(
      "Downloads",
    );
    expect(screen.getByTestId("sidebar-item-left-documents")).toBeInTheDocument();
  });

  it("конфиг дополняется известными папками листинга (Downloads рядом с Загрузки)", async () => {
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve('XDG_DOWNLOAD_DIR="$HOME/Загрузки"')),
      listDir: vi.fn(() => Promise.resolve([dirEntry("Загрузки"), dirEntry("Downloads")])),
      statPath: vi.fn((_s: PanelSource, path: string) =>
        Promise.resolve(dirEntry(path.split("/").pop() ?? path)),
      ),
    });
    // «Загрузки» из конфига и «Downloads» из листинга — обе, без дублей.
    expect(await screen.findByTestId("sidebar-item-left-downloads")).toHaveTextContent(
      "Загрузки",
    );
    expect(screen.getByTestId("sidebar-item-left-downloads-2")).toHaveTextContent(
      "Downloads",
    );
  });

  it("мусорный конфиг — fallback на листинг, а не пустой сайдбар", async () => {
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve("не конфиг вообще\nrandom text")),
      listDir: vi.fn(() => Promise.resolve([dirEntry("Документы")])),
      statPath: vi.fn(),
    });
    expect(await screen.findByTestId("sidebar-item-left-documents")).toBeInTheDocument();
  });

  it("закрытый сайдбар не ходит в ФС; открытие запускает расчёт локаций", async () => {
    const readTextFile = vi.fn(() => Promise.resolve(RU_CONFIG));
    const listDir = vi.fn(() => Promise.resolve([]));
    const { rerender } = renderSidebar({
      open: false,
      localHome: () => Promise.resolve("/home/user"),
      readTextFile,
      listDir,
      statPath: vi.fn(),
    });
    // Закрыт: ни конфиг, ни листинг не запрашиваются, пунктов нет.
    expect(screen.getByTestId("panel-sidebar-left")).toBeInTheDocument();
    expect(readTextFile).not.toHaveBeenCalled();
    expect(listDir).not.toHaveBeenCalled();
    expect(screen.queryByTestId("sidebar-item-left-home")).not.toBeInTheDocument();

    rerender(
      <PanelSidebar
        open
        source={{ kind: "local" }}
        currentPath="/home/user"
        onNavigate={vi.fn()}
        idSuffix="left"
        localHome={() => Promise.resolve("/home/user")}
        readTextFile={readTextFile}
        listDir={listDir}
        statPath={vi.fn()}
      />,
    );
    expect(await screen.findByTestId("sidebar-item-left-home")).toBeInTheDocument();
    expect(readTextFile).toHaveBeenCalledTimes(1);
    expect(listDir).toHaveBeenCalledTimes(1);
  });

  it("remote: конфиг читается по SFTP с путём внутри remote home", async () => {
    const readTextFile = vi.fn((_source: PanelSource, path: string) => {
      expect(path).toBe("/home/e.zenkin/.config/user-dirs.dirs");
      return Promise.resolve(RU_CONFIG.replace(/\$HOME/g, "/home/e.zenkin"));
    });
    renderSidebar({
      source: { kind: "remote", alias: "web", user: "root" },
      currentPath: "/home/e.zenkin",
      idSuffix: "right",
      localHome: vi.fn(() => Promise.resolve(null)),
      remoteHome: vi.fn(() => Promise.resolve("/home/e.zenkin")),
      readTextFile,
      statPath: vi.fn((_s: PanelSource, path: string) =>
        Promise.resolve(dirEntry(path.split("/").pop() ?? path)),
      ),
    });
    expect(await screen.findByTestId("sidebar-item-right-documents")).toBeInTheDocument();
    expect(readTextFile).toHaveBeenCalledWith(
      { kind: "remote", alias: "web", user: "root" },
      "/home/e.zenkin/.config/user-dirs.dirs",
    );
  });

  it("клик по пункту навигирует на его путь", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    renderWithProviders(
      <PanelSidebar
        open
        source={{ kind: "local" }}
        currentPath="/home/user"
        onNavigate={onNavigate}
        idSuffix="left"
        localHome={() => Promise.resolve("/home/user")}
        readTextFile={vi.fn(() => Promise.resolve('XDG_DOCUMENTS_DIR="$HOME/Документы"'))}
        statPath={vi.fn(() => Promise.resolve(dirEntry("Документы")))}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("sidebar-item-left-documents")).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId("sidebar-item-left-documents"));
    expect(onNavigate).toHaveBeenCalledWith("/home/user/Документы");
  });

  it("кнопка скрытия в шапке вызывает onClose", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderSidebar({
      onClose,
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve('XDG_DOCUMENTS_DIR="$HOME/Документы"')),
      statPath: vi.fn(() => Promise.resolve(dirEntry("Документы"))),
    });
    expect(await screen.findByTestId("sidebar-item-left-home")).toBeInTheDocument();
    await user.click(screen.getByTestId("sidebar-close-left"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("без onClose кнопка скрытия не рендерится", async () => {
    renderSidebar({
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve('XDG_DOCUMENTS_DIR="$HOME/Документы"')),
      statPath: vi.fn(() => Promise.resolve(dirEntry("Документы"))),
    });
    expect(await screen.findByTestId("sidebar-item-left-home")).toBeInTheDocument();
    expect(screen.queryByTestId("sidebar-close-left")).not.toBeInTheDocument();
  });

  it("подсвечивает пункт, совпадающий с текущим путём панели", async () => {
    renderSidebar({
      currentPath: "/home/user/Документы",
      localHome: () => Promise.resolve("/home/user"),
      readTextFile: vi.fn(() => Promise.resolve('XDG_DOCUMENTS_DIR="$HOME/Документы"')),
      statPath: vi.fn(() => Promise.resolve(dirEntry("Документы"))),
    });
    await waitFor(() =>
      expect(screen.getByTestId("sidebar-item-left-documents")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("sidebar-item-left-documents")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByTestId("sidebar-item-left-home")).not.toHaveAttribute("aria-current");
  });

  it("remote: home берётся у remoteHome, пути — POSIX", async () => {
    const remoteHome = vi.fn((alias: string, user?: string) => {
      expect(alias).toBe("web");
      expect(user).toBe("root");
      return Promise.resolve("/home/e.zenkin");
    });
    renderWithProviders(
      <PanelSidebar
        open
        source={{ kind: "remote", alias: "web", user: "root" }}
        currentPath="/home/e.zenkin"
        onNavigate={vi.fn()}
        idSuffix="right"
        remoteHome={remoteHome}
        statPath={() => Promise.reject(new Error("нет доступа"))}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("sidebar-item-right-home")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("sidebar-item-right-home")).toHaveTextContent("Домашняя папка");
    // Ни одна XDG-папка не проверилась успешно — показан только home.
    expect(screen.queryByTestId("sidebar-item-right-documents")).not.toBeInTheDocument();
  });

  it("ошибка получения home деградирует в пустой сайдбар, а не в краш", async () => {
    const remoteHome = vi.fn(() => Promise.reject(new Error("сессия закрыта")));
    renderWithProviders(
      <PanelSidebar
        open
        source={{ kind: "remote", alias: "web" }}
        currentPath="/"
        onNavigate={vi.fn()}
        idSuffix="left"
        remoteHome={remoteHome}
        statPath={vi.fn()}
      />,
    );
    await waitFor(() => expect(remoteHome).toHaveBeenCalled());
    expect(screen.getByTestId("panel-sidebar-left")).toBeInTheDocument();
    expect(screen.queryByTestId("sidebar-item-left-home")).not.toBeInTheDocument();
  });

  it("unknown home (null) — сайдбар пуст; смена источника пересчитывает локации", async () => {
    const localHome = vi.fn((): Promise<string | null> => Promise.resolve(null));
    const { rerender } = renderWithProviders(
      <PanelSidebar
        open
        source={{ kind: "local" }}
        currentPath="/"
        onNavigate={vi.fn()}
        idSuffix="left"
        localHome={localHome}
        statPath={vi.fn()}
      />,
    );
    await waitFor(() => expect(localHome).toHaveBeenCalled());
    expect(screen.queryByTestId("sidebar-item-left-home")).not.toBeInTheDocument();

    localHome.mockResolvedValue("/home/other");
    rerender(
      <PanelSidebar
        open
        source={{ kind: "remote", alias: "web" }}
        currentPath="/"
        onNavigate={vi.fn()}
        idSuffix="left"
        localHome={localHome}
        remoteHome={() => Promise.resolve("/remote/home")}
        statPath={() => Promise.reject(new Error("нет доступа"))}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("sidebar-item-left-home")).toHaveTextContent("Домашняя папка"),
    );
    // Локация сменилась на home НОВОГО источника, а не осталась от старого.
    expect(screen.queryByTestId("sidebar-item-left-documents")).not.toBeInTheDocument();
  });

});
