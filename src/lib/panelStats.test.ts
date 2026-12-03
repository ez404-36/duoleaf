import { describe, expect, it } from "vitest";
import type { FileEntry } from "@/types/sftp";
import { computePanelStats, countGroupTargets } from "./panelStats";

function entry(name: string, kind: FileEntry["kind"], size: number | null = 0): FileEntry {
  return {
    name,
    kind,
    size,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

/** Множество выделенных имён из списка. */
function sel(...names: string[]): ReadonlySet<string> {
  return new Set(names);
}

describe("computePanelStats", () => {
  it("пустой список — все нули", () => {
    expect(computePanelStats([], sel())).toEqual({
      selFiles: 0,
      totalFiles: 0,
      selDirs: 0,
      totalDirs: 0,
      selSize: 0,
      totalSize: 0,
    });
  });

  it("ничего не выделено — итоги считаются, выделенное нулевое", () => {
    const entries = [entry("a", "file", 100), entry("d", "directory"), entry("b", "file", 200)];
    expect(computePanelStats(entries, sel())).toEqual({
      selFiles: 0,
      totalFiles: 2,
      selDirs: 0,
      totalDirs: 1,
      selSize: 0,
      totalSize: 300,
    });
  });

  it("всё выделено — выделенное равно итогам", () => {
    const entries = [entry("a", "file", 100), entry("d", "directory"), entry("b", "file", 200)];
    const stats = computePanelStats(entries, sel("a", "d", "b"));
    expect(stats).toEqual({
      selFiles: 2,
      totalFiles: 2,
      selDirs: 1,
      totalDirs: 1,
      selSize: 300,
      totalSize: 300,
    });
  });

  it("только файлы", () => {
    const entries = [entry("a", "file", 10), entry("b", "file", 20), entry("c", "file", 30)];
    const stats = computePanelStats(entries, sel("a", "c"));
    expect(stats).toEqual({
      selFiles: 2,
      totalFiles: 3,
      selDirs: 0,
      totalDirs: 0,
      selSize: 40,
      totalSize: 60,
    });
  });

  it("только папки — в размер не входят", () => {
    const entries = [entry("d1", "directory"), entry("d2", "directory")];
    const stats = computePanelStats(entries, sel("d1"));
    expect(stats).toEqual({
      selFiles: 0,
      totalFiles: 0,
      selDirs: 1,
      totalDirs: 2,
      selSize: 0,
      totalSize: 0,
    });
  });

  it("смешанные файлы и папки", () => {
    const entries = [
      entry("a", "file", 100),
      entry("d1", "directory"),
      entry("b", "file", 50),
      entry("d2", "directory"),
      entry("c", "file", 25),
    ];
    const stats = computePanelStats(entries, sel("a", "d1"));
    expect(stats).toEqual({
      selFiles: 1,
      totalFiles: 3,
      selDirs: 1,
      totalDirs: 2,
      selSize: 100,
      totalSize: 175,
    });
  });

  it("size===null трактуется как 0, сумма не NaN", () => {
    const entries = [
      entry("a", "file", null),
      entry("b", "file", 200),
      entry("c", "file", null),
    ];
    const stats = computePanelStats(entries, sel("a", "b", "c"));
    expect(Number.isNaN(stats.selSize)).toBe(false);
    expect(Number.isNaN(stats.totalSize)).toBe(false);
    expect(stats.selSize).toBe(200);
    expect(stats.totalSize).toBe(200);
    expect(stats.selFiles).toBe(3);
    expect(stats.totalFiles).toBe(3);
  });

  it("выделенный файл с null-размером не ломает выделенную сумму", () => {
    const entries = [entry("a", "file", null), entry("b", "file", 300)];
    const stats = computePanelStats(entries, sel("a"));
    expect(Number.isNaN(stats.selSize)).toBe(false);
    expect(stats.selSize).toBe(0);
    expect(stats.totalSize).toBe(300);
  });

  it("симлинк считается файлом, а не папкой", () => {
    const entries = [entry("link", "symlink", 42), entry("d", "directory")];
    const stats = computePanelStats(entries, sel("link"));
    expect(stats.selFiles).toBe(1);
    expect(stats.totalFiles).toBe(1);
    expect(stats.selDirs).toBe(0);
    expect(stats.totalDirs).toBe(1);
    expect(stats.selSize).toBe(42);
    expect(stats.totalSize).toBe(42);
  });

  it("kind=other считается файлом", () => {
    const entries = [entry("sock", "other", 8)];
    const stats = computePanelStats(entries, sel("sock"));
    expect(stats.selFiles).toBe(1);
    expect(stats.totalFiles).toBe(1);
    expect(stats.selDirs).toBe(0);
    expect(stats.totalDirs).toBe(0);
    expect(stats.selSize).toBe(8);
  });

  it("выделенное имя, которого нет в entries, игнорируется", () => {
    const entries = [entry("a", "file", 100)];
    const stats = computePanelStats(entries, sel("ghost", "a"));
    expect(stats.selFiles).toBe(1);
    expect(stats.selSize).toBe(100);
    expect(stats.totalFiles).toBe(1);
  });
});

describe("countGroupTargets", () => {
  it("пустой список — нули", () => {
    expect(countGroupTargets([])).toEqual({ dirs: 0, files: 0 });
  });

  it("считает папки и файлы, симлинк/other относятся к файлам", () => {
    const targets = [
      entry("d1", "directory"),
      entry("a", "file"),
      entry("link", "symlink"),
      entry("d2", "directory"),
      entry("b", "other"),
    ];
    expect(countGroupTargets(targets)).toEqual({ dirs: 2, files: 3 });
  });
});
