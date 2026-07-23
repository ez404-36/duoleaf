import type { JSX, MouseEvent as ReactMouseEvent, WheelEvent as ReactWheelEvent } from "react";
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

  // Скроллбар строки скрыт (см. .module.css), поэтому вертикальная прокрутка
  // мышью (deltaY) по умолчанию не листает горизонтальный ряд чипов — без
  // этого при переполнении строка становится непрокручиваемой обычным
  // колесом (доступна только трекпадом/Shift+колесом). Конвертируем deltaY в
  // горизонтальную прокрутку контейнера, как в табах браузера/VS Code.
  // Только когда есть что скроллить (deltaY !== 0) — иначе перехватывался бы
  // и горизонтальный wheel/trackpad-жест, ломая его нативную обработку.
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
    <div
      className={styles.bar}
      role="tablist"
      data-testid={`panel-tabs-${suffix}`}
      onWheel={handleWheel}
    >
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
            {/*
             * Кнопка «×» рендерится ВСЕГДА (даже при единственной вкладке,
             * когда закрыть нельзя) — скрывается через `visibility: hidden`
             * (`.closeHidden`), а не условным немонтированием. Иначе высота
             * `.tab` зависела бы от наличия «×» (18px кнопка выше строки
             * текста), и панель с одной вкладкой была бы на 1-2px ниже
             * панели с несколькими — рассинхронизируя высоту строк вкладок
             * (и всей колонки) между левой и правой панелью.
             */}
            <button
              type="button"
              className={canClose ? styles.close : `${styles.close} ${styles.closeHidden}`}
              aria-label={t("tabs.close")}
              aria-hidden={!canClose}
              tabIndex={canClose ? 0 : -1}
              disabled={!canClose}
              data-testid={`panel-tab-close-${suffix}-${tab.id}`}
              onClick={(e) => handleClose(tab.id, e)}
            >
              ×
            </button>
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
