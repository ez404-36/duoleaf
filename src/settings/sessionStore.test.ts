import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllPanelSessions,
  clearPanelSession,
  loadPanelSession,
  savePanelSession,
} from "./sessionStore";
import type { SavedPanelSession } from "./sessionStore";

/** Простой in-memory Storage для тестов (см. settingsStore.test.ts). */
class MemStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

/** Storage, бросающий на любой доступ (приватный режим). */
class ThrowingStorage implements Storage {
  get length(): number {
    return 0;
  }
  clear(): void {
    throw new Error("denied");
  }
  getItem(): string | null {
    throw new Error("denied");
  }
  key(): string | null {
    throw new Error("denied");
  }
  removeItem(): void {
    throw new Error("denied");
  }
  setItem(): void {
    throw new Error("denied");
  }
}

let storage: MemStorage;
beforeEach(() => {
  storage = new MemStorage();
});

const localSession: SavedPanelSession = {
  tabs: [
    { source: { kind: "local" }, path: "/home/user", pinned: true },
    { source: { kind: "local" }, path: "/tmp", pinned: false },
  ],
  activeIndex: 1,
};

const remoteSession: SavedPanelSession = {
  tabs: [
    { source: { kind: "remote", alias: "web", user: "root" }, path: "/var/www", pinned: false },
    { source: { kind: "remote", alias: "db" }, path: "/etc", pinned: true },
  ],
  activeIndex: 0,
};

describe("loadPanelSession / savePanelSession", () => {
  it("пустое хранилище → null", () => {
    expect(loadPanelSession(storage, "left")).toBeNull();
  });

  it("undefined-хранилище → null", () => {
    expect(loadPanelSession(undefined, "left")).toBeNull();
  });

  it("round-trip: savePanelSession → loadPanelSession возвращает то же (local)", () => {
    savePanelSession(storage, "left", localSession);
    expect(loadPanelSession(storage, "left")).toEqual(localSession);
  });

  it("round-trip: savePanelSession → loadPanelSession возвращает то же (remote, включая user)", () => {
    savePanelSession(storage, "right", remoteSession);
    expect(loadPanelSession(storage, "right")).toEqual(remoteSession);
  });

  it("сессии left и right независимы (разные ключи)", () => {
    savePanelSession(storage, "left", localSession);
    savePanelSession(storage, "right", remoteSession);
    expect(loadPanelSession(storage, "left")).toEqual(localSession);
    expect(loadPanelSession(storage, "right")).toEqual(remoteSession);
  });

  it("битый JSON в хранилище → null (не бросает)", () => {
    storage.setItem("duoleaf.session.left", "{ not valid json");
    expect(() => loadPanelSession(storage, "left")).not.toThrow();
    expect(loadPanelSession(storage, "left")).toBeNull();
  });

  it("пустой список вкладок → null (вырожденная сессия недопустима)", () => {
    storage.setItem("duoleaf.session.left", JSON.stringify({ tabs: [], activeIndex: 0 }));
    expect(loadPanelSession(storage, "left")).toBeNull();
  });

  it("невалидные вкладки отфильтровываются, валидные сохраняются", () => {
    storage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [
          { source: { kind: "local" }, path: "/home", pinned: false },
          { source: { kind: "bogus" }, path: "/x", pinned: false },
          { source: { kind: "remote" }, path: "/no-alias", pinned: false },
          "garbage",
          null,
        ],
        activeIndex: 0,
      }),
    );
    expect(loadPanelSession(storage, "left")).toEqual({
      tabs: [{ source: { kind: "local" }, path: "/home", pinned: false }],
      activeIndex: 0,
    });
  });

  it("activeIndex вне диапазона деградирует к 0", () => {
    storage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "local" }, path: "/home", pinned: false }],
        activeIndex: 5,
      }),
    );
    expect(loadPanelSession(storage, "left")?.activeIndex).toBe(0);
  });

  it("activeIndex отрицательный/нецелый деградирует к 0", () => {
    storage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "local" }, path: "/home", pinned: false }],
        activeIndex: -1,
      }),
    );
    expect(loadPanelSession(storage, "left")?.activeIndex).toBe(0);
    storage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "local" }, path: "/home", pinned: false }],
        activeIndex: 1.5,
      }),
    );
    expect(loadPanelSession(storage, "left")?.activeIndex).toBe(0);
  });

  it("отсутствующее поле tabs → null", () => {
    storage.setItem("duoleaf.session.left", JSON.stringify({ activeIndex: 0 }));
    expect(loadPanelSession(storage, "left")).toBeNull();
  });

  it("не бросает при недоступном хранилище (чтение/запись)", () => {
    const throwing = new ThrowingStorage();
    expect(() => loadPanelSession(throwing, "left")).not.toThrow();
    expect(loadPanelSession(throwing, "left")).toBeNull();
    expect(() => savePanelSession(throwing, "left", localSession)).not.toThrow();
  });

  it("savePanelSession/loadPanelSession — no-op с undefined-хранилищем", () => {
    expect(() => savePanelSession(undefined, "left", localSession)).not.toThrow();
    expect(loadPanelSession(undefined, "left")).toBeNull();
  });
});

describe("clearPanelSession / clearAllPanelSessions", () => {
  it("удаляет сохранённую сессию панели", () => {
    savePanelSession(storage, "left", localSession);
    clearPanelSession(storage, "left");
    expect(loadPanelSession(storage, "left")).toBeNull();
  });

  it("clearPanelSession не трогает сессию другой панели", () => {
    savePanelSession(storage, "left", localSession);
    savePanelSession(storage, "right", remoteSession);
    clearPanelSession(storage, "left");
    expect(loadPanelSession(storage, "left")).toBeNull();
    expect(loadPanelSession(storage, "right")).toEqual(remoteSession);
  });

  it("clearAllPanelSessions удаляет сессии ОБЕИХ панелей", () => {
    savePanelSession(storage, "left", localSession);
    savePanelSession(storage, "right", remoteSession);
    clearAllPanelSessions(storage);
    expect(loadPanelSession(storage, "left")).toBeNull();
    expect(loadPanelSession(storage, "right")).toBeNull();
  });

  it("не бросает при undefined-хранилище/сбое удаления", () => {
    const throwing = new ThrowingStorage();
    expect(() => clearPanelSession(undefined, "left")).not.toThrow();
    expect(() => clearPanelSession(throwing, "left")).not.toThrow();
    expect(() => clearAllPanelSessions(undefined)).not.toThrow();
    expect(() => clearAllPanelSessions(throwing)).not.toThrow();
  });
});
