import type { JSX } from "react";
import HistoryIcon from "@/assets/icons/history.svg?react";
import { useSettings } from "@/settings/useSettings";
import { QuickAccessButton } from "./QuickAccessButton";
import styles from "./QuickAccessButton.module.css";

export interface HistoryButtonProps {
  readonly onClick: () => void;
}

/** Кнопка открытия истории папок и файлов в шапке. */
export function HistoryButton({ onClick }: HistoryButtonProps): JSX.Element {
  const { t } = useSettings();

  return (
    <QuickAccessButton
      label={t("hotlist.history.open")}
      testId="history-button"
      iconClassName={styles.headerIcon!}
      onClick={onClick}
    >
      <HistoryIcon />
    </QuickAccessButton>
  );
}
