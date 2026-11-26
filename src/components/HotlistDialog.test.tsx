import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import type { HistoryEntry } from "@/types/history";
import type { RecentFileEntry } from "@/types/recentFiles";
import type { MountPoint } from "@/services/fs";
import type { HotlistDialogDeps } from "./HotlistDialog";
import { renderWithProviders } from "@/test/renderWithProviders";
import { HotlistDialog } from "./HotlistDialog";
import styles from "./HotlistDialog.module.css";

function bookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return { id: "1", name: "home", kind: "local", path: "/home", ...overrides };
}

function historyEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return { kind: "local", path: "/home/user", visitedAt: 1, ...overrides } as HistoryEntry;
}

function recentFile(overrides: Partial<RecentFileEntry> = {}): RecentFileEntry {
  return {
    kind: "local",
    path: "/home/notes.txt",
    action: "opened",
    accessedAt: 1,
    ...overrides,
  } as RecentFileEntry;
}

function disk(overrides: Partial<MountPoint> = {}): MountPoint {
  return { name: "root", path: "/", mounted: true, device: "/dev/sda1", ...overrides };
}

function makeDeps(overrides?: Partial<HotlistDialogDeps>): HotlistDialogDeps {
  return {
    listBookmarks: vi.fn(() => Promise.resolve<Bookmark[]>([])),
    listHistory: vi.fn(() => Promise.resolve<HistoryEntry[]>([])),
    listRecentFiles: vi.fn(() => Promise.resolve<RecentFileEntry[]>([])),
    ...overrides,
  };
}

describe("HotlistDialog", () => {
  it("по умолчанию открыта вкладка «Папки»", async () => {
    const deps = makeDeps({
      listBookmarks: vi.fn(() => Promise.resolve([bookmark({ id: "1", name: "Домашняя" })])),
      listHistory: vi.fn(() =>
        Promise.resolve([historyEntry({ path: "/var/log", visitedAt: 1 })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    expect(await screen.findByTestId("hotlist-bookmark-1")).toHaveTextContent("/home");
    expect(screen.queryByTestId("hotlist-history-0")).not.toBeInTheDocument();
    expect(screen.getByTestId("hotlist-tab-folders")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("hotlist-tab-files")).toHaveAttribute("aria-selected", "false");
  });

  it("в режиме истории клик по вкладке «Файлы» переключает содержимое", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() => Promise.resolve([bookmark({ id: "1", name: "Домашняя" })])),
      listHistory: vi.fn(() =>
        Promise.resolve([historyEntry({ path: "/var/log", visitedAt: 1 })]),
      ),
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ path: "/var/log/app.log", action: "opened", accessedAt: 2 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(screen.queryByTestId("hotlist-bookmark-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("hotlist-recent-0")).toHaveTextContent("app.log");
    expect(screen.getByTestId("hotlist-tab-files")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("hotlist-tab-folders")).toHaveAttribute("aria-selected", "false");
  });

  it("показывает пустое состояние избранных папок", async () => {
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={makeDeps()} />);
    expect(await screen.findByText("Избранных папок нет")).toBeInTheDocument();
  });

  it("показывает пустое состояние папок в режиме истории", async () => {
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={makeDeps()} />,
    );
    expect(await screen.findByText("История папок пуста")).toBeInTheDocument();
  });

  it("remote-закладка помечена alias-префиксом", async () => {
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "2", name: "prod", kind: "remote", alias: "web", path: "/srv" })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    const item = await screen.findByTestId("hotlist-bookmark-2");
    expect(item).toHaveTextContent("web:");
    expect(item).toHaveTextContent("/srv");
  });

  it("клик по закладке вызывает onOpen с её целью и закрывает диалог", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "1", name: "home", path: "/home" })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={onOpen} onClose={onClose} deps={deps} />);
    await user.click(await screen.findByTestId("hotlist-bookmark-1"));
    const expected: BookmarkTarget = { kind: "local", path: "/home" };
    expect(onOpen).toHaveBeenCalledWith(expected);
    expect(onClose).toHaveBeenCalled();
  });

  it("клик по remote-закладке передаёт alias в цели", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "2", kind: "remote", alias: "web", path: "/srv" })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={onOpen} onClose={vi.fn()} deps={deps} />);
    await user.click(await screen.findByTestId("hotlist-bookmark-2"));
    expect(onOpen).toHaveBeenCalledWith({ kind: "remote", alias: "web", path: "/srv" });
  });

  it("файловое избранное открывается просмотрщиком, а не навигацией", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onOpenFile = vi.fn();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "1", path: "/home/notes.txt", entryKind: "file" })]),
      ),
    });
    renderWithProviders(
      <HotlistDialog onOpen={onOpen} onOpenFile={onOpenFile} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    await user.click(await screen.findByTestId("hotlist-bookmark-1"));
    expect(onOpenFile).toHaveBeenCalledWith({ kind: "local", path: "/home/notes.txt" });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("клик по записи истории вызывает onOpen с её целью и закрывает диалог", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const deps = makeDeps({
      listHistory: vi.fn(() =>
        Promise.resolve([historyEntry({ kind: "remote", alias: "web", path: "/srv/app" })]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={onOpen} onClose={onClose} deps={deps} />,
    );
    expect(await screen.findByTestId("hotlist-history-0")).toBeInTheDocument();
    await user.click(await screen.findByTestId("hotlist-history-0"));
    expect(onOpen).toHaveBeenCalledWith({ kind: "remote", alias: "web", path: "/srv/app" });
    expect(onClose).toHaveBeenCalled();
  });

  it("фильтр сужает список активной вкладки (закладки)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", name: "proj", path: "/home/proj" }),
          bookmark({ id: "2", name: "other", path: "/srv/other" }),
        ]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.type(screen.getByTestId("hotlist-filter"), "proj");
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-bookmark-2")).not.toBeInTheDocument();
  });

  it("фильтр сужает историю папок по имени или пути", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listHistory: vi.fn(() =>
        Promise.resolve([
          historyEntry({ path: "/home/proj/sub", visitedAt: 2 }),
          historyEntry({ path: "/var/other", visitedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await screen.findByTestId("hotlist-history-0");
    await user.type(screen.getByTestId("hotlist-filter"), "proj");
    expect(screen.getByTestId("hotlist-history-0")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-history-1")).not.toBeInTheDocument();
  });

  it("переключение вкладки сохраняет введённый фильтр", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", name: "proj", path: "/home/proj" }),
          bookmark({ id: "2", name: "proj.txt", path: "/home/other/proj.txt", entryKind: "file" }),
        ]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.type(screen.getByTestId("hotlist-filter"), "proj");
    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(screen.getByTestId<HTMLInputElement>("hotlist-filter")).toHaveValue("proj");
    expect(screen.getByTestId("hotlist-bookmark-2")).toBeInTheDocument();
  });

  it("Escape закрывает диалог", async () => {
    const onClose = vi.fn();
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={onClose} deps={makeDeps()} />);
    await screen.findByTestId("favorites-dialog");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("клик по оверлею закрывает, клик по диалогу — нет", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={onClose} deps={makeDeps()} />);
    await user.click(await screen.findByTestId("favorites-dialog"));
    expect(onClose).not.toHaveBeenCalled();
    // Клик по внешнему overlay-контейнеру (родитель диалога).
    const overlay = screen.getByTestId("favorites-dialog").parentElement;
    if (overlay !== null) {
      await user.click(overlay);
    }
    expect(onClose).toHaveBeenCalled();
  });

  it("icon-кнопка с крестиком закрывает диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={onClose} deps={makeDeps()} />);
    const button = await screen.findByTestId("hotlist-close");
    expect(button).toHaveAccessibleName("Закрыть");
    expect(button.querySelector("svg")).toBeInTheDocument();
    expect(button).not.toHaveTextContent("Закрыть");
    await user.click(button);
    expect(onClose).toHaveBeenCalled();
  });

  it("показывает ошибку загрузки", async () => {
    const deps = makeDeps({
      listBookmarks: vi.fn(() => Promise.reject(new Error("сбой загрузки"))),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("сбой загрузки");
  });

  it("не-Error сбой загрузки приводится к строке", async () => {
    const deps = makeDeps({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      listBookmarks: vi.fn(() => Promise.reject("строковый сбой")),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("строковый сбой");
  });
});

describe("HotlistDialog — фильтр хост/диск", () => {
  it("по умолчанию селект хоста показывает «Все хосты», диск скрыт (нет listDisks)", async () => {
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "1", kind: "remote", alias: "web", path: "/srv" })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    expect(await screen.findByTestId("hotlist-filter-host-trigger")).toHaveTextContent(
      "Все хосты",
    );
    expect(screen.queryByTestId("hotlist-filter-disk-trigger")).not.toBeInTheDocument();
  });

  it("список опций хоста строится из истории (local + уникальные remote-алиасы)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listHistory: vi.fn(() =>
        Promise.resolve([
          historyEntry({ kind: "local", path: "/home", visitedAt: 2 }),
          historyEntry({ kind: "remote", alias: "web", path: "/srv", visitedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await screen.findByTestId("hotlist-history-0");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    expect(screen.getByTestId("hotlist-filter-host-option-all")).toBeInTheDocument();
    expect(screen.getByTestId("hotlist-filter-host-option-local")).toBeInTheDocument();
    expect(screen.getByTestId("hotlist-filter-host-option-remote:web")).toBeInTheDocument();
  });

  it("выбор хоста local сужает обе вкладки до local-записей", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", kind: "local", name: "home", path: "/home" }),
          bookmark({ id: "2", kind: "remote", name: "prod", alias: "web", path: "/srv" }),
        ]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-local"));
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-bookmark-2")).not.toBeInTheDocument();
  });

  it("выбор конкретного remote-хоста сужает обе вкладки до записей этого хоста", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", kind: "remote", name: "web-bm", alias: "web", path: "/srv" }),
          bookmark({ id: "2", kind: "remote", name: "db-bm", alias: "db", path: "/data" }),
        ]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-remote:web"));
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-bookmark-2")).not.toBeInTheDocument();
  });

  it("выбор local-хоста показывает селект диска (при наличии listDisks с непустым списком)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "1", kind: "local", path: "/home" })]),
      ),
      listDisks: vi.fn(() => Promise.resolve([disk()])),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    expect(screen.queryByTestId("hotlist-filter-disk-trigger")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-local"));
    expect(await screen.findByTestId("hotlist-filter-disk-trigger")).toHaveTextContent(
      "Все диски",
    );
  });

  it("выбор remote-хоста НЕ показывает селект диска", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "1", kind: "remote", alias: "web", path: "/srv" })]),
      ),
      listDisks: vi.fn(() => Promise.resolve([disk()])),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-remote:web"));
    expect(screen.queryByTestId("hotlist-filter-disk-trigger")).not.toBeInTheDocument();
  });

  it("выбор диска сужает обе вкладки до записей на этом диске", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", kind: "local", name: "on-root", path: "/home/foo" }),
          bookmark({ id: "2", kind: "local", name: "on-data", path: "/mnt/data/proj" }),
        ]),
      ),
      listDisks: vi.fn(() =>
        Promise.resolve([disk(), disk({ name: "data", path: "/mnt/data", device: "/dev/sdb1" })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-local"));
    await screen.findByTestId("hotlist-filter-disk-trigger");
    await user.click(screen.getByTestId("hotlist-filter-disk-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-disk-option-/mnt/data"));
    expect(screen.getByTestId("hotlist-bookmark-2")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-bookmark-1")).not.toBeInTheDocument();
  });

  it("переключение хоста с local на remote сбрасывает выбранный диск в «Все диски»", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", kind: "local", name: "on-data", path: "/mnt/data/proj" }),
          bookmark({ id: "2", kind: "remote", name: "prod", alias: "web", path: "/srv" }),
        ]),
      ),
      listDisks: vi.fn(() =>
        Promise.resolve([disk(), disk({ name: "data", path: "/mnt/data", device: "/dev/sdb1" })]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-local"));
    await screen.findByTestId("hotlist-filter-disk-trigger");
    await user.click(screen.getByTestId("hotlist-filter-disk-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-disk-option-/mnt/data"));
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();

    // Переключаемся на remote-хост — диск-фильтр должен сброситься, иначе
    // при возврате на local он "залип" бы на /mnt/data незаметно для юзера.
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-remote:web"));
    expect(screen.getByTestId("hotlist-bookmark-2")).toBeInTheDocument();

    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-local"));
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();
  });

  it("выбор «Все хосты» после выбора конкретного хоста возвращает полный список", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([
          bookmark({ id: "1", kind: "local", path: "/home" }),
          bookmark({ id: "2", kind: "remote", alias: "web", path: "/srv" }),
        ]),
      ),
    });
    renderWithProviders(<HotlistDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />);
    await screen.findByTestId("hotlist-bookmark-1");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-local"));
    expect(screen.queryByTestId("hotlist-bookmark-2")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-all"));
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();
    expect(screen.getByTestId("hotlist-bookmark-2")).toBeInTheDocument();
  });

  it("история папок использует общий каскадный фильтр", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listBookmarks: vi.fn(() =>
        Promise.resolve([bookmark({ id: "1", kind: "remote", alias: "web", path: "/srv" })]),
      ),
      listHistory: vi.fn(() =>
        Promise.resolve([
          historyEntry({ kind: "remote", alias: "web", path: "/srv/a" }),
          historyEntry({ kind: "remote", alias: "db", path: "/data/b" }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await screen.findByTestId("hotlist-history-0");
    await user.click(screen.getByTestId("hotlist-filter-host-trigger"));
    await user.click(screen.getByTestId("hotlist-filter-host-option-remote:web"));

    expect(screen.getByTestId("hotlist-history-0")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-history-1")).not.toBeInTheDocument();
  });
});

describe("HotlistDialog — вкладка «Недавние файлы»", () => {
  it("помечает действия цветными icon-only чипами", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ path: "/a.txt", action: "opened", accessedAt: 4 }),
          recentFile({ path: "/b.txt", action: "edited", accessedAt: 3 }),
          recentFile({ path: "/c.txt", action: "deleted", accessedAt: 2 }),
          recentFile({ path: "/d.txt", action: "moved", accessedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));

    const cases: readonly [string, string, keyof typeof styles][] = [
      ["opened", "открыт", "actionOpened"],
      ["edited", "изменён", "actionEdited"],
      ["deleted", "удалён", "actionDeleted"],
      ["moved", "перемещён", "actionMoved"],
    ];
    for (const [action, label, actionClass] of cases) {
      const icon = screen.getByTestId(`recent-action-${action}`);
      const badge = icon.closest("span");
      expect(badge).not.toBeNull();
      expect(badge).toHaveClass(styles[actionClass]!);
      expect(badge).toHaveAccessibleName(label);
      expect(badge).not.toHaveTextContent(label);
    }
  });

  it("клик по вкладке «Файлы» показывает недавние файлы", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ kind: "local", path: "/home/notes.txt", action: "edited", accessedAt: 2 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    const item = await screen.findByTestId("hotlist-recent-0");
    expect(item).toHaveTextContent("notes.txt");
    expect(screen.getByTestId("recent-action-edited").closest("[aria-label]")).toHaveAccessibleName(
      "изменён",
    );
    expect(screen.getByTestId("hotlist-tab-files")).toHaveAttribute("aria-selected", "true");
  });

  it("показывает пустое состояние недавних файлов", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(await screen.findByText("История файлов пуста")).toBeInTheDocument();
  });

  it("remote-запись помечена alias-префиксом и бейджем действия", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ kind: "remote", alias: "web", path: "/srv/cfg.conf", action: "opened", accessedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    const item = await screen.findByTestId("hotlist-recent-0");
    expect(item).toHaveTextContent("web:");
    expect(item).toHaveTextContent("cfg.conf");
    expect(screen.getByTestId("recent-action-opened").closest("[aria-label]")).toHaveAccessibleName(
      "открыт",
    );
  });

  it("клик по недавнему файлу вызывает onOpenFile и сохраняет историю открытой", async () => {
    const user = userEvent.setup();
    const onOpenFile = vi.fn();
    const onClose = vi.fn();
    const deps = makeDeps({
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ kind: "local", path: "/home/notes.txt", action: "opened", accessedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onOpenFile={onOpenFile} onClose={onClose} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    await user.click(await screen.findByTestId("hotlist-recent-0"));
    expect(onOpenFile).toHaveBeenCalledWith({ kind: "local", path: "/home/notes.txt" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("без onOpenFile клик по файлу деградирует к навигации в родительский каталог", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const deps = makeDeps({
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ kind: "local", path: "/home/notes.txt", action: "opened", accessedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={onOpen} onClose={onClose} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    await user.click(await screen.findByTestId("hotlist-recent-0"));
    expect(onOpen).toHaveBeenCalledWith({ kind: "local", path: "/home" });
    expect(onClose).toHaveBeenCalled();
  });

  it("фильтр сужает список недавних файлов по имени", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listRecentFiles: vi.fn(() =>
        Promise.resolve([
          recentFile({ path: "/home/alpha.txt", accessedAt: 2 }),
          recentFile({ path: "/home/beta.txt", accessedAt: 1 }),
        ]),
      ),
    });
    renderWithProviders(
      <HotlistDialog kind="history" onOpen={vi.fn()} onClose={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("hotlist-tab-files"));
    await user.type(screen.getByTestId("hotlist-filter"), "alpha");
    expect(screen.getByTestId("hotlist-recent-0")).toHaveTextContent("alpha.txt");
    expect(screen.queryByTestId("hotlist-recent-1")).not.toBeInTheDocument();
  });
});

describe("HotlistDialog — запоминание вкладки", () => {
  it("открывается на initialTab, если задан", async () => {
    renderWithProviders(
      <HotlistDialog
        onOpen={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
        initialTab="files"
      />,
    );
    expect(await screen.findByTestId("hotlist-tab-files")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("вызывает onTabChange при переключении вкладки", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    renderWithProviders(
      <HotlistDialog
        onOpen={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
        onTabChange={onTabChange}
      />,
    );
    expect(await screen.findByTestId("hotlist-tab-folders")).toBeInTheDocument();
    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(onTabChange).toHaveBeenCalledWith("files");
  });
});
