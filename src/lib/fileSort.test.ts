import { describe, expect, it } from "vitest";
import type { FileEntry } from "@/types/sftp";
import {
  filterEntries,
  filterHidden,
  formatMtime,
  formatPermissions,
  formatSize,
  sortEntries,
  toggleSort,
} from "./fileSort";

function entry(name: string, kind: FileEntry["kind"], size = 0, mtime = 0): FileEntry {
  return {
    name,
    kind,
    size,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime,
    birthtime: null,
  };
}

function withPerms(name: string, permissions: number | null): FileEntry {
  return { ...entry(name, "file"), permissions };
}

describe("sortEntries", () => {
  it("группирует директории выше файлов", () => {
    const list = [entry("b.txt", "file"), entry("a-dir", "directory")];
    const sorted = sortEntries(list, { key: "name", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["a-dir", "b.txt"]);
  });

  it("сортирует по имени asc", () => {
    const list = [entry("c", "file"), entry("a", "file"), entry("b", "file")];
    const sorted = sortEntries(list, { key: "name", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["a", "b", "c"]);
  });

  it("сортирует по имени desc", () => {
    const list = [entry("a", "file"), entry("b", "file")];
    const sorted = sortEntries(list, { key: "name", dir: "desc" });
    expect(sorted.map((e) => e.name)).toEqual(["b", "a"]);
  });

  it("сортирует по размеру", () => {
    const list = [entry("a", "file", 30), entry("b", "file", 10), entry("c", "file", 20)];
    const sorted = sortEntries(list, { key: "size", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["b", "c", "a"]);
  });

  it("сортирует по mtime", () => {
    const list = [entry("a", "file", 0, 300), entry("b", "file", 0, 100)];
    const sorted = sortEntries(list, { key: "mtime", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["b", "a"]);
  });

  it("сортирует по kind", () => {
    const list = [entry("a", "symlink"), entry("b", "file")];
    const sorted = sortEntries(list, { key: "kind", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["b", "a"]);
  });

  it("сортирует по perms (числовому mode), а не по типу", () => {
    const list = [withPerms("a", 0o755), withPerms("b", 0o600), withPerms("c", 0o644)];
    const sorted = sortEntries(list, { key: "perms", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["b", "c", "a"]);
  });

  it("perms: null трактуется ниже любого mode", () => {
    const list = [withPerms("a", 0o000), withPerms("b", null)];
    const sorted = sortEntries(list, { key: "perms", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["b", "a"]);
  });

  it("не мутирует исходный массив", () => {
    const list = [entry("b", "file"), entry("a", "file")];
    sortEntries(list, { key: "name", dir: "asc" });
    expect(list.map((e) => e.name)).toEqual(["b", "a"]);
  });

  it("разрешает равенство по имени", () => {
    const list = [entry("b", "file", 10), entry("a", "file", 10)];
    const sorted = sortEntries(list, { key: "size", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["a", "b"]);
  });

  it("null-размер трактуется как 0", () => {
    const a: FileEntry = { ...entry("a", "file"), size: null };
    const b = entry("b", "file", 5);
    const sorted = sortEntries([b, a], { key: "size", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["a", "b"]);
  });

  it("null-mtime трактуется как 0", () => {
    const a: FileEntry = { ...entry("a", "file"), mtime: null };
    const b = entry("b", "file", 0, 5);
    const sorted = sortEntries([b, a], { key: "mtime", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["a", "b"]);
  });

  it("foldersFirst=false: папки не группируются, сортировка идёт только по ключу", () => {
    const list = [entry("b.txt", "file"), entry("a-dir", "directory")];
    const sorted = sortEntries(list, { key: "name", dir: "asc" }, false);
    expect(sorted.map((e) => e.name)).toEqual(["a-dir", "b.txt"]);
  });

  it("foldersFirst=false: файл может оказаться выше директории по алфавиту", () => {
    const list = [entry("z-dir", "directory"), entry("a.txt", "file")];
    const sorted = sortEntries(list, { key: "name", dir: "asc" }, false);
    expect(sorted.map((e) => e.name)).toEqual(["a.txt", "z-dir"]);
  });

  it("foldersFirst по умолчанию true (обратная совместимость)", () => {
    const list = [entry("b.txt", "file"), entry("a-dir", "directory")];
    const sorted = sortEntries(list, { key: "name", dir: "asc" });
    expect(sorted.map((e) => e.name)).toEqual(["a-dir", "b.txt"]);
  });
});

describe("filterEntries", () => {
  it("матчит подстроку в начале/середине/конце имени", () => {
    const list = [entry("readme.md", "file"), entry("index.ts", "file"), entry("main.rs", "file")];
    expect(filterEntries(list, "read").map((e) => e.name)).toEqual(["readme.md"]);
    expect(filterEntries(list, "dex").map((e) => e.name)).toEqual(["index.ts"]);
    expect(filterEntries(list, ".rs").map((e) => e.name)).toEqual(["main.rs"]);
  });

  it("регистронезависим", () => {
    const list = [entry("ReadMe", "file"), entry("Other", "file")];
    expect(filterEntries(list, "readme").map((e) => e.name)).toEqual(["ReadMe"]);
    expect(filterEntries(list, "OTHER").map((e) => e.name)).toEqual(["Other"]);
  });

  it("пустой/пробельный query возвращает весь список в том же порядке", () => {
    const list = [entry("c", "file"), entry("a", "directory"), entry("b", "file")];
    expect(filterEntries(list, "").map((e) => e.name)).toEqual(["c", "a", "b"]);
    expect(filterEntries(list, "   ").map((e) => e.name)).toEqual(["c", "a", "b"]);
  });

  it("нет совпадений → пустой массив", () => {
    const list = [entry("a", "file"), entry("b", "file")];
    expect(filterEntries(list, "zzz")).toEqual([]);
  });

  it("трактует спецсимволы как литералы, а не regex", () => {
    const list = [entry("a.txt", "file"), entry("axtxt", "file"), entry("data*", "file")];
    // Точка — литерал: ".txt" не матчит "axtxt" (где вместо точки — 'x').
    expect(filterEntries(list, ".txt").map((e) => e.name)).toEqual(["a.txt"]);
    // Звёздочка — литерал, а не «любой символ».
    expect(filterEntries(list, "*").map((e) => e.name)).toEqual(["data*"]);
  });

  it("не мутирует исходный массив", () => {
    const list = [entry("a", "file"), entry("b", "file")];
    filterEntries(list, "a");
    expect(list.map((e) => e.name)).toEqual(["a", "b"]);
  });
});

describe("filterHidden", () => {
  it("showHidden=false отсекает записи с именем, начинающимся на точку", () => {
    const list = [entry(".bashrc", "file"), entry("readme.md", "file"), entry(".git", "directory")];
    expect(filterHidden(list, false).map((e) => e.name)).toEqual(["readme.md"]);
  });

  it("showHidden=true возвращает весь список в том же порядке", () => {
    const list = [entry(".bashrc", "file"), entry("readme.md", "file")];
    expect(filterHidden(list, true).map((e) => e.name)).toEqual([".bashrc", "readme.md"]);
  });

  it("не мутирует исходный массив", () => {
    const list = [entry(".hidden", "file"), entry("visible", "file")];
    filterHidden(list, false);
    expect(list.map((e) => e.name)).toEqual([".hidden", "visible"]);
  });
});

describe("toggleSort", () => {
  it("переключает направление для того же ключа", () => {
    expect(toggleSort({ key: "name", dir: "asc" }, "name")).toEqual({ key: "name", dir: "desc" });
    expect(toggleSort({ key: "name", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
  });

  it("новый ключ = asc", () => {
    expect(toggleSort({ key: "name", dir: "desc" }, "size")).toEqual({ key: "size", dir: "asc" });
  });
});

describe("formatSize", () => {
  it("директория = <DIR>", () => {
    expect(formatSize(1000, true)).toBe("<DIR>");
  });

  it("null = пусто", () => {
    expect(formatSize(null, false)).toBe("");
  });

  it("байты", () => {
    expect(formatSize(512, false)).toBe("512 Б");
  });

  it("Кб", () => {
    expect(formatSize(2048, false)).toBe("2 Кб");
  });

  it("Мб с округлением", () => {
    expect(formatSize(1_572_864, false)).toBe("1.5 Мб");
  });

  it("большие единицы (Гб)", () => {
    expect(formatSize(3 * 1024 * 1024 * 1024, false)).toBe("3 Гб");
  });
});

describe("formatMtime", () => {
  it("null = пусто", () => {
    expect(formatMtime(null)).toBe("");
  });

  it("форматирует дату-время", () => {
    // 2021-01-01 00:00:00 UTC — проверяем формат, не конкретную зону.
    const result = formatMtime(1_609_459_200);
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});

describe("formatPermissions", () => {
  it("null = пусто", () => {
    expect(formatPermissions(null)).toBe("");
  });

  it("0o755 = rwxr-xr-x", () => {
    expect(formatPermissions(0o755)).toBe("rwxr-xr-x");
  });

  it("0o644 = rw-r--r--", () => {
    expect(formatPermissions(0o644)).toBe("rw-r--r--");
  });

  it("0o000 = ---------", () => {
    expect(formatPermissions(0o000)).toBe("---------");
  });

  it("0o777 = rwxrwxrwx", () => {
    expect(formatPermissions(0o777)).toBe("rwxrwxrwx");
  });
});
