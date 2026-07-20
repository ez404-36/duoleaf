import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import type { PanelAction } from "@/lib/panelShortcuts";
import { formatCombo } from "@/lib/keymap";
import styles from "./FunctionKeyBar.module.css";

/**
 * Действия строки функциональных клавиш (F-bar). Диспатчатся «из активной
 * панели» — менеджер передаёт замыкания на существующие `run*` callback'и, а не
 * новую операционную логику. `hasTarget` гейтит действия, требующие цель
 * (выделение/курсор): view/copy/move/delete. mkdir доступен всегда.
 */
export interface FunctionKeyActions {
  /** Просмотр (F3) выделенного файла активной панели. */
  readonly onView: () => void;
  /** Редактировать (F4) выделенный файл активной панели. */
  readonly onEdit: () => void;
  /** Копировать (F5) цель активной панели в соседнюю. */
  readonly onCopy: () => void;
  /** Переместить (F6) цель активной панели в соседнюю. */
  readonly onMove: () => void;
  /** Создать новую папку (F7) в активной панели. */
  readonly onMkdir: () => void;
  /** Удалить (F8) цель активной панели безвозвратно. */
  readonly onDelete: () => void;
  /** Есть ли цель (выделение/курсор) — гейт для view/copy/move/delete. */
  readonly hasTarget: boolean;
}

export interface FunctionKeyBarProps {
  readonly actions: FunctionKeyActions;
}

/**
 * Действие кнопки F-bar — подмножество {@link PanelAction} (view/copy/move/
 * mkdir/delete). Совпадение имён позволяет вывести badge клавиши из текущей
 * раскладки `keymap[action]` без отдельного маппинга.
 */
type FKeyAction = Extract<PanelAction, "view" | "edit" | "copy" | "move" | "mkdir" | "delete">;

/**
 * Дескриптор кнопки: `action` — действие панели (и ключ раскладки для badge),
 * `label` — локализуемая подпись действия, `needsTarget` — гейт по `hasTarget`.
 * Badge клавиши больше НЕ хардкодится — он выводится из назначенной комбинации.
 */
interface FKeyButton {
  readonly action: FKeyAction;
  readonly label: MessageKey;
  readonly needsTarget: boolean;
}

const BUTTONS: readonly FKeyButton[] = [
  { action: "view", label: "fkeys.view", needsTarget: true },
  { action: "edit", label: "fkeys.edit", needsTarget: true },
  { action: "copy", label: "fkeys.copy", needsTarget: true },
  { action: "move", label: "fkeys.move", needsTarget: true },
  { action: "mkdir", label: "fkeys.mkdir", needsTarget: false },
  { action: "delete", label: "fkeys.delete", needsTarget: true },
];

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
 */
export function FunctionKeyBar({ actions }: FunctionKeyBarProps): JSX.Element {
  const { t, keymap } = useSettings();
  const { onView, onEdit, onCopy, onMove, onMkdir, onDelete, hasTarget } = actions;

  const handlerFor: Record<FKeyAction, () => void> = {
    view: onView,
    edit: onEdit,
    copy: onCopy,
    move: onMove,
    mkdir: onMkdir,
    delete: onDelete,
  };

  return (
    <div className={styles.bar} data-testid="function-key-bar">
      {BUTTONS.map(({ action, label, needsTarget }) => {
        const disabled = needsTarget && !hasTarget;
        const text = t(label);
        // Badge — из текущей раскладки (первая назначенная комбинация), чтобы
        // строка отражала переназначения хоткеев в настройках.
        const combos = keymap[action];
        const badge = combos.length > 0 ? formatCombo(combos[0]!) : NO_KEY_BADGE;
        return (
          <button
            key={action}
            type="button"
            className={styles.button}
            aria-label={`${badge} — ${text}`}
            data-testid={`fkey-${action}`}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              handlerFor[action]();
            }}
          >
            <span className={styles.badge} aria-hidden="true">
              {badge}
            </span>
            <span className={styles.label}>{text}</span>
          </button>
        );
      })}
    </div>
  );
}
