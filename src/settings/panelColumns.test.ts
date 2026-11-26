import { describe, expect, it, vi } from "vitest";
import type { PanelSource } from "@/types/panel";
import { DEFAULT_COLUMN_CONFIG } from "@/lib/columns";
import { loadColumnConfig, saveColumnConfig } from "./panelColumns";

const LOCAL: PanelSource = { kind: "local" };
const REMOTE: PanelSource = { kind: "remote", alias: "srv" };

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe("panelColumns", () => {
  it("без хранилища возвращает дефолт", () => {
    expect(loadColumnConfig(undefined, LOCAL)).toEqual(DEFAULT_COLUMN_CONFIG);
  });

  it("отсутствующий ключ — дефолт", () => {
    expect(loadColumnConfig(memoryStorage(), LOCAL)).toEqual(DEFAULT_COLUMN_CONFIG);
  });

  it("round-trip сохранения/чтения", () => {
    const storage = memoryStorage();
    const config = {
      widths: { size: 120, perms: 90, mtime: 200 },
      visibility: { size: true, perms: false, mtime: true },
    };
    saveColumnConfig(storage, LOCAL, config);
    expect(loadColumnConfig(storage, LOCAL)).toEqual(config);
  });

  it("хранит local и remote независимо (по kind)", () => {
    const storage = memoryStorage();
    saveColumnConfig(storage, LOCAL, {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: true },
    });
    // remote не затронут — читается дефолт.
    expect(loadColumnConfig(storage, REMOTE)).toEqual(DEFAULT_COLUMN_CONFIG);
    expect(loadColumnConfig(storage, LOCAL).visibility.size).toBe(false);
  });

  it("повреждённый JSON деградирует к дефолту", () => {
    const storage = memoryStorage();
    storage.setItem("duoleaf.columns.local", "{not json");
    expect(loadColumnConfig(storage, LOCAL)).toEqual(DEFAULT_COLUMN_CONFIG);
  });

  it("частичные/невалидные поля заменяются дефолтами по-полю", () => {
    const storage = memoryStorage();
    storage.setItem(
      "duoleaf.columns.local",
      JSON.stringify({ widths: { size: "wide", perms: 90 }, visibility: { mtime: false } }),
    );
    const cfg = loadColumnConfig(storage, LOCAL);
    // size невалиден → дефолт; perms валиден; mtime отсутствует → дефолт.
    expect(cfg.widths.size).toBe(DEFAULT_COLUMN_CONFIG.widths.size);
    expect(cfg.widths.perms).toBe(90);
    expect(cfg.visibility.mtime).toBe(false);
    expect(cfg.visibility.size).toBe(true);
  });

  it("ширины из хранилища ограничиваются диапазоном", () => {
    const storage = memoryStorage();
    storage.setItem(
      "duoleaf.columns.local",
      JSON.stringify({ widths: { size: 999999 }, visibility: {} }),
    );
    expect(loadColumnConfig(storage, LOCAL).widths.size).toBe(600);
  });

  it("старый конфиг с сохраненной шириной избранного игнорирует это поле", () => {
    const storage = memoryStorage();
    storage.setItem(
      "duoleaf.columns.local",
      JSON.stringify({
        widths: { size: 90, perms: 100, mtime: 150, favorites: 600 },
        visibility: { size: true, perms: true, mtime: false, favorites: false },
      }),
    );
    const cfg = loadColumnConfig(storage, LOCAL);
    expect(cfg.widths).toEqual({ size: 90, perms: 100, mtime: 150 });
    expect(cfg.visibility).toEqual({ size: true, perms: true, mtime: false });
  });

  it("сбой getItem деградирует к дефолту", () => {
    const storage = {
      getItem: vi.fn(() => {
        throw new Error("blocked");
      }),
      setItem: vi.fn(),
    } as unknown as Storage;
    expect(loadColumnConfig(storage, LOCAL)).toEqual(DEFAULT_COLUMN_CONFIG);
  });

  it("сбой setItem не бросает", () => {
    const storage = {
      setItem: vi.fn(() => {
        throw new Error("quota");
      }),
    } as unknown as Storage;
    expect(() => saveColumnConfig(storage, LOCAL, DEFAULT_COLUMN_CONFIG)).not.toThrow();
  });

  it("без хранилища save — no-op", () => {
    expect(() => saveColumnConfig(undefined, LOCAL, DEFAULT_COLUMN_CONFIG)).not.toThrow();
  });
});

describe("panelColumns: MTP", () => {
  const MTP: PanelSource = { kind: "mtp", deviceId: "phone", storageId: 1 };

  it("скрывает права по умолчанию", () => {
    const config = loadColumnConfig(memoryStorage(), MTP);
    expect(config.visibility.perms).toBe(false);
    expect(config.visibility.size).toBe(true);
    expect(config.visibility.mtime).toBe(true);
  });

  it("хранит MTP-конфигурацию независимо от local", () => {
    const storage = memoryStorage();
    saveColumnConfig(storage, MTP, {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: true },
    });
    expect(loadColumnConfig(storage, LOCAL)).toEqual(DEFAULT_COLUMN_CONFIG);
    expect(loadColumnConfig(storage, MTP).visibility.perms).toBe(true);
  });
});
