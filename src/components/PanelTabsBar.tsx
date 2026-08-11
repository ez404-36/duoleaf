import type { JSX, MouseEvent as ReactMouseEvent, WheelEvent as ReactWheelEvent } from "react";
import { useState } from "react";
import type { PanelTab } from "@/hooks/usePanelTabs";
import { tabLabel } from "@/hooks/usePanelTabs";
import { useSettings } from "@/settings/useSettings";
import { ContextMenu } from "./ContextMenu";
import type { ContextMenuItem } from "./ContextMenu";
import PinIcon from "@/assets/icons/pin.svg?react";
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
  /** Закрепить/открепить вкладку (контекстное меню, ПКМ). */
  readonly onTogglePin: (id: string) => void;
  /** Дублировать вкладку (контекстное меню, ПКМ). */
  readonly onDuplicate: (id: string) => void;
  /** Суффикс для стабильных testid (сторона панели). */
  readonly idSuffix?: string;
}

/** Открытое контекстное меню чипа: координаты клика + id вкладки. */
interface TabMenuState {
  readonly x: number;
  readonly y: number;
  readonly tabId: string;
}

/**
 * Строка чипов вкладок директорий над шапкой {@link FilePanel}. Метка чипа —
 * basename пути ({@link tabLabel}), полный путь — в нативном `title`. Активный
 * чип подсвечен. «×» закрывает вкладку (скрыт при единственной вкладке или
 * когда вкладка закреплена — {@link PanelTab.pinned}). «+» открывает новую
 * вкладку.
 *
 * ПКМ по чипу открывает контекстное меню: «Закрепить»/«Открепить» (в
 * зависимости от текущего `pinned`), «Дублировать», «Закрыть» (недоступно при
 * единственной вкладке — тот же инвариант, что у кнопки «×»; закрытие
 * ЗАКРЕПЛЁННОЙ вкладки через этот пункт разрешено — `pinned` защищает только
 * от случайного клика по «×», не блокирует явное закрытие).
 */
export function PanelTabsBar({
  tabs,
  activeTabId,
  onSelect,
  onClose,
  onNew,
  onTogglePin,
  onDuplicate,
  idSuffix,
}: PanelTabsBarProps): JSX.Element {
  const { t } = useSettings();
  const suffix = idSuffix ?? "panel";
  const canClose = tabs.length > 1;
  const [menu, setMenu] = useState<TabMenuState | null>(null);

  const handleClose = (id: string, e: ReactMouseEvent): void => {
    e.stopPropagation();
    onClose(id);
  };

  const handleContextMenu = (id: string, e: ReactMouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, tabId: id });
  };

  const contextMenuItems = (tab: PanelTab): ContextMenuItem[] => [
    {
      key: "pin",
      label: t(tab.pinned ? "tabs.unpin" : "tabs.pin"),
      onSelect: () => onTogglePin(tab.id),
    },
    {
      key: "duplicate",
      label: t("tabs.duplicate"),
      onSelect: () => onDuplicate(tab.id),
    },
    {
      key: "close",
      label: t("tabs.close"),
      onSelect: () => onClose(tab.id),
      disabled: !canClose,
    },
  ];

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

  const menuTab = menu !== null ? (tabs.find((tt) => tt.id === menu.tabId) ?? null) : null;

  return (
    <div className={styles.bar}>
      {/*
       * Список вкладок — отдельный скроллящийся контейнер, а не сам `.bar`.
       * Кнопка «+» — сосед СНАРУЖИ него, поэтому при переполнении список
       * уходит в горизонтальный скролл, а «+» остаётся всегда видимой и
       * закреплённой справа (как в браузере/VS Code), а не уезжает вместе с
       * последней вкладкой.
       */}
      <div
        className={styles.tabsScroll}
        role="tablist"
        data-testid={`panel-tabs-${suffix}`}
        onWheel={handleWheel}
      >
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          // «×» недоступен, если это последняя вкладка ГРУППЫ, либо вкладка
          // закреплена (защита от случайного закрытия кликом по «×» — явное
          // закрытие через пункт «Закрыть» контекстного меню всё же работает).
          const showClose = canClose && !tab.pinned;
          return (
            <div
              key={tab.id}
              className={active ? `${styles.tab} ${styles.active}` : styles.tab}
              role="tab"
              aria-selected={active}
              title={tab.snapshot.path}
              data-testid={`panel-tab-${suffix}-${tab.id}`}
              onClick={() => onSelect(tab.id)}
              onContextMenu={(e) => handleContextMenu(tab.id, e)}
            >
              {tab.pinned && (
                <PinIcon
                  className={styles.pinIcon}
                  aria-hidden="true"
                  data-testid={`panel-tab-pin-${suffix}-${tab.id}`}
                />
              )}
              <span className={styles.label}>{tabLabel(tab.snapshot.path)}</span>
              {/*
               * Кнопка «×» рендерится ВСЕГДА (даже когда закрыть нельзя —
               * единственная вкладка или закреплена) — скрывается через
               * `visibility: hidden` (`.closeHidden`), а не условным
               * немонтированием. Иначе высота `.tab` зависела бы от наличия «×»
               * (18px кнопка выше строки текста), и панель с одной вкладкой
               * была бы на 1-2px ниже панели с несколькими — рассинхронизируя
               * высоту строк вкладок (и всей колонки) между левой и правой
               * панелью.
               */}
              <button
                type="button"
                className={showClose ? styles.close : `${styles.close} ${styles.closeHidden}`}
                aria-label={t("tabs.close")}
                aria-hidden={!showClose}
                tabIndex={showClose ? 0 : -1}
                disabled={!showClose}
                data-testid={`panel-tab-close-${suffix}-${tab.id}`}
                onClick={(e) => handleClose(tab.id, e)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className={styles.new}
        aria-label={t("tabs.new")}
        data-testid={`panel-tab-new-${suffix}`}
        onClick={onNew}
      >
        +
      </button>
      {menu !== null && menuTab !== null && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={contextMenuItems(menuTab)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
