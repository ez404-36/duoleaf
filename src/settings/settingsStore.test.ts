import { beforeEach, describe, expect, it } from "vitest";
import {
  DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
  defaultLocale,
  loadFunctionKeyBarActions,
  loadKeymap,
  loadSettings,
  loadDuoleafLinkTarget,
  loadDuoleafLinkTargetHistory,
  loadDuoleafLinkSettings,
  pushDuoleafLinkTargetHistory,
  saveFoldersFirst,
  saveFunctionKeyBarActions,
  saveKeymap,
  saveLocale,
  saveRestoreTabsOnStartup,
  saveDuoleafLinkSettings,
  saveShowFunctionKeyBar,
  saveShowHidden,
  saveTheme,
  saveViewMode,
} from "./settingsStore";
import { DEFAULT_KEYMAP } from "@/lib/keymap";
import type { Keymap } from "@/lib/keymap";
import { DEFAULT_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import type { PanelAction } from "@/lib/panelShortcuts";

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
      theme: "light",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
      keymap: DEFAULT_KEYMAP,
      showFunctionKeyBar: true,
      functionKeyBarActions: DEFAULT_FBAR_ACTIONS,
      restoreTabsOnStartup: false,
    });
    expect(loadSettings(storage, "ru-RU")).toEqual({
      locale: "ru",
      theme: "light",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
      keymap: DEFAULT_KEYMAP,
      showFunctionKeyBar: true,
      functionKeyBarActions: DEFAULT_FBAR_ACTIONS,
      restoreTabsOnStartup: false,
    });
  });

  it("читает сохранённые валидные значения", () => {
    saveLocale(storage, "en");
    saveTheme(storage, "dark");
    saveViewMode(storage, "tree");
    saveShowHidden(storage, true);
    saveFoldersFirst(storage, false);
    saveShowFunctionKeyBar(storage, false);
    saveFunctionKeyBarActions(storage, ["refresh", "search"]);
    saveRestoreTabsOnStartup(storage, true);
    expect(loadSettings(storage, "ru-RU")).toEqual({
      locale: "en",
      theme: "dark",
      viewMode: "tree",
      showHidden: true,
      foldersFirst: false,
      keymap: DEFAULT_KEYMAP,
      showFunctionKeyBar: false,
      functionKeyBarActions: ["refresh", "search"],
      restoreTabsOnStartup: true,
    });
  });

  it("игнорирует некорректные сохранённые значения", () => {
    storage.setItem("duoleaf.locale", "xx");
    storage.setItem("duoleaf.theme", "neon");
    storage.setItem("duoleaf.viewMode", "grid");
    storage.setItem("duoleaf.showHidden", "yes");
    storage.setItem("duoleaf.foldersFirst", "nope");
    storage.setItem("duoleaf.showFunctionKeyBar", "nope");
    storage.setItem("duoleaf.functionKeyBarActions", "not json");
    storage.setItem("duoleaf.restoreTabsOnStartup", "nope");
    expect(loadSettings(storage, "ru-RU")).toEqual({
      locale: "ru",
      theme: "light",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
      keymap: DEFAULT_KEYMAP,
      showFunctionKeyBar: true,
      functionKeyBarActions: DEFAULT_FBAR_ACTIONS,
      restoreTabsOnStartup: false,
    });
  });

  it("работает без хранилища (undefined)", () => {
    expect(loadSettings(undefined, "ru")).toEqual({
      locale: "ru",
      theme: "light",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
      keymap: DEFAULT_KEYMAP,
      showFunctionKeyBar: true,
      functionKeyBarActions: DEFAULT_FBAR_ACTIONS,
      restoreTabsOnStartup: false,
    });
  });

  it("деградирует к дефолтам, если чтение бросает", () => {
    const throwing = new ThrowingStorage();
    expect(loadSettings(throwing, "en")).toEqual({
      locale: "en",
      theme: "light",
      viewMode: "list",
      showHidden: false,
      foldersFirst: true,
      keymap: DEFAULT_KEYMAP,
      showFunctionKeyBar: true,
      functionKeyBarActions: DEFAULT_FBAR_ACTIONS,
      restoreTabsOnStartup: false,
    });
  });

  it("читает сохранённую кастомную раскладку через loadSettings", () => {
    const custom: Keymap = {
      ...DEFAULT_KEYMAP,
      view: [{ key: "e", alt: false, shift: false, ctrl: true }],
    };
    saveKeymap(storage, custom);
    expect(loadSettings(storage, "ru").keymap).toEqual(custom);
  });
});

describe("loadKeymap / saveKeymap", () => {
  it("пустое хранилище → дефолтная раскладка", () => {
    expect(loadKeymap(storage)).toEqual(DEFAULT_KEYMAP);
  });

  it("undefined-хранилище → дефолт", () => {
    expect(loadKeymap(undefined)).toEqual(DEFAULT_KEYMAP);
  });

  it("round-trip: saveKeymap → loadKeymap возвращает то же", () => {
    const custom: Keymap = {
      ...DEFAULT_KEYMAP,
      copy: [{ key: "c", alt: true, shift: false, ctrl: false }],
      // Действие можно намеренно отвязать (пустой массив).
      trash: [],
    };
    saveKeymap(storage, custom);
    expect(loadKeymap(storage)).toEqual(custom);
  });

  it("битый JSON в хранилище → дефолт (не бросает)", () => {
    storage.setItem("duoleaf.keymap", "{ not valid json");
    expect(() => loadKeymap(storage)).not.toThrow();
    expect(loadKeymap(storage)).toEqual(DEFAULT_KEYMAP);
  });

  it("частичный JSON доливает недостающие действия из дефолта", () => {
    // Только view переопределён; остальные действия должны прийти из дефолта.
    storage.setItem(
      "duoleaf.keymap",
      JSON.stringify({ view: [{ key: "e", alt: false, shift: false, ctrl: true }] }),
    );
    const loaded = loadKeymap(storage);
    expect(loaded.view).toEqual([{ key: "e", alt: false, shift: false, ctrl: true }]);
    expect(loaded.copy).toEqual(DEFAULT_KEYMAP.copy);
    expect(loaded.clipPaste).toEqual(DEFAULT_KEYMAP.clipPaste);
  });

  it("отбрасывает невалидные combo внутри массива действия", () => {
    storage.setItem(
      "duoleaf.keymap",
      JSON.stringify({
        view: [
          { key: "F3", alt: false, shift: false, ctrl: false },
          { key: 123, alt: false, shift: false, ctrl: false },
          { alt: false, shift: false, ctrl: false },
          "garbage",
        ],
      }),
    );
    expect(loadKeymap(storage).view).toEqual([
      { key: "F3", alt: false, shift: false, ctrl: false },
    ]);
  });

  it("не бросает при записи в недоступное хранилище", () => {
    const throwing = new ThrowingStorage();
    expect(() => saveKeymap(throwing, DEFAULT_KEYMAP)).not.toThrow();
    expect(() => saveKeymap(undefined, DEFAULT_KEYMAP)).not.toThrow();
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

describe("loadFunctionKeyBarActions / saveFunctionKeyBarActions", () => {
  it("пустое хранилище → дефолтный набор действий", () => {
    expect(loadFunctionKeyBarActions(storage)).toEqual(DEFAULT_FBAR_ACTIONS);
  });

  it("undefined-хранилище → дефолт", () => {
    expect(loadFunctionKeyBarActions(undefined)).toEqual(DEFAULT_FBAR_ACTIONS);
  });

  it("round-trip: saveFunctionKeyBarActions → loadFunctionKeyBarActions возвращает то же", () => {
    const custom: PanelAction[] = ["refresh", "search", "selectAll"];
    saveFunctionKeyBarActions(storage, custom);
    expect(loadFunctionKeyBarActions(storage)).toEqual(custom);
  });

  it("битый JSON в хранилище → дефолт (не бросает)", () => {
    storage.setItem("duoleaf.functionKeyBarActions", "{ not valid json");
    expect(() => loadFunctionKeyBarActions(storage)).not.toThrow();
    expect(loadFunctionKeyBarActions(storage)).toEqual(DEFAULT_FBAR_ACTIONS);
  });

  it("невалидные/дублирующиеся значения отбрасываются, порядок пользователя сохраняется", () => {
    storage.setItem(
      "duoleaf.functionKeyBarActions",
      JSON.stringify(["delete", "view", "delete", "not-an-action", 42]),
    );
    // Порядок кнопок F-bar задаёт пользователь: канонический порядок PANEL_ACTIONS
    // (view раньше delete) здесь НЕ применяется — иначе расстановка затиралась бы
    // при каждой загрузке.
    expect(loadFunctionKeyBarActions(storage)).toEqual(["delete", "view"]);
  });

  it("пустой список после валидации деградирует к дефолту", () => {
    storage.setItem("duoleaf.functionKeyBarActions", JSON.stringify(["nope", 1, null]));
    expect(loadFunctionKeyBarActions(storage)).toEqual(DEFAULT_FBAR_ACTIONS);
  });

  it("не бросает при записи в недоступное хранилище", () => {
    const throwing = new ThrowingStorage();
    expect(() => saveFunctionKeyBarActions(throwing, DEFAULT_FBAR_ACTIONS)).not.toThrow();
    expect(() => saveFunctionKeyBarActions(undefined, DEFAULT_FBAR_ACTIONS)).not.toThrow();
  });
});

describe("saveShowFunctionKeyBar", () => {
  it("персистит значение", () => {
    saveShowFunctionKeyBar(storage, false);
    expect(storage.getItem("duoleaf.showFunctionKeyBar")).toBe("false");
  });

  it("не бросает при undefined-хранилище/сбое записи", () => {
    const throwing = new ThrowingStorage();
    expect(() => saveShowFunctionKeyBar(undefined, true)).not.toThrow();
    expect(() => saveShowFunctionKeyBar(throwing, true)).not.toThrow();
  });
});

describe("saveRestoreTabsOnStartup", () => {
  it("персистит значение", () => {
    saveRestoreTabsOnStartup(storage, true);
    expect(storage.getItem("duoleaf.restoreTabsOnStartup")).toBe("true");
    saveRestoreTabsOnStartup(storage, false);
    expect(storage.getItem("duoleaf.restoreTabsOnStartup")).toBe("false");
  });

  it("не бросает при undefined-хранилище/сбое записи", () => {
    const throwing = new ThrowingStorage();
    expect(() => saveRestoreTabsOnStartup(undefined, true)).not.toThrow();
    expect(() => saveRestoreTabsOnStartup(throwing, true)).not.toThrow();
  });
});

describe("история целей Duoleaf Link", () => {
  it("пустое/недоступное хранилище → пустая история", () => {
    expect(loadDuoleafLinkTargetHistory(storage)).toEqual([]);
    expect(loadDuoleafLinkTargetHistory(undefined)).toEqual([]);
  });

  it("push перемещает повторный путь в начало и сохраняет последнюю цель", () => {
    storage.setItem("duoleaf.link.targetHistory", JSON.stringify(["/one", "/two"]));
    pushDuoleafLinkTargetHistory(storage, "/two");
    pushDuoleafLinkTargetHistory(storage, "/three");
    expect(loadDuoleafLinkTargetHistory(storage)).toEqual(["/three", "/two", "/one"]);
    expect(loadDuoleafLinkTarget(storage)).toBe("/three");
  });

  it("битый JSON, не-пути, не-строки и дубли отбрасываются", () => {
    storage.setItem(
      "duoleaf.link.targetHistory",
      JSON.stringify([42, "relative/path", "", "/one", "/one", null]),
    );
    expect(loadDuoleafLinkTargetHistory(storage)).toEqual(["/one"]);
    storage.setItem("duoleaf.link.targetHistory", "{ broken");
    expect(loadDuoleafLinkTargetHistory(storage)).toEqual([]);
  });

  it("история ограничена десятью самыми новыми путями", () => {
    for (let i = 0; i < DUOLEAF_LINK_TARGET_HISTORY_LIMIT + 2; i += 1) {
      pushDuoleafLinkTargetHistory(storage, `/target-${i}`);
    }
    expect(loadDuoleafLinkTargetHistory(storage)).toEqual(
      Array.from({ length: DUOLEAF_LINK_TARGET_HISTORY_LIMIT }, (_, i) => `/target-${i + 2}`).reverse(),
    );
  });

  it("не бросает при недоступном хранилище или некорректной цели", () => {
    const throwing = new ThrowingStorage();
    expect(() => pushDuoleafLinkTargetHistory(throwing, "/one")).not.toThrow();
    expect(() => pushDuoleafLinkTargetHistory(undefined, "/one")).not.toThrow();
    expect(() => pushDuoleafLinkTargetHistory(storage, "relative")).not.toThrow();
    expect(loadDuoleafLinkTargetHistory(storage)).toEqual([]);
  });
});

describe("конфигурация Duoleaf Link", () => {
  it("пустое/недоступное хранилище → безопасные дефолты", () => {
    expect(loadDuoleafLinkSettings(storage)).toEqual({
      port: 46000,
      autostart: false,
      root: null,
    });
    expect(loadDuoleafLinkSettings(undefined).port).toBe(46000);
  });

  it("round-trip сохраняет порт, autostart и root", () => {
    saveDuoleafLinkSettings(storage, {
      port: null,
      autostart: true,
      root: "/home/user/inbox",
    });
    expect(loadDuoleafLinkSettings(storage)).toEqual({
      port: null,
      autostart: true,
      root: "/home/user/inbox",
    });
  });

  it("битые поля заменяются, небезопасный порт отбрасывается", () => {
    storage.setItem(
      "duoleaf.link.settings",
      JSON.stringify({ port: 80, autostart: "yes", root: "relative" }),
    );
    expect(loadDuoleafLinkSettings(storage)).toEqual({
      port: null,
      autostart: false,
      root: null,
    });
    storage.setItem("duoleaf.link.settings", "{ broken");
    expect(loadDuoleafLinkSettings(storage).port).toBe(46000);
  });

  it("не бросает при недоступном хранилище", () => {
    const throwing = new ThrowingStorage();
    expect(() =>
      saveDuoleafLinkSettings(throwing, {
        port: 46000,
        autostart: true,
        root: "/tmp",
      }),
    ).not.toThrow();
  });
});
