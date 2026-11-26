import type { JSX } from "react";
import StarIcon from "@/assets/icons/star.svg?react";
import { useSettings } from "@/settings/useSettings";
import { QuickAccessButton } from "./QuickAccessButton";
import styles from "./QuickAccessButton.module.css";

export interface HotlistButtonProps {
  readonly onClick: () => void;
}

/** Кнопка открытия избранного в шапке; Ctrl+D — тот же вход через менеджер. */
export function HotlistButton({ onClick }: HotlistButtonProps): JSX.Element {
  const { t } = useSettings();

  return (
    <QuickAccessButton
      label={t("hotlist.favorites.open")}
      testId="favorites-button"
      iconClassName={styles.star!}
      shortcutAction="hotlist"
      onClick={onClick}
    >
      <StarIcon />
    </QuickAccessButton>
  );
}
