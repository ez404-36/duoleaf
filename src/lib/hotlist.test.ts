import { describe, expect, it } from "vitest";
import type { Bookmark } from "@/types/bookmarks";
import type { HistoryEntry } from "@/types/history";
import type { RecentFileEntry } from "@/types/recentFiles";
import type { MountPoint } from "@/services/fs";
import type { HotlistCascadeFilter } from "./hotlist";
import {
  collectHostFilterOptions,
  decodeHostFilter,
  encodeHostFilter,
  filterBookmarksForHotlist,
  filterHistoryForHotlist,
  filterRecentFilesForHotlist,
  historyEntryLabel,
  recentFileLabel,
} from "./hotlist";

function bookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return { id: "1", name: "home", kind: "local", path: "/home", ...overrides };
}

function history(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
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

/** Каскадный фильтр «без фильтрации» — для тестов, где важен только текст. */
const NO_CASCADE: HotlistCascadeFilter = { host: "all", disk: "all", disks: [] };

describe("historyEntryLabel", () => {
  it("возвращает basename пути", () => {
    expect(historyEntryLabel(history({ path: "/var/log" }))).toBe("log");
  });

  it("возвращает '/' для корня", () => {
    expect(historyEntryLabel(history({ path: "/" }))).toBe("/");
  });

  it("отбрасывает завершающий разделитель перед вычислением basename", () => {
    expect(historyEntryLabel(history({ path: "/home/" }))).toBe("home");
  });

  it("возвращает сам путь, если разделителя нет (относительный путь)", () => {
    expect(historyEntryLabel(history({ path: "relative" }))).toBe("relative");
  });

  it("возвращает '/' для пустого пути", () => {
    expect(historyEntryLabel(history({ path: "" }))).toBe("/");
  });

  // Regression: местный путь на Windows использует `\` и букву диска — наивный
  // POSIX-only парсинг по `/` возвращал бы ВЕСЬ путь вместо basename (см.
  // lib/fsPath.baseName, которую historyEntryLabel переиспользует).
  it("возвращает basename для Windows drive-letter пути", () => {
    expect(historyEntryLabel(history({ path: "C:\\Users\\foo" }))).toBe("foo");
  });

  it("возвращает корень (без хвостового разделителя) для Windows drive-letter корня", () => {
    expect(historyEntryLabel(history({ path: "C:\\" }))).toBe("C:");
  });

  it("отбрасывает завершающий разделитель для Windows-пути", () => {
    expect(historyEntryLabel(history({ path: "C:\\Users\\foo\\" }))).toBe("foo");
  });
});

describe("encodeHostFilter / decodeHostFilter", () => {
  it("кодирует и декодирует 'all'", () => {
    expect(encodeHostFilter("all")).toBe("all");
    expect(decodeHostFilter("all")).toBe("all");
  });

  it("кодирует и декодирует local", () => {
    const encoded = encodeHostFilter({ kind: "local" });
    expect(encoded).toBe("local");
    expect(decodeHostFilter(encoded)).toEqual({ kind: "local" });
  });

  it("кодирует и декодирует remote с alias", () => {
    const encoded = encodeHostFilter({ kind: "remote", alias: "web" });
    expect(encoded).toBe("remote:web");
    expect(decodeHostFilter(encoded)).toEqual({ kind: "remote", alias: "web" });
  });

  it("декодирует неизвестное значение как 'all' (защитный фолбэк)", () => {
    expect(decodeHostFilter("garbage")).toBe("all");
  });
});

describe("collectHostFilterOptions", () => {
  it("возвращает пустой список для пустых закладок/истории", () => {
    expect(collectHostFilterOptions([], [])).toEqual([]);
  });

  it("включает local, если есть хотя бы одна local-запись (закладка или история)", () => {
    expect(collectHostFilterOptions([bookmark({ kind: "local" })], [])).toEqual([
      { kind: "local" },
    ]);
    expect(collectHostFilterOptions([], [history({ kind: "local" })])).toEqual([
      { kind: "local" },
    ]);
  });

  it("не дублирует local, если он встречается и в закладках, и в истории", () => {
    expect(
      collectHostFilterOptions([bookmark({ kind: "local" })], [history({ kind: "local" })]),
    ).toEqual([{ kind: "local" }]);
  });

  it("собирает уникальные remote-алиасы из закладок и истории", () => {
    const result = collectHostFilterOptions(
      [
        bookmark({ id: "1", kind: "remote", alias: "web", path: "/srv" }),
        bookmark({ id: "2", kind: "remote", alias: "web", path: "/srv2" }),
      ],
      [history({ kind: "remote", alias: "db", path: "/data" })],
    );
    expect(result).toEqual([
      { kind: "remote", alias: "db" },
      { kind: "remote", alias: "web" },
    ]);
  });

  it("сортирует remote-алиасы по алфавиту, local — первым", () => {
    const result = collectHostFilterOptions(
      [
        bookmark({ id: "1", kind: "remote", alias: "zeta", path: "/a" }),
        bookmark({ id: "2", kind: "local", path: "/home" }),
        bookmark({ id: "3", kind: "remote", alias: "alpha", path: "/b" }),
      ],
      [],
    );
    expect(result).toEqual([
      { kind: "local" },
      { kind: "remote", alias: "alpha" },
      { kind: "remote", alias: "zeta" },
    ]);
  });

  it("деградирует remote-закладку без alias — не попадает в remote-опции", () => {
    // targetOfBookmarkForFilter трактует remote без alias как local (см. bookmarks.ts).
    const result = collectHostFilterOptions(
      [bookmark({ kind: "remote", path: "/srv" })],
      [],
    );
    expect(result).toEqual([{ kind: "local" }]);
  });
});

describe("filterBookmarksForHotlist", () => {
  const items: Bookmark[] = [
    bookmark({ id: "1", name: "Домашняя", path: "/home/user" }),
    bookmark({ id: "2", name: "prod", kind: "remote", path: "/srv/app", alias: "web" }),
  ];

  it("без текста и без каскадного фильтра возвращает исходный массив (новая ссылка)", () => {
    const result = filterBookmarksForHotlist(items, "", NO_CASCADE);
    expect(result).toEqual(items);
    expect(result).not.toBe(items);
  });

  it("пробельный запрос эквивалентен пустому", () => {
    expect(filterBookmarksForHotlist(items, "   ", NO_CASCADE)).toEqual(items);
  });

  it("фильтрует по подстроке имени (регистронезависимо)", () => {
    expect(filterBookmarksForHotlist(items, "ДОМАШНЯЯ", NO_CASCADE)).toEqual([items[0]]);
  });

  it("НЕ фильтрует по подстроке пути — только по имени", () => {
    // Регресс: путь "/srv/app" не совпадает с именем "prod" — раньше
    // (fallback на путь) эта запись нашлась бы, что избыточно для закладок
    // (у которых уже есть осмысленное имя).
    expect(filterBookmarksForHotlist(items, "/srv", NO_CASCADE)).toEqual([]);
  });

  it("возвращает пустой список при отсутствии текстовых совпадений", () => {
    expect(filterBookmarksForHotlist(items, "nope", NO_CASCADE)).toEqual([]);
  });

  it("host: local сужает только local-закладки", () => {
    expect(
      filterBookmarksForHotlist(items, "", { host: { kind: "local" }, disk: "all", disks: [] }),
    ).toEqual([items[0]]);
  });

  it("host: remote с alias сужает только закладки этого хоста", () => {
    expect(
      filterBookmarksForHotlist(items, "", {
        host: { kind: "remote", alias: "web" },
        disk: "all",
        disks: [],
      }),
    ).toEqual([items[1]]);
  });

  it("host: remote с другим alias не находит ничего", () => {
    expect(
      filterBookmarksForHotlist(items, "", {
        host: { kind: "remote", alias: "db" },
        disk: "all",
        disks: [],
      }),
    ).toEqual([]);
  });

  it("disk сужает local-закладки по точке монтирования (найдена по префиксу пути)", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" }), disk({ path: "/mnt/data", name: "data", device: "/dev/sdb1" })];
    const onData = bookmark({ id: "3", name: "data-bm", path: "/mnt/data/proj" });
    const list = [...items, onData];
    expect(
      filterBookmarksForHotlist(list, "", { host: "all", disk: "/mnt/data", disks }),
    ).toEqual([onData]);
  });

  it("disk не применяется к remote-целям — remote-закладка не проходит непустой disk-фильтр", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" })];
    expect(
      filterBookmarksForHotlist(items, "", { host: "all", disk: "/", disks }),
    ).toEqual([items[0]]);
  });

  it("host + disk + текст комбинируются (все условия одновременно)", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" })];
    expect(
      filterBookmarksForHotlist(items, "домаш", {
        host: { kind: "local" },
        disk: "/",
        disks,
      }),
    ).toEqual([items[0]]);
  });
});

describe("filterHistoryForHotlist", () => {
  const items: HistoryEntry[] = [
    history({ kind: "local", path: "/home/user", visitedAt: 2 }),
    history({ kind: "remote", alias: "web", path: "/srv/app", visitedAt: 1 }),
  ];

  it("без текста и без каскадного фильтра возвращает исходный массив (новая ссылка)", () => {
    const result = filterHistoryForHotlist(items, "", NO_CASCADE);
    expect(result).toEqual(items);
    expect(result).not.toBe(items);
  });

  it("фильтрует по basename пути (регистронезависимо)", () => {
    expect(filterHistoryForHotlist(items, "APP", NO_CASCADE)).toEqual([items[1]]);
  });

  it("фильтрует по подстроке полного пути", () => {
    expect(filterHistoryForHotlist(items, "/home", NO_CASCADE)).toEqual([items[0]]);
  });

  it("сохраняет порядок most-recent-first при сужении", () => {
    const wide = [
      history({ path: "/a", visitedAt: 3 }),
      history({ path: "/ab", visitedAt: 2 }),
      history({ path: "/b", visitedAt: 1 }),
    ];
    expect(
      filterHistoryForHotlist(wide, "a", NO_CASCADE).map((e) => e.path),
    ).toEqual(["/a", "/ab"]);
  });

  it("возвращает пустой список при отсутствии совпадений", () => {
    expect(filterHistoryForHotlist(items, "nope", NO_CASCADE)).toEqual([]);
  });

  it("host: remote с alias сужает только записи этого хоста", () => {
    expect(
      filterHistoryForHotlist(items, "", {
        host: { kind: "remote", alias: "web" },
        disk: "all",
        disks: [],
      }),
    ).toEqual([items[1]]);
  });

  it("disk сужает local-записи по точке монтирования", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" }), disk({ path: "/mnt/data", name: "data", device: "/dev/sdb1" })];
    const onData = history({ path: "/mnt/data/proj", visitedAt: 3 });
    const list = [...items, onData];
    expect(
      filterHistoryForHotlist(list, "", { host: "all", disk: "/mnt/data", disks }),
    ).toEqual([onData]);
  });

  it("host + disk комбинируются", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" })];
    expect(
      filterHistoryForHotlist(items, "", { host: { kind: "local" }, disk: "/", disks }),
    ).toEqual([items[0]]);
  });
});

describe("recentFileLabel", () => {
  it("возвращает basename пути", () => {
    expect(recentFileLabel(recentFile({ path: "/var/log/app.log" }))).toBe("app.log");
  });

  it("возвращает сам путь для относительного", () => {
    expect(recentFileLabel(recentFile({ path: "readme.md" }))).toBe("readme.md");
  });

  it("возвращает basename для Windows drive-letter пути", () => {
    expect(recentFileLabel(recentFile({ path: "C:\\Users\\foo\\notes.md" }))).toBe("notes.md");
  });
});

describe("filterRecentFilesForHotlist", () => {
  const items: RecentFileEntry[] = [
    recentFile({ kind: "local", path: "/home/notes.txt", action: "edited", accessedAt: 2 }),
    recentFile({ kind: "remote", alias: "web", path: "/srv/cfg.conf", action: "opened", accessedAt: 1 }),
  ];

  it("без текста и без каскадного фильтра возвращает исходный массив (новая ссылка)", () => {
    const result = filterRecentFilesForHotlist(items, "", NO_CASCADE);
    expect(result).toEqual(items);
    expect(result).not.toBe(items);
  });

  it("фильтрует по basename пути (регистронезависимо)", () => {
    expect(filterRecentFilesForHotlist(items, "CFG", NO_CASCADE)).toEqual([items[1]]);
  });

  it("фильтрует по подстроке полного пути", () => {
    expect(filterRecentFilesForHotlist(items, "/home", NO_CASCADE)).toEqual([items[0]]);
  });

  it("сохраняет порядок most-recent-first при сужении", () => {
    const wide = [
      recentFile({ path: "/a.txt", accessedAt: 3 }),
      recentFile({ path: "/ab.txt", accessedAt: 2 }),
      recentFile({ path: "/b.txt", accessedAt: 1 }),
    ];
    expect(
      filterRecentFilesForHotlist(wide, "a", NO_CASCADE).map((e) => e.path),
    ).toEqual(["/a.txt", "/ab.txt"]);
  });

  it("возвращает пустой список при отсутствии совпадений", () => {
    expect(filterRecentFilesForHotlist(items, "nope", NO_CASCADE)).toEqual([]);
  });

  it("host: remote с alias сужает только записи этого хоста", () => {
    expect(
      filterRecentFilesForHotlist(items, "", {
        host: { kind: "remote", alias: "web" },
        disk: "all",
        disks: [],
      }),
    ).toEqual([items[1]]);
  });

  it("disk сужает local-записи по точке монтирования", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" }), disk({ path: "/mnt/data", name: "data", device: "/dev/sdb1" })];
    const onData = recentFile({ path: "/mnt/data/proj/main.rs", accessedAt: 3 });
    const list = [...items, onData];
    expect(
      filterRecentFilesForHotlist(list, "", { host: "all", disk: "/mnt/data", disks }),
    ).toEqual([onData]);
  });

  it("host + disk + текст комбинируются", () => {
    const disks = [disk({ path: "/", device: "/dev/sda1" })];
    expect(
      filterRecentFilesForHotlist(items, "notes", {
        host: { kind: "local" },
        disk: "/",
        disks,
      }),
    ).toEqual([items[0]]);
  });
});

describe("collectHostFilterOptions — недавние файлы", () => {
  it("включает local, если есть local-запись недавнего файла", () => {
    expect(collectHostFilterOptions([], [], [recentFile({ kind: "local" })])).toEqual([
      { kind: "local" },
    ]);
  });

  it("собирает уникальные remote-алиасы из недавних файлов", () => {
    expect(
      collectHostFilterOptions([], [], [
        recentFile({ kind: "remote", alias: "web", path: "/srv/a" }),
        recentFile({ kind: "remote", alias: "db", path: "/data/b" }),
      ]),
    ).toEqual([
      { kind: "remote", alias: "db" },
      { kind: "remote", alias: "web" },
    ]);
  });

  it("дедуплицирует alias между историей и недавними файлами", () => {
    expect(
      collectHostFilterOptions(
        [],
        [history({ kind: "remote", alias: "web", path: "/srv" })],
        [recentFile({ kind: "remote", alias: "web", path: "/srv/app.log" })],
      ),
    ).toEqual([{ kind: "remote", alias: "web" }]);
  });
});
