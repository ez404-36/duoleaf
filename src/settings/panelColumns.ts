/**
 * Персистентность конфигурации колонок панели (видимость + ширины).
 *
 * Конфиг хранится **per source kind** (`local`/`remote`) — у локальной и
 * удалённой панелей независимая раскладка. Хранилище — `localStorage`,
 * по тому же паттерну, что и `settingsStore` (без зависимостей, деградирует
 * при недоступности хранилища). Логика чистая — принимает `Storage`.
 */
import type { PanelSource } from "@/types/panel";
import type {
  ColumnConfig,
  ColumnVisibility,
  ColumnWidths,
  ToggleableColumnKey,
} from "@/lib/columns";
import {
  DEFAULT_COLUMN_CONFIG,
  DEFAULT_VISIBILITY,
  DEFAULT_WIDTHS,
  clampWidth,
} from "@/lib/columns";

/** Ключ хранилища для конфигурации колонок источника. */
function storageKey(source: PanelSource): string {
  return `duoleaf.columns.${source.kind}`;
}

const CONFIG_KEYS = ["size", "perms", "mtime"] as const;

/** Дефолт для конкретного источника: MTP не передаёт POSIX-права. */
function defaultColumnConfig(source: PanelSource): ColumnConfig {
  if (source.kind !== "mtp") {
    return DEFAULT_COLUMN_CONFIG;
  }
  return {
    widths: DEFAULT_COLUMN_CONFIG.widths,
    visibility: {
      ...DEFAULT_COLUMN_CONFIG.visibility,
      perms: false,
    },
  };
}

/** Разбирает и валидирует ширины из произвольного объекта, деградируя к дефолтам. */
function parseWidths(raw: unknown): ColumnWidths {
  if (typeof raw !== "object" || raw === null) {
    return DEFAULT_WIDTHS;
  }
  const obj = raw as Record<string, unknown>;
  const widths: Record<ToggleableColumnKey, number> = { ...DEFAULT_WIDTHS };
  for (const key of CONFIG_KEYS) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      widths[key] = clampWidth(value);
    }
  }
  return widths;
}

/** Разбирает и валидирует видимость из произвольного объекта, деградируя к дефолтам. */
function parseVisibility(raw: unknown): ColumnVisibility {
  if (typeof raw !== "object" || raw === null) {
    return DEFAULT_VISIBILITY;
  }
  const obj = raw as Record<string, unknown>;
  const visibility: Record<ToggleableColumnKey, boolean> = { ...DEFAULT_VISIBILITY };
  for (const key of CONFIG_KEYS) {
    const value = obj[key];
    if (typeof value === "boolean") {
      visibility[key] = value;
    }
  }
  return visibility;
}

/**
 * Читает конфигурацию колонок источника из хранилища. Некорректные/отсутствующие
 * значения заменяются дефолтами (по-полю, не целиком).
 */
export function loadColumnConfig(
  storage: Storage | undefined,
  source: PanelSource,
): ColumnConfig {
  if (storage === undefined) {
    return defaultColumnConfig(source);
  }
  let stored: string | null;
  try {
    stored = storage.getItem(storageKey(source));
  } catch {
    return DEFAULT_COLUMN_CONFIG;
  }
  if (stored === null) {
    return defaultColumnConfig(source);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    // Повреждённый JSON — деградируем к дефолтам, а не роняем UI.
    return DEFAULT_COLUMN_CONFIG;
  }
  const obj = (typeof parsed === "object" && parsed !== null ? parsed : {}) as Record<
    string,
    unknown
  >;
  return {
    widths: parseWidths(obj.widths),
    visibility: parseVisibility(obj.visibility),
  };
}

/** Сохраняет конфигурацию колонок источника (тихо игнорирует сбой записи). */
export function saveColumnConfig(
  storage: Storage | undefined,
  source: PanelSource,
  config: ColumnConfig,
): void {
  if (storage === undefined) {
    return;
  }
  try {
    storage.setItem(storageKey(source), JSON.stringify(config));
  } catch {
    // Запись может быть недоступна (quota/приватный режим) — игнорируем.
  }
}
