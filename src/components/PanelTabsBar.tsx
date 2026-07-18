import type { JSX, MouseEvent as ReactMouseEvent } from "react";
import type { PanelTab } from "@/hooks/usePanelTabs";
import { tabLabel } from "@/hooks/usePanelTabs";
import { useSettings } from "@/settings/useSettings";
import styles from "./PanelTabsBar.module.css";

export interface PanelTabsBarProps {
  /** Вкладки панели (снимки директорий). */
  readonly tabs: readonly PanelTab[];
  /** Id активной вкладки. */
  readonly activeTabId: string;
  /** Переключить активную вкладку. */
  readonly onSelect: (id: string) => void;
  /** Закрыть вкладку. */
  readonly onClose: (id: string) => void;
  /** Открыть новую вкладку (дубль текущего пути). */
  readonly onNew: () => void;
  /** Суффикс для стабильных testid (сторона панели). */
  readonly idSuffix?: string;
}

/**
 * Строка чипов вкладок директорий над шапкой {@link FilePanel}. Метка чипа —
 * basename пути ({@link tabLabel}), полный путь — в нативном `title`. Активный
 * чип подсвечен. «×» закрывает вкладку (скрыт при единственной вкладке —
 * последнюю закрыть нельзя). «+» открывает новую вкладку.
 */
export function PanelTabsBar({
  tabs,
  activeTabId,
  onSelect,
  onClose,
  onNew,
  idSuffix,
}: PanelTabsBarProps): JSX.Element {
  const { t } = useSettings();
  const suffix = idSuffix ?? "panel";
  const canClose = tabs.length > 1;

  const handleClose = (id: string, e: ReactMouseEvent): void => {
    e.stopPropagation();
    onClose(id);
  };

  return (
    <div className={styles.bar} role="tablist" data-testid={`panel-tabs-${suffix}`}>
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            className={active ? `${styles.tab} ${styles.active}` : styles.tab}
            role="tab"
            aria-selected={active}
            title={tab.snapshot.path}
            data-testid={`panel-tab-${suffix}-${tab.id}`}
            onClick={() => onSelect(tab.id)}
          >
            <span className={styles.label}>{tabLabel(tab.snapshot.path)}</span>
            {canClose && (
              <button
                type="button"
                className={styles.close}
                aria-label={t("tabs.close")}
                data-testid={`panel-tab-close-${suffix}-${tab.id}`}
                onClick={(e) => handleClose(tab.id, e)}
              >
                ×
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className={styles.new}
        aria-label={t("tabs.new")}
        data-testid={`panel-tab-new-${suffix}`}
        onClick={onNew}
      >
        +
      </button>
    </div>
  );
}
