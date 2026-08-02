import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import { formatCombo } from "@/lib/keymap";
import { Tooltip } from "./Tooltip";
import styles from "./HotlistButton.module.css";

export interface HotlistButtonProps {
  readonly onClick: () => void;
}

/**
 * Кнопка открытия Directory Hotlist (`Ctrl+D`) в полосе над панелями — слева,
 * перед переключателями режима отображения (`ViewModeToolbar`). Icon-only
 * (★ — «избранное/быстрый доступ»), тултип по UI-конвенциям (см.
 * `docs/ui-conventions.md`: тултип только для icon-кнопок) + бейдж шортката
 * (первая назначенная комбинация из настроек). Дублирует клавиатурный шорткат
 * `hotlist` — та же точка входа, доступная мышью.
 */
export function HotlistButton({ onClick }: HotlistButtonProps): JSX.Element {
  const { t, keymap } = useSettings();
  const combos = keymap.hotlist;
  const shortcut = combos.length > 0 ? formatCombo(combos[0]!) : undefined;
  return (
    <Tooltip label={t("hotlist.open")} {...(shortcut !== undefined ? { shortcut } : {})}>
      <button
        type="button"
        className={styles.button}
        aria-label={t("hotlist.open")}
        data-testid="hotlist-button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        <span aria-hidden="true">★</span>
      </button>
    </Tooltip>
  );
}
