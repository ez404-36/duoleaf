import type { JSX, ReactNode } from "react";
import { useSettings } from "@/settings/useSettings";
import { formatCombo } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { Tooltip } from "@/ui/Tooltip";
import { IconButton } from "@/ui/IconButton";
import styles from "./QuickAccessButton.module.css";

export interface QuickAccessButtonProps {
  /** Доступное имя и текст тултипа (i18n). */
  readonly label: string;
  /** Устойчивый test-id кнопки. */
  readonly testId: string;
  /** Содержимое иконки; всегда decorative. */
  readonly children: ReactNode;
  /** Класс иконки (цвет/геометрия внутри кнопки). */
  readonly iconClassName: string;
  /** Действие панели, чей шорткат показывается бейджем тултипа. */
  readonly shortcutAction?: PanelAction;
  readonly onClick: () => void;
}

/**
 * Общая icon-only кнопка быстрого доступа в шапке (избранное, история).
 * Тултип обязателен по UI-конвенциям; шорткат добавляется только если
 * действие имеет назначенную комбинацию.
 */
export function QuickAccessButton({
  label,
  testId,
  children,
  iconClassName,
  shortcutAction,
  onClick,
}: QuickAccessButtonProps): JSX.Element {
  const { keymap } = useSettings();
  const combos = shortcutAction === undefined ? [] : keymap[shortcutAction];
  const shortcut = combos.length > 0 ? formatCombo(combos[0]!) : undefined;

  return (
    <Tooltip label={label} {...(shortcut !== undefined ? { shortcut } : {})}>
      <IconButton
        label={label}
        size="sm"
        className={styles.button}
        testId={testId}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        <span aria-hidden="true" className={iconClassName}>
          {children}
        </span>
      </IconButton>
    </Tooltip>
  );
}
