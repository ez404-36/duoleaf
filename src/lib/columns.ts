/**
 * Чистая модель колонок панели файлов: порядок, видимость, ширины и построение
 * CSS grid-template. Единый источник истины, чтобы не дублировать литералы
 * шаблона грида в шапке (`.columns`) и строках (`.row`).
 *
 * Логика чистая — тестируется без React/DOM.
 */
import type { SortKey } from "@/lib/fileSort";

/** Ключ колонки. Совпадает с сортируемыми ключами, используемыми в панели. */
export type ColumnKey = "name" | "size" | "perms" | "mtime" | "favorites";

/** Ключ колонки, которую пользователь может скрывать. */
export type ToggleableColumnKey = Exclude<ColumnKey, "name" | "favorites">;

/**
 * Фиксированная ширина служебной колонки «Избранное». Она не входит в
 * пользовательскую конфигурацию: трек всегда минимально достаточен для
 * 24px hit-area кнопки-звезды и не имеет resize-ручки.
 */
export const FAVORITES_COLUMN_WIDTH = 24;

/** Порядок колонок в панели (слева направо). `name` всегда первая. */
export const COLUMN_ORDER: readonly ColumnKey[] = [
  "name",
  "size",
  "perms",
  "mtime",
  "favorites",
];

/** Колонки, которые можно скрывать. `name` скрыть нельзя. */
export const TOGGLEABLE_COLUMNS: readonly ToggleableColumnKey[] = ["size", "perms", "mtime"];

/** Ключ сортировки, соответствующий сортируемой колонке. */
export function sortKeyForColumn(col: Exclude<ColumnKey, "favorites">): SortKey;
/** У служебной колонки «Избранное» нет ключа сортировки. */
export function sortKeyForColumn(col: "favorites"): undefined;
export function sortKeyForColumn(col: ColumnKey): SortKey | undefined {
  return col === "favorites" ? undefined : col;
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

/**
 * На сколько px сужается панель при открытом сайдбаре дефолтных папок.
 * Должен совпадать с шириной `.sidebar` в `PanelSidebar.module.css` (там —
 * литерал в CSS, здесь — константа для расчёта компактного грида).
 */
export const SIDEBAR_OPEN_WIDTH = 180;

/**
 * Ширины настраиваемых фиксированных колонок (px). `name` — гибкая, а
 * `favorites` имеет константную ширину и в конфигурацию не входит.
 */
export type ColumnWidths = Readonly<Record<ToggleableColumnKey, number>>;

/** Видимость переключаемых колонок. */
export type ColumnVisibility = Readonly<Record<ToggleableColumnKey, boolean>>;

/** Полная конфигурация колонок панели. */
export interface ColumnConfig {
  readonly widths: ColumnWidths;
  readonly visibility: ColumnVisibility;
}

export const DEFAULT_WIDTHS: ColumnWidths = {
  size: 100,
  perms: 110,
  mtime: 170,
};
export const DEFAULT_VISIBILITY: ColumnVisibility = {
  size: true,
  perms: true,
  mtime: true,
};
export const DEFAULT_COLUMN_CONFIG: ColumnConfig = {
  widths: DEFAULT_WIDTHS,
  visibility: DEFAULT_VISIBILITY,
};

/** Является ли колонка переключаемой (не `name`). */
export function isToggleable(col: ColumnKey): col is ToggleableColumnKey {
  // Колонка «Избранное» — обязательная служебная: её нельзя скрыть.
  return col !== "name" && col !== "favorites";
}

/** Ограничивает ширину фиксированной колонки допустимым диапазоном. */
export function clampWidth(px: number): number {
  return Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(px)));
}

/** Видимые колонки в порядке отображения (всегда включает `name`). */
export function visibleColumns(config: ColumnConfig): ColumnKey[] {
  return COLUMN_ORDER.filter(
    (col) => col === "name" || col === "favorites" || config.visibility[col],
  );
}

/**
 * Строит `grid-template-columns` для видимых колонок. `name` — гибкая
 * (`minmax(MIN_NAME_WIDTH, 1fr)`), фиксированные — в px.
 *
 * `compact` (сайдбар панели открыт): сжимается ПОСЛЕДНЯЯ видимая
 * фиксированная колонка, а не имя — ширина последней уменьшается ровно на
 * {@link SIDEBAR_OPEN_WIDTH} (с клампом до {@link MIN_COLUMN_WIDTH}), при этом
 * name сохраняет прежний размер, пока дефицита хватает; не влезающий остаток
 * по-прежнему поглощает гибкое имя. Если ни одна фиксированная колонка не
 * видна, компактный режим неотличим от обычного (имя absorбирует как раньше).
 */
export function gridTemplate(config: ColumnConfig, compact = false): string {
  const cols = visibleColumns(config);
  const lastToggleable = [...cols]
    .reverse()
    .find((c): c is ToggleableColumnKey => isToggleable(c));
  return cols
    .map((col) => {
      if (col === "name") {
        return `minmax(${MIN_NAME_WIDTH}px, 1fr)`;
      }
      if (col === "favorites") {
        return `${FAVORITES_COLUMN_WIDTH}px`;
      }
      const width =
        compact && col === lastToggleable
          ? Math.max(MIN_COLUMN_WIDTH, config.widths[col] - SIDEBAR_OPEN_WIDTH)
          : config.widths[col];
      return `${width}px`;
    })
    .join(" ");
}

/** Возвращает новую конфигурацию с переключённой видимостью колонки. */
export function toggleColumn(
  config: ColumnConfig,
  col: ToggleableColumnKey,
): ColumnConfig {
  return {
    ...config,
    visibility: { ...config.visibility, [col]: !config.visibility[col] },
  };
}

/** Возвращает новую конфигурацию с изменённой (и ограниченной) шириной колонки. */
export function setColumnWidth(
  config: ColumnConfig,
  col: ToggleableColumnKey,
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
  col: ToggleableColumnKey,
  availableWidth: number,
): number {
  const otherFixedSum = visibleColumns(config)
    .filter(
      (c): c is ToggleableColumnKey => c !== "name" && c !== "favorites" && c !== col,
    )
    .reduce((sum, c) => sum + config.widths[c], 0);
  const reserved = otherFixedSum + FAVORITES_COLUMN_WIDTH + MIN_NAME_WIDTH;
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
): ToggleableColumnKey | undefined {
  const next = cols[index + 1];
  return next !== undefined && next !== "name" && next !== "favorites" ? next : undefined;
}
