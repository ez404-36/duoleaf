import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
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

/** Действие кнопки F-bar. */
type FKeyAction = "view" | "copy" | "move" | "mkdir" | "delete";

/**
 * Статический дескриптор кнопки: клавиша — непереводимый badge (F3/F5/…),
 * `label` — локализуемая подпись действия, `needsTarget` — гейт по `hasTarget`.
 */
interface FKeyButton {
  readonly action: FKeyAction;
  readonly badge: string;
  readonly label: MessageKey;
  readonly needsTarget: boolean;
}

/** Слот F4 (редактор) намеренно отсутствует — вне объёма. */
const BUTTONS: readonly FKeyButton[] = [
  { action: "view", badge: "F3", label: "fkeys.view", needsTarget: true },
  { action: "copy", badge: "F5", label: "fkeys.copy", needsTarget: true },
  { action: "move", badge: "F6", label: "fkeys.move", needsTarget: true },
  { action: "mkdir", badge: "F7", label: "fkeys.mkdir", needsTarget: false },
  { action: "delete", badge: "F8", label: "fkeys.delete", needsTarget: true },
];

/**
 * Строка функциональных клавиш (F-bar) внизу двухпанельного менеджера — как в
 * Total Commander. Каждая кнопка = badge клавиши (F3/F5/…) + локализованная
 * подпись действия; клик диспатчит то же действие, что и клавиатурный шорткат
 * активной панели (переиспользует `run*` менеджера, без дублирования логики).
 * Тултип не нужен — у кнопок есть видимый текст (см. ui-conventions про Tooltip
 * «только для icon-кнопок»).
 */
export function FunctionKeyBar({ actions }: FunctionKeyBarProps): JSX.Element {
  const { t } = useSettings();
  const { onView, onCopy, onMove, onMkdir, onDelete, hasTarget } = actions;

  const handlerFor: Record<FKeyAction, () => void> = {
    view: onView,
    copy: onCopy,
    move: onMove,
    mkdir: onMkdir,
    delete: onDelete,
  };

  return (
    <div className={styles.bar} data-testid="function-key-bar">
      {BUTTONS.map(({ action, badge, label, needsTarget }) => {
        const disabled = needsTarget && !hasTarget;
        const text = t(label);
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
