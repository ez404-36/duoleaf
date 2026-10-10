import type { JSX, WheelEvent as ReactWheelEvent } from "react";
import { useSettings } from "@/settings/useSettings";
import type { PanelAction } from "@/lib/panelShortcuts";
import { ACTION_LABEL_KEY, requiresTarget, requiresWritableParent } from "@/lib/panelShortcuts";
import { formatCombo } from "@/lib/keymap";
import { Button } from "@/ui/Button";
import styles from "./FunctionKeyBar.module.css";

/**
 * Действия строки функциональных клавиш (F-bar), реализованные для **всех**
 * действий панели (`PanelAction`), а не только фиксированной шестёрки, как
 * раньше. Диспатчатся «из активной панели» — менеджер передаёт замыкания на
 * существующие `run*` callback'и, а не новую операционную логику. Какие
 * действия реально показываются кнопками — настраивается пользователем (см.
 * `functionKeyBarActions` в `useSettings()`), а не хардкожено видом пропсов.
 */
export type FunctionKeyActions = Readonly<Record<PanelAction, () => void>>;

export interface FunctionKeyBarProps {
  readonly actions: FunctionKeyActions;
  /** Настраиваемый список действий, отображаемых кнопками (порядок — как задан). */
  readonly activeActions: readonly PanelAction[];
  /** Есть ли цель (выделение/курсор) — гейт для действий, требующих цель. */
  readonly hasTarget: boolean;
  /**
   * Первая файловая цель поддерживается встроенным просмотрщиком. Необязательна
   * для обратной совместимости рендеров F-bar без файлового контекста: если
   * prop не задан, действует прежнее поведение «есть цель — действие доступно».
   */
  readonly canViewTarget?: boolean;
  /**
   * Первая файловая цель поддерживается встроенным редактором. Необязательна
   * по той же причине, что и `canViewTarget`.
   */
  readonly canEditTarget?: boolean;
  /**
   * Разрешают ли права ФС изменять **все** текущие цели активной панели —
   * гейт для действий, требующих write на родительскую директорию
   * (`delete`/`trash`/`rename`, см. {@link requiresWritableParent}). Для
   * remote-источников и не-Unix ФС всегда `true` (см. `lib/writeAccess`).
   */
  readonly canModify: boolean;
}

/**
 * Метка клавиши для badge: первая назначенная комбинация действия в текущей
 * раскладке (`formatCombo`), либо прочерк, если действие отвязано (комбинаций
 * нет). Кнопка при этом остаётся кликабельной — действие доступно мышью
 * независимо от наличия клавиши.
 */
const NO_KEY_BADGE = "—";

/**
 * Строка функциональных клавиш (F-bar) внизу двухпанельного менеджера — как в
 * Total Commander. Каждая кнопка = badge клавиши (F3/F5/…) + локализованная
 * подпись действия; клик диспатчит то же действие, что и клавиатурный шорткат
 * активной панели (переиспользует `run*` менеджера, без дублирования логики).
 * Тултип не нужен — у кнопок есть видимый текст (см. ui-conventions про Tooltip
 * «только для icon-кнопок»).
 *
 * **Ограничение переполнения** (когда пользователь включил много действий):
 * ряд кнопок скроллится по горизонтали (`overflow-x: auto`, тот же паттерн,
 * что у `PanelTabsBar` — скрытый скроллбар + конвертация вертикального wheel
 * в горизонтальную прокрутку), а каждая кнопка ограничена `min-width`/
 * `max-width` в CSS — не сжимается до нечитаемого обрубка и не растягивается
 * бесконечно. Число действий дополнительно ограничено на уровне настроек
 * (`MAX_FBAR_ACTIONS` в `lib/functionKeyBar`).
 */
export function FunctionKeyBar({
  actions,
  activeActions,
  hasTarget,
  canViewTarget,
  canEditTarget,
  canModify,
}: FunctionKeyBarProps): JSX.Element {
  const { t, keymap } = useSettings();

  // Скроллбар строки скрыт (см. .module.css), поэтому вертикальная прокрутка
  // мышью (deltaY) по умолчанию не листает горизонтальный ряд кнопок — без
  // этого при переполнении строка становится непрокручиваемой обычным
  // колесом. Конвертируем deltaY в горизонтальную прокрутку контейнера, как в
  // `PanelTabsBar`. Только когда есть реальное переполнение и жест
  // вертикальный, чтобы не перехватывать нативный горизонтальный жест.
  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>): void => {
    if (e.deltaY === 0) {
      return;
    }
    const el = e.currentTarget;
    if (el.scrollWidth <= el.clientWidth) {
      return;
    }
    e.preventDefault();
    el.scrollLeft += e.deltaY;
  };

  return (
    <div className={styles.bar} data-testid="function-key-bar" onWheel={handleWheel}>
      {activeActions.map((action) => {
        const needsTarget = requiresTarget(action);
        const disabled =
          (needsTarget && !hasTarget) ||
          (action === "view" && canViewTarget === false) ||
          (action === "edit" && canEditTarget === false) ||
          (requiresWritableParent(action) && !canModify);
        const text = t(ACTION_LABEL_KEY[action]);
        // Badge — из текущей раскладки (первая назначенная комбинация), чтобы
        // строка отражала переназначения хоткеев в настройках.
        const combos = keymap[action];
        const badge = combos.length > 0 ? formatCombo(combos[0]!) : NO_KEY_BADGE;
        return (
          <Button
            key={action}
            variant="ghost"
            size="sm"
            className={styles.button}
            aria-label={`${badge} — ${text}`}
            testId={`fkey-${action}`}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              actions[action]();
            }}
          >
            <span className={styles.badge} aria-hidden="true">
              {badge}
            </span>
            <span className={styles.label}>{text}</span>
          </Button>
        );
      })}
    </div>
  );
}
