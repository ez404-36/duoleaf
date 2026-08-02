import { describe, expect, it } from "vitest";
import {
  isHistoryEntry,
  sourceOfHistoryEntry,
  targetOfHistoryEntry,
  type HistoryEntry,
} from "./history";

describe("targetOfHistoryEntry", () => {
  it("строит local-цель", () => {
    const entry: HistoryEntry = { kind: "local", path: "/home", visitedAt: 1 };
    expect(targetOfHistoryEntry(entry)).toEqual({ kind: "local", path: "/home" });
  });

  it("строит remote-цель с alias", () => {
    const entry: HistoryEntry = {
      kind: "remote",
      alias: "web",
      path: "/srv",
      visitedAt: 1,
    };
    expect(targetOfHistoryEntry(entry)).toEqual({
      kind: "remote",
      alias: "web",
      path: "/srv",
    });
  });
});

describe("sourceOfHistoryEntry", () => {
  it("возвращает local-источник для local-записи", () => {
    const entry: HistoryEntry = { kind: "local", path: "/home", visitedAt: 1 };
    expect(sourceOfHistoryEntry(entry)).toEqual({ kind: "local" });
  });

  it("возвращает remote-источник для remote-записи", () => {
    const entry: HistoryEntry = {
      kind: "remote",
      alias: "web",
      path: "/srv",
      visitedAt: 1,
    };
    expect(sourceOfHistoryEntry(entry)).toEqual({ kind: "remote", alias: "web" });
  });
});

describe("isHistoryEntry", () => {
  it("принимает валидную local-запись", () => {
    expect(isHistoryEntry({ kind: "local", path: "/p", visitedAt: 1 })).toBe(true);
  });

  it("принимает валидную remote-запись с alias", () => {
    expect(
      isHistoryEntry({ kind: "remote", path: "/p", alias: "web", visitedAt: 1 }),
    ).toBe(true);
  });

  it("отклоняет remote без alias", () => {
    expect(isHistoryEntry({ kind: "remote", path: "/p", visitedAt: 1 })).toBe(false);
  });

  it("отклоняет неверный kind", () => {
    expect(isHistoryEntry({ kind: "other", path: "/p", visitedAt: 1 })).toBe(false);
  });

  it("отклоняет отсутствующие поля и не-объекты", () => {
    expect(isHistoryEntry({ kind: "local" })).toBe(false);
    expect(isHistoryEntry(null)).toBe(false);
    expect(isHistoryEntry("str")).toBe(false);
    expect(isHistoryEntry(42)).toBe(false);
  });

  it("отклоняет неверные типы полей", () => {
    expect(isHistoryEntry({ kind: "local", path: 5, visitedAt: 1 })).toBe(false);
    expect(isHistoryEntry({ kind: "local", path: "/p", visitedAt: "1" })).toBe(false);
  });
});
