import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import { formatCombo } from "@/lib/keymap";
import { Tooltip } from "@/ui/Tooltip";
import { IconButton } from "@/ui/IconButton";
import styles from "./HotlistButton.module.css";

export interface HotlistButtonProps {
  readonly onClick: () => void;
}

/**
 * Кнопка открытия Directory Hotlist (`Ctrl+D`) в шапке AppShell — справа от
 * названия приложения. Icon-only (★ — «избранное/быстрый доступ»), тултип по
 * UI-конвенциям (см. `docs/ui-conventions.md`: тултип только для icon-кнопок)
 * + бейдж шортката (первая назначенная комбинация из настроек). Дублирует
 * клавиатурный шорткат `hotlist` — та же точка входа, доступная мышью.
 */
export function HotlistButton({ onClick }: HotlistButtonProps): JSX.Element {
  const { t, keymap } = useSettings();
  const combos = keymap.hotlist;
  const shortcut = combos.length > 0 ? formatCombo(combos[0]!) : undefined;
  return (
    <Tooltip label={t("hotlist.open")} {...(shortcut !== undefined ? { shortcut } : {})}>
      <IconButton
        label={t("hotlist.open")}
        size="sm"
        className={styles.button}
        testId="hotlist-button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        <span aria-hidden="true" className={styles.star} data-testid="hotlist-star">
          ★
        </span>
      </IconButton>
    </Tooltip>
  );
}
