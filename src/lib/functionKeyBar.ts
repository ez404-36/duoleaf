/**
 * Настраиваемый список действий строки функциональных клавиш (F-bar): какие
 * действия панели показываются кнопками внизу двухпанельного менеджера, в
 * каком порядке, и ограничение их количества.
 *
 * **Порядок массива значим** — это порядок кнопок в `FunctionKeyBar` слева
 * направо. Пользователь задаёт его в табе «Панель хоткеев» настроек (DnD или
 * кнопки-стрелки), поэтому ни одна функция здесь не пересортировывает список к
 * каноническому порядку `PANEL_ACTIONS` — иначе настройка затиралась бы при
 * следующей загрузке или при добавлении действия.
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
 * напр. распарсенный JSON из хранилища. Отбрасывает невалидные и повторяющиеся
 * значения (при дубле выигрывает первое вхождение), обрезает до
 * {@link MAX_FBAR_ACTIONS}. Пустой результат (после валидации/обрезки)
 * деградирует к {@link DEFAULT_FBAR_ACTIONS} — F-bar никогда не остаётся без
 * единой кнопки.
 *
 * **Порядок входного массива сохраняется** — это порядок кнопок в F-bar,
 * задаваемый пользователем в настройках (см. {@link reorderFbarActions}).
 * Пересортировка к каноническому порядку {@link PANEL_ACTIONS} здесь была бы
 * молчаливым затиранием пользовательской настройки при каждой загрузке.
 */
export function parseFbarActions(value: unknown): PanelAction[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_FBAR_ACTIONS];
  }
  const ordered: PanelAction[] = [];
  for (const item of value) {
    if (isPanelAction(item) && !ordered.includes(item)) {
      ordered.push(item);
    }
    if (ordered.length >= MAX_FBAR_ACTIONS) {
      break;
    }
  }
  return ordered.length > 0 ? ordered : [...DEFAULT_FBAR_ACTIONS];
}

/**
 * Переключает действие в списке F-bar (добавляет/удаляет), уважая лимиты.
 * Порядок остальных действий сохраняется; добавляемое действие приписывается
 * **в конец** — пользователь дальше сам двигает его на нужное место
 * ({@link reorderFbarActions}). Вставка «в канонический порядок» здесь
 * переставляла бы уже расставленные вручную кнопки.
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
  return [...current, action];
}

/**
 * Переставляет действие внутри списка F-bar: элемент с позиции `from`
 * извлекается и вставляется на позицию `to` (семантика «перетащить строку на
 * место другой», а не «поменять две строки местами» — при DnD через несколько
 * позиций своп ломал бы порядок остальных).
 *
 * Общая реализация для обоих способов переупорядочивания в UI — DnD и кнопок-
 * стрелок (стрелка = реордер на соседнюю позицию), чтобы оба пути давали
 * идентичный результат.
 *
 * Некорректные индексы (вне диапазона, дробные, `from === to`) — no-op:
 * возвращается эквивалентная копия. Список действий сюда приходит уже
 * провалидированным, поэтому «тихий» no-op здесь безопаснее исключения —
 * промах drop-таргета не должен ронять диалог настроек.
 */
export function reorderFbarActions(
  current: readonly PanelAction[],
  from: number,
  to: number,
): PanelAction[] {
  const next = [...current];
  if (!isValidIndex(from, next.length) || !isValidIndex(to, next.length) || from === to) {
    return next;
  }
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/** Индекс в пределах массива длины `length` (целый, неотрицательный). */
function isValidIndex(index: number, length: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < length;
}
