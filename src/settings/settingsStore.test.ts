import { beforeEach, describe, expect, it } from "vitest";
import {
  defaultLocale,
  loadSettings,
  resolveTheme,
  saveFoldersFirst,
  saveLocale,
  saveShowHidden,
  saveTheme,
  saveViewMode,
} from "./settingsStore";

/** Простой in-memory Storage для тестов. */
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

describe("defaultLocale", () => {
  it("русский язык браузера → ru", () => {
    expect(defaultLocale("ru-RU")).toBe("ru");
    expect(defaultLocale("RU")).toBe("ru");
  });

  it("прочее → en", () => {
    expect(defaultLocale("en-US")).toBe("en");
    expect(defaultLocale("fr")).toBe("en");
    expect(defaultLocale(undefined)).toBe("en");
  });
});

describe("loadSettings", () => {
  it("возвращает дефолты при пустом хранилище", () => {
    expect(loadSettings(storage, "en-US")).toEqual({
      locale: "en",
      theme: "system",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
    });
    expect(loadSettings(storage, "ru-RU")).toEqual({
      locale: "ru",
      theme: "system",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
    });
  });

  it("читает сохранённые валидные значения", () => {
    saveLocale(storage, "en");
    saveTheme(storage, "dark");
    saveViewMode(storage, "tree");
    saveShowHidden(storage, true);
    saveFoldersFirst(storage, false);
    expect(loadSettings(storage, "ru-RU")).toEqual({
      locale: "en",
      theme: "dark",
      viewMode: "tree",
      showHidden: true,
      foldersFirst: false,
    });
  });

  it("игнорирует некорректные сохранённые значения", () => {
    storage.setItem("duoleaf.locale", "xx");
    storage.setItem("duoleaf.theme", "neon");
    storage.setItem("duoleaf.viewMode", "grid");
    storage.setItem("duoleaf.showHidden", "yes");
    storage.setItem("duoleaf.foldersFirst", "nope");
    expect(loadSettings(storage, "ru-RU")).toEqual({
      locale: "ru",
      theme: "system",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
    });
  });

  it("работает без хранилища (undefined)", () => {
    expect(loadSettings(undefined, "ru")).toEqual({
      locale: "ru",
      theme: "system",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
    });
  });

  it("деградирует к дефолтам, если чтение бросает", () => {
    const throwing = new ThrowingStorage();
    expect(loadSettings(throwing, "en")).toEqual({
      locale: "en",
      theme: "system",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
    });
  });
});

describe("saveLocale / saveTheme / saveViewMode / saveShowHidden / saveFoldersFirst", () => {
  it("персистят значения", () => {
    saveLocale(storage, "ru");
    saveTheme(storage, "light");
    saveViewMode(storage, "tilesLarge");
    saveShowHidden(storage, true);
    saveFoldersFirst(storage, false);
    expect(storage.getItem("duoleaf.locale")).toBe("ru");
    expect(storage.getItem("duoleaf.theme")).toBe("light");
    expect(storage.getItem("duoleaf.viewMode")).toBe("tilesLarge");
    expect(storage.getItem("duoleaf.showHidden")).toBe("true");
    expect(storage.getItem("duoleaf.foldersFirst")).toBe("false");
  });

  it("не бросают при undefined-хранилище", () => {
    expect(() => saveLocale(undefined, "ru")).not.toThrow();
    expect(() => saveTheme(undefined, "dark")).not.toThrow();
    expect(() => saveViewMode(undefined, "tree")).not.toThrow();
    expect(() => saveShowHidden(undefined, true)).not.toThrow();
    expect(() => saveFoldersFirst(undefined, false)).not.toThrow();
  });

  it("не бросают, если запись недоступна", () => {
    const throwing = new ThrowingStorage();
    expect(() => saveLocale(throwing, "ru")).not.toThrow();
    expect(() => saveTheme(throwing, "dark")).not.toThrow();
    expect(() => saveViewMode(throwing, "tree")).not.toThrow();
    expect(() => saveShowHidden(throwing, true)).not.toThrow();
    expect(() => saveFoldersFirst(throwing, false)).not.toThrow();
  });
});

describe("resolveTheme", () => {
  it("light/dark возвращаются как есть", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("system следует системному предпочтению", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});
