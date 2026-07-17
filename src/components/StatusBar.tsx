import type { JSX } from "react";
import type { PanelStats } from "@/lib/panelStats";
import { formatSize } from "@/lib/fileSort";
import { useSettings } from "@/settings/useSettings";
import styles from "./StatusBar.module.css";

export interface StatusBarProps {
  /** Сводка активной панели (см. {@link computePanelStats}). */
  readonly stats: PanelStats;
}

/**
 * Статус-бар внизу окна: сводка активной панели в стиле Total Commander —
 * суммарный размер выделенных файлов из общего, число выделенных файлов из
 * общего, число выделенных папок из общего. Размеры форматируются через
 * {@link formatSize} (та же нотация «X Кб», что и в колонке размера); строка
 * собирается из локализованного шаблона `status.summary`.
 */
export function StatusBar({ stats }: StatusBarProps): JSX.Element {
  const { t } = useSettings();
  const summary = t("status.summary", {
    selSize: formatSize(stats.selSize, false),
    totalSize: formatSize(stats.totalSize, false),
    selFiles: stats.selFiles,
    totalFiles: stats.totalFiles,
    selDirs: stats.selDirs,
    totalDirs: stats.totalDirs,
  });
  return (
    <div className={styles.bar} data-testid="status-bar">
      {summary}
    </div>
  );
}
