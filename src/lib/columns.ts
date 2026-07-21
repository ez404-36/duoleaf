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
/**
 * Минимальная ширина гибкой колонки имени (px) — используется только как
 * нижняя граница `minmax(MIN_NAME_WIDTH, 1fr)`, у самой `name` нет отдельной
 * настраиваемой ширины (см. `ColumnWidths`): будучи `1fr`-треком, она уже
 * заполняет всё свободное место, поэтому «своя» ширина, растущая поверх уже
 * распределённого размера, не имела бы видимого эффекта. Растягивание `name`
 * реализовано через инвертированный ресайз соседней фиксированной колонки —
 * см. `resizeHandleTarget`.
 */
export const MIN_NAME_WIDTH = 40;

/** Ширины фиксированных колонок (px). `name` — гибкая, своей ширины не имеет. */
export type ColumnWidths = Readonly<Record<Exclude<ColumnKey, "name">, number>>;

/** Видимость переключаемых колонок. */
export type ColumnVisibility = Readonly<Record<Exclude<ColumnKey, "name">, boolean>>;

/** Полная конфигурация колонок панели. */
export interface ColumnConfig {
  readonly widths: ColumnWidths;
  readonly visibility: ColumnVisibility;
}

export const DEFAULT_WIDTHS: ColumnWidths = { size: 100, perms: 110, mtime: 170 };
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

/**
 * Максимальная ширина фиксированной колонки (px) при заданной доступной
 * ширине контейнера (content-box `.columns`/`.row`, без горизонтального
 * padding), при которой грид не выходит за пределы видимой области панели.
 * Резервирует место под остальные видимые фиксированные колонки и минимум
 * `name`. Используется в `resize`, чтобы колонку нельзя было растянуть за
 * пределы панели.
 */
export function maxWidthForColumn(
  config: ColumnConfig,
  col: Exclude<ColumnKey, "name">,
  availableWidth: number,
): number {
  const otherFixedSum = visibleColumns(config)
    .filter((c): c is Exclude<ColumnKey, "name"> => c !== "name" && c !== col)
    .reduce((sum, c) => sum + config.widths[c], 0);
  const reserved = otherFixedSum + MIN_NAME_WIDTH;
  return Math.max(MIN_COLUMN_WIDTH, availableWidth - reserved);
}

/**
 * Колонка, которую реально изменяет ручка-разделитель, стоящая после
 * `cols[index]` (т.е. разделитель МЕЖДУ `cols[index]` и `cols[index + 1]`).
 *
 * Разделитель всегда ресайзит СЛЕДУЮЩУЮ (правую) колонку, а не текущую —
 * это единственный вариант, при котором сам разделитель визуально следует за
 * курсором. Причина: `name` — единственная гибкая (`1fr`) колонка, и она
 * молча поглощает изменение ширины ЛЕВОГО края любой фиксированной колонки;
 * поэтому у фиксированной колонки, если менять её собственную ширину, сдвигается
 * только её левая граница (общая с предыдущей колонкой), а правая (где стоит
 * её собственная ручка) остаётся на месте. Если же ресайзить СЛЕДУЮЩУЮ колонку
 * (с инвертированным знаком смещения, см. `sign` в `useColumnResize`), то именно
 * этот разделитель — общая граница текущей и следующей колонки — сдвигается
 * ровно на величину смещения курсора, независимо от того, какие колонки
 * участвуют. Знак инвертирован потому, что рост позиции разделителя вправо
 * соответствует УМЕНЬШЕНИЮ ширины следующей колонки (она красным по формуле:
 * position = containerWidth − Σ(фиксированные колонки правее разделителя)).
 *
 * У последней видимой колонки разделителя после неё нет — `undefined`.
 */
export function resizeHandleTarget(
  cols: readonly ColumnKey[],
  index: number,
): Exclude<ColumnKey, "name"> | undefined {
  const next = cols[index + 1];
  return next !== undefined && isToggleable(next) ? next : undefined;
}
