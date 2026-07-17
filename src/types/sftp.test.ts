import { describe, expect, it } from "vitest";
import type { FileEntry } from "./sftp";
import { isDirectory, isFileEntry, transferFraction } from "./sftp";

const dir: FileEntry = {
  name: "src",
  kind: "directory",
  size: null,
  uid: 1000,
  gid: 1000,
  permissions: 0o755,
  atime: 1,
  mtime: 2,
  birthtime: 3,
};

describe("transferFraction", () => {
  it("вычисляет долю", () => {
    expect(transferFraction({ transferred: 25, total: 100 })).toBe(0.25);
  });

  it("null без общего размера", () => {
    expect(transferFraction({ transferred: 25, total: null })).toBeNull();
  });

  it("нулевой размер = завершено", () => {
    expect(transferFraction({ transferred: 0, total: 0 })).toBe(1);
  });

  it("не превышает 1", () => {
    expect(transferFraction({ transferred: 200, total: 100 })).toBe(1);
  });
});

describe("isDirectory", () => {
  it("true для директории", () => {
    expect(isDirectory(dir)).toBe(true);
  });

  it("false для файла", () => {
    expect(isDirectory({ ...dir, kind: "file" })).toBe(false);
  });
});

describe("isFileEntry", () => {
  it("принимает корректную запись", () => {
    expect(isFileEntry(dir)).toBe(true);
  });

  it("принимает запись со всеми null-полями", () => {
    expect(
      isFileEntry({
        name: "f",
        kind: "file",
        size: null,
        uid: null,
        gid: null,
        permissions: null,
        atime: null,
        mtime: null,
        birthtime: null,
      }),
    ).toBe(true);
  });

  it("отклоняет не-объект", () => {
    expect(isFileEntry(null)).toBe(false);
    expect(isFileEntry("x")).toBe(false);
  });

  it("отклоняет неизвестный kind", () => {
    expect(isFileEntry({ ...dir, kind: "socket" })).toBe(false);
  });

  it("отклоняет неверный тип name", () => {
    expect(isFileEntry({ ...dir, name: 5 })).toBe(false);
  });

  it("отклоняет неверный тип size", () => {
    expect(isFileEntry({ ...dir, size: "10" })).toBe(false);
  });

  it("отклоняет неверный тип permissions", () => {
    expect(isFileEntry({ ...dir, permissions: "755" })).toBe(false);
  });

  it("отклоняет неверный тип birthtime", () => {
    expect(isFileEntry({ ...dir, birthtime: "3" })).toBe(false);
  });
});
