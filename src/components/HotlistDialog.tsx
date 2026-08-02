import type { JSX } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import type { HistoryEntry } from "@/types/history";
import { targetOfHistoryEntry } from "@/types/history";
import type { MountPoint } from "@/services/fs";
import * as bookmarksService from "@/services/bookmarks";
import * as historyService from "@/services/history";
import {
  collectHostFilterOptions,
  decodeHostFilter,
  DISK_FILTER_ALL,
  encodeHostFilter,
  filterBookmarksForHotlist,
  filterHistoryForHotlist,
  historyEntryLabel,
} from "@/lib/hotlist";
import type { HotlistDiskFilter, HotlistHostFilter } from "@/lib/hotlist";
import { useLocalDisks } from "@/hooks/useLocalDisks";
import { useSettings } from "@/settings/useSettings";
import { Select } from "./Select";
import type { SelectOption } from "./Select";
import styles from "./HotlistDialog.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface HotlistDialogDeps {
  readonly listBookmarks: () => Promise<Bookmark[]>;
  readonly listHistory: () => Promise<HistoryEntry[]>;
  /**
   * Точки монтирования локальной ФС — источник опций селекта «Диск».
   * Необязателен: если не задан, селект диска не показывается (деградация,
   * как у `DiskSelector`/`useLocalDisks`).
   */
  readonly listDisks?: () => Promise<MountPoint[]>;
}

const defaultDeps: HotlistDialogDeps = {
  listBookmarks: bookmarksService.listBookmarks,
  listHistory: historyService.listHistory,
};

const HOST_FILTER_ALL_VALUE = "all";

export interface HotlistDialogProps {
  /** Переход к выбранной записи (закладке или истории). */
  readonly onOpen: (target: BookmarkTarget) => void;
  /** Закрытие диалога. */
  readonly onClose: () => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: HotlistDialogDeps;
}

/** Строит {@link BookmarkTarget} из закладки (для перехода/навигации). */
function targetOfBookmark(bookmark: Bookmark): BookmarkTarget {
  return bookmark.kind === "remote" && bookmark.alias !== undefined
    ? { kind: "remote", alias: bookmark.alias, path: bookmark.path }
    : { kind: "local", path: bookmark.path };
}

/** Активная вкладка диалога: закладки или история посещений. */
type HotlistTab = "bookmarks" | "history";

const TABS: readonly HotlistTab[] = ["bookmarks", "history"];

const TAB_LABEL_KEY: Record<HotlistTab, "hotlist.section.bookmarks" | "hotlist.section.history"> = {
  bookmarks: "hotlist.section.bookmarks",
  history: "hotlist.section.history",
};

/**
 * Directory Hotlist (`Ctrl+D`): модальный диалог быстрого доступа к путям —
 * две вкладки (закладки / история посещений most-recent-first), общий
 * текстовый фильтр по имени/пути сужает содержимое активной вкладки. Клик/
 * Enter по записи — переход и закрытие диалога.
 *
 * Только чтение: диалог не управляет списком закладок (нет добавления/
 * удаления) — управление закладками вынесено в контекстное меню записи
 * панели (ПКМ по директории). Данные читаются напрямую через
 * `services/bookmarks`/`services/history`, не через компонент `BookmarksBar`
 * (тот нигде не рендерится).
 */
export function HotlistDialog({
  onOpen,
  onClose,
  deps = defaultDeps,
}: HotlistDialogProps): JSX.Element {
  const { t } = useSettings();
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [activeTab, setActiveTab] = useState<HotlistTab>("bookmarks");
  const [filter, setFilter] = useState("");
  const [hostFilter, setHostFilter] = useState<HotlistHostFilter>("all");
  const [diskFilter, setDiskFilter] = useState<HotlistDiskFilter>(DISK_FILTER_ALL);
  const [error, setError] = useState<string | null>(null);
  // Диски локальной ФС — для опций селекта «Диск» ({@link useLocalDisks}, тот
  // же хук, что и `DiskSelector`/`DualPanelManager`, не дублирует загрузку).
  const disks = useLocalDisks(deps.listDisks);

  // Одноразовая загрузка при монтировании — синхронизация с внешним
  // хранилищем (backend), допустимое использование эффекта для data fetching.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.all([deps.listBookmarks(), deps.listHistory()])
      .then(([b, h]) => {
        if (!cancelled) {
          setBookmarks(b);
          setHistory(h);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [deps]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const openBookmark = useCallback(
    (bookmark: Bookmark) => {
      onOpen(targetOfBookmark(bookmark));
      onClose();
    },
    [onOpen, onClose],
  );

  const openHistory = useCallback(
    (entry: HistoryEntry) => {
      onOpen(targetOfHistoryEntry(entry));
      onClose();
    },
    [onOpen, onClose],
  );

  // Опции селекта «Хост» — только фактические источники, встречающиеся в
  // закладках/истории (не полный SSH-инвентарь, см. `collectHostFilterOptions`).
  const hostOptions = useMemo(
    () => collectHostFilterOptions(bookmarks, history),
    [bookmarks, history],
  );
  const hostSelectOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: HOST_FILTER_ALL_VALUE, label: t("hotlist.filter.hostAll") },
      ...hostOptions.map((source) => ({
        value: encodeHostFilter(source),
        label: source.kind === "local" ? t("hostSelector.local") : source.alias,
      })),
    ],
    [hostOptions, t],
  );

  // Селект «Диск» применим только когда выбран local-хост (у remote нет
  // понятия «диск» — см. `lib/hotlist.matchesDiskFilter`) и есть хотя бы одна
  // точка монтирования.
  const isLocalHostSelected = hostFilter !== "all" && hostFilter.kind === "local";
  const showDiskFilter = isLocalHostSelected && disks.length > 0;

  // Смена хоста на не-local сбрасывает диск в DISK_FILTER_ALL синхронно с
  // выбором — иначе выбор диска молча «залип» бы, продолжая фильтровать
  // невидимо для пользователя (селект скрыт, но diskFilter остался бы
  // прежним). Сброс — часть обработчика выбора (не отдельный useEffect
  // setState), чтобы не создавать лишний цикл ре-рендера.
  const handleHostChange = useCallback((value: string) => {
    const next = decodeHostFilter(value);
    setHostFilter(next);
    if (!(next !== "all" && next.kind === "local")) {
      setDiskFilter(DISK_FILTER_ALL);
    }
  }, []);

  const diskSelectOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: DISK_FILTER_ALL, label: t("hotlist.filter.diskAll") },
      ...disks.map((disk) => ({ value: disk.path, label: disk.name })),
    ],
    [disks, t],
  );

  const cascade = useMemo(
    () => ({ host: hostFilter, disk: diskFilter, disks }),
    [hostFilter, diskFilter, disks],
  );
  const filteredBookmarks = filterBookmarksForHotlist(bookmarks, filter, cascade);
  const filteredHistory = filterHistoryForHotlist(history, filter, cascade);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("hotlist.title")}
        data-testid="hotlist-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{t("hotlist.title")}</h2>

        <input
          className={styles.input}
          type="text"
          value={filter}
          placeholder={t("hotlist.filter.placeholder")}
          aria-label={t("hotlist.filter.placeholder")}
          data-testid="hotlist-filter"
          autoFocus
          onChange={(e) => setFilter(e.target.value)}
        />

        <div className={styles.cascadeFilters}>
          <Select
            value={encodeHostFilter(hostFilter)}
            options={hostSelectOptions}
            onChange={handleHostChange}
            ariaLabel={t("hotlist.filter.host")}
            testId="hotlist-filter-host"
          />
          {showDiskFilter && (
            <Select
              value={diskFilter}
              options={diskSelectOptions}
              onChange={(value) => setDiskFilter(value)}
              ariaLabel={t("hotlist.filter.disk")}
              testId="hotlist-filter-disk"
            />
          )}
        </div>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.tabs} role="tablist" aria-label={t("hotlist.title")}>
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={tab === activeTab}
              className={tab === activeTab ? `${styles.tab} ${styles.tabActive}` : styles.tab}
              data-testid={`hotlist-tab-${tab}`}
              onClick={() => setActiveTab(tab)}
            >
              {t(TAB_LABEL_KEY[tab])}
            </button>
          ))}
        </div>

        <div className={styles.body} role="tabpanel">
          {activeTab === "bookmarks" &&
            (filteredBookmarks.length === 0 ? (
              <p className={styles.empty}>{t("hotlist.empty.bookmarks")}</p>
            ) : (
              <ul className={styles.list}>
                {filteredBookmarks.map((bookmark) => (
                  <li key={bookmark.id} className={styles.item}>
                    <button
                      type="button"
                      className={styles.itemButton}
                      data-testid={`hotlist-bookmark-${bookmark.id}`}
                      onClick={() => openBookmark(bookmark)}
                    >
                      {bookmark.kind === "remote" && bookmark.alias !== undefined && (
                        <span className={styles.itemAlias}>{bookmark.alias}:</span>
                      )}
                      <span className={styles.itemName}>{bookmark.name}</span>
                      <span className={styles.itemPath}>{bookmark.path}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}

          {activeTab === "history" &&
            (filteredHistory.length === 0 ? (
              <p className={styles.empty}>{t("hotlist.empty.history")}</p>
            ) : (
              <ul className={styles.list}>
                {filteredHistory.map((entry, idx) => (
                  <li
                    key={`${entry.kind}:${entry.kind === "remote" ? entry.alias : ""}:${entry.path}`}
                    className={styles.item}
                  >
                    <button
                      type="button"
                      className={styles.itemButton}
                      data-testid={`hotlist-history-${idx}`}
                      onClick={() => openHistory(entry)}
                    >
                      {entry.kind === "remote" && (
                        <span className={styles.itemAlias}>{entry.alias}:</span>
                      )}
                      <span className={styles.itemName}>{historyEntryLabel(entry)}</span>
                      <span className={styles.itemPath}>{entry.path}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={styles.button}
            onClick={onClose}
            data-testid="hotlist-close"
          >
            {t("hotlist.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
