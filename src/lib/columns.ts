/**
 * Чистая модель колонок панели файлов: порядок, видимость, ширины и построение
 * CSS grid-template. Единый источник истины, чтобы не дублировать литералы
 * шаблона грида в шапке (`.columns`) и строках (`.row`).
 *
 * Логика чистая — тестируется без React/DOM.
 */
import type { SortKey } from "@/lib/fileSort";

/** Ключ колонки. Совпадает с сортируемыми ключами, используемыми в панели. */
export type ColumnKey = "name" | "size" | "perms" | "mtime";

/** Порядок колонок в панели (слева направо). `name` всегда первая. */
export const COLUMN_ORDER: readonly ColumnKey[] = ["name", "size", "perms", "mtime"];

/** Колонки, которые можно скрывать. `name` скрыть нельзя. */
export const TOGGLEABLE_COLUMNS: readonly ColumnKey[] = ["size", "perms", "mtime"];

/** Ключ сортировки, соответствующий колонке. */
export function sortKeyForColumn(col: ColumnKey): SortKey {
  return col;
}

/** Ограничения ширины фиксированных колонок (px). */
export const MIN_COLUMN_WIDTH = 48;
export const MAX_COLUMN_WIDTH = 600;
/** Минимальная ширина гибкой колонки имени (px). */
export const MIN_NAME_WIDTH = 80;

/** Ширины фиксированных колонок (px). `name` — гибкая, ширины не имеет. */
export type ColumnWidths = Readonly<Record<Exclude<ColumnKey, "name">, number>>;

/** Видимость переключаемых колонок. */
export type ColumnVisibility = Readonly<Record<Exclude<ColumnKey, "name">, boolean>>;

/** Полная конфигурация колонок панели. */
export interface ColumnConfig {
  readonly widths: ColumnWidths;
  readonly visibility: ColumnVisibility;
}

export const DEFAULT_WIDTHS: ColumnWidths = { size: 100, perms: 110, mtime: 150 };
export const DEFAULT_VISIBILITY: ColumnVisibility = { size: true, perms: true, mtime: true };
export const DEFAULT_COLUMN_CONFIG: ColumnConfig = {
  widths: DEFAULT_WIDTHS,
  visibility: DEFAULT_VISIBILITY,
};

/** Является ли колонка переключаемой (не `name`). */
export function isToggleable(col: ColumnKey): col is Exclude<ColumnKey, "name"> {
  return col !== "name";
}

/** Ограничивает ширину фиксированной колонки допустимым диапазоном. */
export function clampWidth(px: number): number {
  return Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(px)));
}

/** Видимые колонки в порядке отображения (всегда включает `name`). */
export function visibleColumns(config: ColumnConfig): ColumnKey[] {
  return COLUMN_ORDER.filter((col) => col === "name" || config.visibility[col]);
}

/**
 * Строит `grid-template-columns` для видимых колонок. `name` — гибкая
 * (`minmax(MIN_NAME_WIDTH, 1fr)`), фиксированные — в px.
 */
export function gridTemplate(config: ColumnConfig): string {
  return visibleColumns(config)
    .map((col) =>
      col === "name" ? `minmax(${MIN_NAME_WIDTH}px, 1fr)` : `${config.widths[col]}px`,
    )
    .join(" ");
}

/** Возвращает новую конфигурацию с переключённой видимостью колонки. */
export function toggleColumn(
  config: ColumnConfig,
  col: Exclude<ColumnKey, "name">,
): ColumnConfig {
  return {
    ...config,
    visibility: { ...config.visibility, [col]: !config.visibility[col] },
  };
}

/** Возвращает новую конфигурацию с изменённой (и ограниченной) шириной колонки. */
export function setColumnWidth(
  config: ColumnConfig,
  col: Exclude<ColumnKey, "name">,
  px: number,
): ColumnConfig {
  return {
    ...config,
    widths: { ...config.widths, [col]: clampWidth(px) },
  };
}
