import { describe, expect, it } from "vitest";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { VIEWER_SIZE_LIMIT, canEditInApp, canViewInApp } from "./viewableFile";

function entry(name: string, overrides?: Partial<FileEntry>): FileEntry {
  return {
    name,
    kind: "file",
    size: 10,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
    ...overrides,
  };
}

describe("canViewInApp", () => {
  it.each(["notes.txt", "photo.png", "script", "Makefile", ".gitignore"])(
    "разрешает формат без известной бинарной природы: %s",
    (name) => {
      expect(canViewInApp(entry(name))).toBe(true);
    },
  );

  it.each([
    "document.pdf",
    "archive.tar.gz",
    "movie.mp4",
    "app.exe",
    "kernel.bin",
    "icon.ico",
    "font.woff2",
  ])("запрещает известный неподдерживаемый формат: %s", (name) => {
    expect(canViewInApp(entry(name))).toBe(false);
  });

  it("запрещает директории, спец-записи и файл больше лимита просмотрщика", () => {
    expect(canViewInApp(entry("dir", { kind: "directory" }))).toBe(false);
    expect(canViewInApp(entry("pipe", { kind: "other" }))).toBe(false);
    expect(canViewInApp(entry("big.txt", { size: VIEWER_SIZE_LIMIT + 1 }))).toBe(false);
    expect(canViewInApp(entry("remote.txt", { size: null }))).toBe(true);
  });
});

describe("canEditInApp", () => {
  const local: PanelSource = { kind: "local" };

  it("разрешает локальный текст и файл без известного бинарного расширения", () => {
    expect(canEditInApp(entry("notes.txt"), local)).toBe(true);
    expect(canEditInApp(entry("script"), local)).toBe(true);
    expect(canEditInApp(entry(".gitignore"), local)).toBe(true);
  });

  it("запрещает изображения, заведомо бинарные форматы и большие файлы", () => {
    expect(canEditInApp(entry("image.png"), local)).toBe(false);
    expect(canEditInApp(entry("vector.svg"), local)).toBe(false);
    expect(canEditInApp(entry("document.pdf"), local)).toBe(false);
    expect(canEditInApp(entry("movie.mp4"), local)).toBe(false);
    expect(canEditInApp(entry("big.txt", { size: VIEWER_SIZE_LIMIT + 1 }), local)).toBe(false);
  });

  it("запрещает спец-записи и не-локальные источники", () => {
    expect(canEditInApp(entry("dir", { kind: "directory" }), local)).toBe(false);
    expect(canEditInApp(entry("pipe", { kind: "other" }), local)).toBe(false);
    expect(canEditInApp(entry("notes.txt"), { kind: "remote", alias: "web" })).toBe(false);
    expect(canEditInApp(entry("notes.txt"), { kind: "mtp", deviceId: "p", storageId: 1 })).toBe(
      false,
    );
  });
});
