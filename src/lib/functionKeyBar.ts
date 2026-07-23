/**
 * Настраиваемый список действий строки функциональных клавиш (F-bar): какие
 * действия панели показываются кнопками внизу двухпанельного менеджера, и
 * ограничение их количества.
 *
 * Механизм ограничения — **комбинированный**, а не одно решение из трёх:
 * - **Лимит количества** ({@link MAX_FBAR_ACTIONS} = 12, по метафоре
 *   физического ряда F1–F12): F-bar — однострочный тулбар, при неограниченном
 *   числе кнопок подписи становятся нечитаемыми даже со скроллом.
 * - **Ограничение ширины одной кнопки** — в CSS (`FunctionKeyBar.module.css`)
 *   у кнопки заданы `min-width`/`max-width`: она не сжимается до
 *   нечитаемого обрубка и не «распухает» за счёт соседних.
 * - **Горизонтальный скролл** бара при переполнении (тот же паттерн, что у
 *   `PanelTabsBar`) — на узких окнах даже с 12 действиями строка не рвёт
 *   раскладку, а становится прокручиваемой.
 *
 * Логика чистая (без DOM) — тестируется юнитами.
 */
import type { PanelAction } from "./panelShortcuts";
import { PANEL_ACTIONS } from "./panelShortcuts";

/** Максимум действий, одновременно выводимых в F-bar. */
export const MAX_FBAR_ACTIONS = 12;

/** Минимум действий в F-bar — последнее действие снять нельзя (как последнюю вкладку). */
export const MIN_FBAR_ACTIONS = 1;

/** Дефолтный набор действий F-bar — прежний хардкод (Total Commander F3–F8). */
export const DEFAULT_FBAR_ACTIONS: readonly PanelAction[] = [
  "view",
  "edit",
  "copy",
  "move",
  "mkdir",
  "delete",
];

/** Является ли значение допустимым {@link PanelAction}. */
function isPanelAction(value: unknown): value is PanelAction {
  return typeof value === "string" && (PANEL_ACTIONS as readonly string[]).includes(value);
}

/**
 * Валидирует и нормализует произвольный (недоверенный) список действий F-bar —
 * напр. распарсенный JSON из хранилища. Отбрасывает невалидные/дублирующиеся
 * значения, приводит к каноническому порядку {@link PANEL_ACTIONS} (тот же
 * принцип, что и в табе «Горячие клавиши» — детерминированный порядок вместо
 * порядка выбора пользователем), обрезает до {@link MAX_FBAR_ACTIONS}. Пустой
 * результат (после валидации/обрезки) деградирует к
 * {@link DEFAULT_FBAR_ACTIONS} — F-bar никогда не остаётся без единой кнопки.
 */
export function parseFbarActions(value: unknown): PanelAction[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_FBAR_ACTIONS];
  }
  const unique = new Set<PanelAction>();
  for (const item of value) {
    if (isPanelAction(item)) {
      unique.add(item);
    }
  }
  const ordered = PANEL_ACTIONS.filter((action) => unique.has(action)).slice(
    0,
    MAX_FBAR_ACTIONS,
  );
  return ordered.length > 0 ? ordered : [...DEFAULT_FBAR_ACTIONS];
}

/**
 * Переключает действие в списке F-bar (добавляет/удаляет), уважая лимиты.
 * Результат всегда в каноническом порядке {@link PANEL_ACTIONS}.
 *
 * No-op (возвращает эквивалентный список), если:
 * - убираем последнее оставшееся действие ({@link MIN_FBAR_ACTIONS});
 * - добавляем действие сверх {@link MAX_FBAR_ACTIONS}.
 */
export function toggleFbarAction(
  current: readonly PanelAction[],
  action: PanelAction,
): PanelAction[] {
  if (current.includes(action)) {
    if (current.length <= MIN_FBAR_ACTIONS) {
      return [...current];
    }
    return current.filter((a) => a !== action);
  }
  if (current.length >= MAX_FBAR_ACTIONS) {
    return [...current];
  }
  return PANEL_ACTIONS.filter((a) => current.includes(a) || a === action);
}
