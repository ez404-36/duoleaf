import { describe, expect, it } from "vitest";
import type { FileEntry } from "@/types/sftp";
import {
  MAX_SUGGESTIONS,
  completePath,
  commonNamePrefix,
  completePathPrefix,
  filterDirSuggestions,
  splitTypedPath,
} from "./pathSuggest";

function dir(name: string): FileEntry {
  return {
    name,
    kind: "directory",
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

function fileEntry(name: string): FileEntry {
  return { ...dir(name), kind: "file" };
}

describe("splitTypedPath", () => {
  it("разбивает частичный путь на dir и leaf", () => {
    expect(splitTypedPath("/var/lo")).toEqual({ dir: "/var", leaf: "lo" });
  });
  it("завершающий / — листать директорию без фильтра", () => {
    expect(splitTypedPath("/var/")).toEqual({ dir: "/var", leaf: "" });
  });
  it("корень", () => {
    expect(splitTypedPath("/")).toEqual({ dir: "/", leaf: "" });
  });
  it("первый уровень от корня", () => {
    expect(splitTypedPath("/ho")).toEqual({ dir: "/", leaf: "ho" });
  });
  it("относительный путь — null", () => {
    expect(splitTypedPath("var/lo")).toBeNull();
    expect(splitTypedPath("")).toBeNull();
  });
  it("Windows: буква диска — dir с завершающим разделителем", () => {
    expect(splitTypedPath("C:\\Us")).toEqual({ dir: "C:\\", leaf: "Us" });
  });
  it("Windows: вложенный путь", () => {
    expect(splitTypedPath("C:\\Users\\do")).toEqual({ dir: "C:\\Users", leaf: "do" });
  });
  it("Windows: завершающий разделитель — листать без фильтра", () => {
    expect(splitTypedPath("C:\\Users\\")).toEqual({ dir: "C:\\Users", leaf: "" });
  });
  it("Windows: UNC-путь", () => {
    expect(splitTypedPath("\\\\server\\share\\di")).toEqual({
      dir: "\\\\server\\share",
      leaf: "di",
    });
  });
});

describe("filterDirSuggestions", () => {
  const listing = [dir("Music"), dir("media"), dir("modules"), fileEntry("map.txt"), dir("bin")];

  it("только директории с префиксом leaf (регистронезависимо)", () => {
    expect(filterDirSuggestions(listing, "m")).toEqual(["media", "modules", "Music"]);
  });
  it("исключает файлы даже при совпадении префикса", () => {
    expect(filterDirSuggestions(listing, "ma")).toEqual([]);
  });
  it("пустой leaf — все директории отсортированы", () => {
    expect(filterDirSuggestions(listing, "")).toEqual(["bin", "media", "modules", "Music"]);
  });
  it("ограничивает число подсказок", () => {
    const many = Array.from({ length: MAX_SUGGESTIONS + 10 }, (_, i) =>
      dir(`d${String(i).padStart(3, "0")}`),
    );
    expect(filterDirSuggestions(many, "d")).toHaveLength(MAX_SUGGESTIONS);
  });
});

describe("completePath", () => {
  it("заменяет leaf выбранным именем и добавляет /", () => {
    expect(completePath("/var/lo", "log")).toBe("/var/log/");
  });
  it("после завершающего / дополняет вложенную папку", () => {
    expect(completePath("/var/", "log")).toBe("/var/log/");
  });
  it("от корня", () => {
    expect(completePath("/", "home")).toBe("/home/");
  });
  it("относительный draft — база = сам draft (joinPath делает абсолютным)", () => {
    // splitTypedPath вернёт null для относительного draft, база = draft,
    // joinPath("garbage","x") = "garbage/x" → добавляется завершающий "/".
    expect(completePath("garbage", "x")).toBe("garbage/x/");
  });
  it("Windows: дополняет с нативным разделителем", () => {
    expect(completePath("C:\\Us", "Users")).toBe("C:\\Users\\");
  });
  it("Windows: после завершающего разделителя дополняет вложенную папку", () => {
    expect(completePath("C:\\Users\\", "docs")).toBe("C:\\Users\\docs\\");
  });
});

describe("commonNamePrefix", () => {
  it("общий префикс без регистра из первого имени (регистр ФС)", () => {
    expect(commonNamePrefix(["Downloads", "documents"])).toBe("Do");
    expect(commonNamePrefix(["Documents", "documentation"])).toBe("Document");
  });
  it("без совпадений — пустая строка", () => {
    expect(commonNamePrefix(["abc", "xyz"])).toBe("");
  });
  it("пустой список / пустые имена", () => {
    expect(commonNamePrefix([])).toBe("");
    expect(commonNamePrefix(["", "a"])).toBe("");
  });
  it("не рвёт суррогатную пару при общем префиксе", () => {
    expect(commonNamePrefix(["📁a", "📁b"])).toBe("📁");
  });
});

describe("completePathPrefix", () => {
  it("заменяет leaf префиксом без завершающего разделителя", () => {
    expect(completePathPrefix("/var/l", "lo")).toBe("/var/lo");
  });
  it("префикс уже равен набранному — текст не меняется по смыслу", () => {
    expect(completePathPrefix("/var/l", "l")).toBe("/var/l");
  });
  it("от корня", () => {
    expect(completePathPrefix("/ho", "ho")).toBe("/ho");
  });
  it("Windows: нативный разделитель", () => {
    expect(completePathPrefix("C:\\Us", "Use")).toBe("C:\\Use");
  });
  it("относительный draft — без изменений", () => {
    expect(completePathPrefix("garbage", "g")).toBe("garbage");
  });
});
