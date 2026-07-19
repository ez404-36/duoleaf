/**
 * Чистая модель режима отображения записей ФС в панели.
 *
 * Режим — общий для обеих панелей (хранится глобально в настройках, см.
 * `settingsStore`). Логика чистая — тестируется без React/DOM.
 */

/**
 * Режим отображения содержимого директории:
 * - `list` — плоский табличный список (колонки, сортировка, ресайз);
 * - `tree` — разворачиваемое дерево с ленивой загрузкой поддиректорий;
 * - `tilesSmall` — сетка маленьких плиток (иконка + имя);
 * - `tilesLarge` — сетка больших плиток (крупная иконка + имя).
 */
export type ViewMode = "list" | "tree" | "tilesSmall" | "tilesLarge";

/** Список режимов для UI-переключателя (порядок стабилен). */
export const VIEW_MODES: readonly ViewMode[] = ["list", "tree", "tilesSmall", "tilesLarge"];

/** Режим по умолчанию (сохраняет обратную совместимость с текущим списком). */
export const DEFAULT_VIEW_MODE: ViewMode = "list";

/** Валидна ли строка как режим отображения (для парсинга из хранилища). */
export function isViewMode(value: string | null): value is ViewMode {
  return value !== null && (VIEW_MODES as readonly string[]).includes(value);
}
