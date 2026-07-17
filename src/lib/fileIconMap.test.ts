import { describe, expect, it } from "vitest";
import type { FileEntry, FileKind } from "@/types/sftp";
import { extensionOf, iconNameForEntry, USED_ICON_NAMES } from "./fileIconMap";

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

describe("extensionOf", () => {
  it("возвращает расширение в нижнем регистре", () => {
    expect(extensionOf("App.TS")).toBe("ts");
    expect(extensionOf("photo.JPG")).toBe("jpg");
  });

  it("берёт последний сегмент при двойном расширении", () => {
    expect(extensionOf("archive.tar.gz")).toBe("gz");
  });

  it("null для файла без точки", () => {
    expect(extensionOf("Makefile")).toBeNull();
  });

  it("null для dot-файла (ведущая точка, нет иного расширения)", () => {
    expect(extensionOf(".gitignore")).toBeNull();
    expect(extensionOf(".env")).toBeNull();
  });

  it("null для точки в конце имени", () => {
    expect(extensionOf("weird.")).toBeNull();
  });
});

describe("iconNameForEntry", () => {
  it("директория → null (рисуется kind-фолбэком), даже с расширением в имени", () => {
    expect(iconNameForEntry(entry("src", "directory"))).toBeNull();
    expect(iconNameForEntry(entry("build.ts", "directory"))).toBeNull();
  });

  it("спец-имя файла целиком (регистронезависимо)", () => {
    expect(iconNameForEntry(entry("package.json"))).toBe("nodejs");
    expect(iconNameForEntry(entry("PACKAGE.JSON"))).toBe("nodejs");
    expect(iconNameForEntry(entry("Dockerfile"))).toBe("docker");
    expect(iconNameForEntry(entry("Makefile"))).toBe("makefile");
    expect(iconNameForEntry(entry(".gitignore"))).toBe("git");
    expect(iconNameForEntry(entry("LICENSE"))).toBe("license");
  });

  it("по расширению (регистронезависимо)", () => {
    expect(iconNameForEntry(entry("app.ts"))).toBe("typescript");
    expect(iconNameForEntry(entry("Component.TSX"))).toBe("react_ts");
    expect(iconNameForEntry(entry("IMG.PNG"))).toBe("image");
    expect(iconNameForEntry(entry("style.scss"))).toBe("sass");
    expect(iconNameForEntry(entry("main.rs"))).toBe("rust");
  });

  it("двойное расширение → иконка последнего сегмента", () => {
    expect(iconNameForEntry(entry("backup.tar.gz"))).toBe("zip");
  });

  it("спец-имя имеет приоритет над расширением", () => {
    // tsconfig.json: расширение json → json, но спец-имя → tsconfig.
    expect(iconNameForEntry(entry("tsconfig.json"))).toBe("tsconfig");
  });

  it("неизвестное расширение → null", () => {
    expect(iconNameForEntry(entry("data.zzz"))).toBeNull();
  });

  it("файл без расширения и не спец-имя → null", () => {
    expect(iconNameForEntry(entry("noext"))).toBeNull();
  });

  it("симлинк резолвится по расширению (не игнорируется как directory)", () => {
    expect(iconNameForEntry(entry("link.js", "symlink"))).toBe("javascript");
  });
});

describe("USED_ICON_NAMES", () => {
  it("содержит уникальные отсортированные имена без дублей", () => {
    const set = new Set(USED_ICON_NAMES);
    expect(set.size).toBe(USED_ICON_NAMES.length);
    const sorted = [...USED_ICON_NAMES].sort();
    expect(USED_ICON_NAMES).toEqual(sorted);
  });

  it("включает ключевые иконки набора", () => {
    for (const name of ["javascript", "typescript", "pdf", "image", "video", "zip", "word"]) {
      expect(USED_ICON_NAMES).toContain(name);
    }
  });
});
