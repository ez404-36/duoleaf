/**
 * Чистая геометрия сетки плиток (режим `tilesSmall`/`tilesLarge`). Вынесена
 * отдельно для юнит-тестирования без DOM/layout (jsdom не считает реальные
 * размеры — ширины контейнера/плитки в тестах всегда 0, поэтому функция
 * обязана безопасно деградировать к 1 колонке).
 */

/**
 * Число колонок CSS grid `repeat(auto-fill, minmax(...))` при заданной ширине
 * контейнера, ширине одной плитки (первого элемента, репрезентативной для
 * всех — плитки одного размера) и зазоре между колонками.
 *
 * Если `tileWidth` неположителен (плиток нет, либо layout недоступен — как в
 * jsdom-тестах), возвращает 1 — безопасный дефолт, эквивалентный обычному
 * списку (стрелки вверх/вниз двигают курсор на одну запись).
 */
export function computeAutoFillColumns(
  containerWidth: number,
  tileWidth: number,
  gapPx: number,
): number {
  if (tileWidth <= 0 || containerWidth <= 0) {
    return 1;
  }
  const columns = Math.floor((containerWidth + gapPx) / (tileWidth + gapPx));
  return Math.max(1, columns);
}

/**
 * Число колонок сетки плиток по фактической раскладке DOM (для навигации
 * стрелками Up/Down в режиме плиток — см. {@link PanelController.moveCursor}).
 * Меряет ширину контейнера, ширину первой плитки (репрезентативной — все
 * плитки одного размера) и горизонтальный зазор (`column-gap`).
 *
 * `container === null` (панель ещё не смонтирована/не в режиме плиток) или
 * отсутствие плиток (пустая директория) — возвращает 1 (деградация к
 * поведению обычного списка). В jsdom-тестах layout не считается (все ширины
 * 0), поэтому функция тоже безопасно возвращает 1.
 */
export function columnsForTileGrid(container: HTMLElement | null): number {
  if (container === null) {
    return 1;
  }
  const tile = container.querySelector<HTMLElement>('[data-testid^="panel-tile-"]');
  if (tile === null) {
    return 1;
  }
  const containerWidth = container.clientWidth;
  const tileWidth = tile.getBoundingClientRect().width;
  const gapPx = parseFloat(getComputedStyle(container).columnGap) || 0;
  return computeAutoFillColumns(containerWidth, tileWidth, gapPx);
}
