import type { JSX } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import type { HistoryEntry } from "@/types/history";
import { targetOfHistoryEntry } from "@/types/history";
import type { RecentFileEntry } from "@/types/recentFiles";
import type { RecentFileAction } from "@/types/recentFiles";
import { targetOfRecentFile } from "@/types/recentFiles";
import type { MountPoint } from "@/services/fs";
import * as bookmarksService from "@/services/bookmarks";
import * as historyService from "@/services/history";
import * as recentFilesService from "@/services/recentFiles";
import {
  collectHostFilterOptions,
  decodeHostFilter,
  DISK_FILTER_ALL,
  encodeHostFilter,
  filterBookmarksForHotlist,
  filterHistoryForHotlist,
  filterRecentFilesForHotlist,
} from "@/lib/hotlist";
import type { HotlistDiskFilter, HotlistHostFilter } from "@/lib/hotlist";
import { baseName, parentPath } from "@/lib/fsPath";
import { useLocalDisks } from "@/hooks/useLocalDisks";
import { useSettings } from "@/settings/useSettings";
import { IconButton } from "@/ui/IconButton";
import { Tooltip } from "@/ui/Tooltip";
import CloseIcon from "@/assets/icons/close.svg?react";
import EyeIcon from "@/assets/icons/eye.svg?react";
import PencilIcon from "@/assets/icons/pencil.svg?react";
import TrashIcon from "@/assets/icons/trash.svg?react";
import ArrowRightIcon from "@/assets/icons/arrow-right.svg?react";
import { Select } from "@/ui/Select";
import type { SelectOption } from "@/ui/Select";
import { TruncatedText } from "@/ui/TruncatedText";
import styles from "./HotlistDialog.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface HotlistDialogDeps {
  readonly listBookmarks: () => Promise<Bookmark[]>;
  readonly listHistory: () => Promise<HistoryEntry[]>;
  readonly listRecentFiles: () => Promise<RecentFileEntry[]>;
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
  listRecentFiles: recentFilesService.listRecentFiles,
};

const HOST_FILTER_ALL_VALUE = "all";

/** Basename для подсветки внутри полного пути; корень подсвечивается целиком. */
function pathHighlight(path: string): string {
  const base = baseName(path);
  return base === "" ? path : base;
}

const RECENT_ACTION_META: Record<
  RecentFileAction,
  {
    readonly icon: typeof EyeIcon;
    readonly className: string;
    readonly labelKey:
      | "hotlist.recentFiles.opened"
      | "hotlist.recentFiles.edited"
      | "hotlist.recentFiles.deleted"
      | "hotlist.recentFiles.moved";
  }
> = {
  opened: { icon: EyeIcon, className: "actionOpened", labelKey: "hotlist.recentFiles.opened" },
  edited: { icon: PencilIcon, className: "actionEdited", labelKey: "hotlist.recentFiles.edited" },
  deleted: { icon: TrashIcon, className: "actionDeleted", labelKey: "hotlist.recentFiles.deleted" },
  moved: { icon: ArrowRightIcon, className: "actionMoved", labelKey: "hotlist.recentFiles.moved" },
};

/** Какая из двух отдельных модалок быстрого доступа открыта. */
export type HotlistDialogKind = "favorites" | "history";

export interface HotlistDialogProps {
  /** Переход к выбранной записи (закладке или истории) — навигация панели в каталог. */
  readonly onOpen: (target: BookmarkTarget) => void;
  /**
   * Открытие файла из вкладки «Недавние файлы» (просмотр). Необязателен: если
   * не задан, клик по файлу выполняет навигацию в родительский каталог (через
   * `onOpen`) — деградация для сред без просмотрщика (тесты без UI).
   */
  readonly onOpenFile?: (target: BookmarkTarget) => void;
  /** Закрытие диалога. */
  readonly onClose: () => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: HotlistDialogDeps;
  /**
   * Начальная активная вкладка (запоминается между открытиями — см.
   * `DualPanelManager.hotlistTab`). Применяется через `useState` initializer
   * при монтировании диалога (он перемонтируется на каждое открытие, т.к.
   * рендерится по условию `hotlistOpen &&`).
   */
  readonly initialTab?: HotlistTab;
  /** Уведомление о смене вкладки (для запоминания между открытиями). */
  readonly onTabChange?: (tab: HotlistTab) => void;
  /**
   * Режим модалки. Избранное показывает только закладки (папки/файлы),
   * история — только посещённые папки и недавние файлы. Это два отдельных
   * диалога с общей презентационной основой, а не одна трёхтабовая модалка.
   */
  readonly kind?: HotlistDialogKind;
}

/** Строит {@link BookmarkTarget} из закладки (для перехода/навигации). */
function targetOfBookmark(bookmark: Bookmark): BookmarkTarget {
  return bookmark.kind === "remote" && bookmark.alias !== undefined
    ? { kind: "remote", alias: bookmark.alias, path: bookmark.path }
    : { kind: "local", path: bookmark.path };
}

/** Активная вкладка любой из модалок быстрого доступа. */
export type HotlistTab = "folders" | "files";

const TABS: readonly HotlistTab[] = ["folders", "files"];

/**
 * Directory Hotlist (`Ctrl+D`): модальный диалог быстрого доступа к путям —
 * две вкладки (закладки / история посещений most-recent-first), общий
 * текстовый фильтр по имени/пути сужает содержимое активной вкладки. Клик/
 * Enter по записи — переход и закрытие диалога.
 *
 * Только чтение: диалог не управляет списком закладок (нет добавления/
 * удаления) — управление закладками вынесено в контекстное меню записи
 * панели (ПКМ по директории). Данные читаются напрямую через
 * `services/bookmarks`/`services/history`.
 */
export function HotlistDialog({
  kind = "favorites",
  onOpen,
  onOpenFile,
  onClose,
  deps = defaultDeps,
  initialTab = "folders",
  onTabChange,
}: HotlistDialogProps): JSX.Element {
  const { t } = useSettings();
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>([]);
  const [activeTab, setActiveTabState] = useState<HotlistTab>(initialTab);
  const [filter, setFilter] = useState("");
  const [hostFilter, setHostFilter] = useState<HotlistHostFilter>("all");
  const [diskFilter, setDiskFilter] = useState<HotlistDiskFilter>(DISK_FILTER_ALL);
  const [error, setError] = useState<string | null>(null);
  // Диски локальной ФС — для опций селекта «Диск» ({@link useLocalDisks}, тот
  // же хук, что и `DiskSelector`/`DualPanelManager`, не дублирует загрузку).
  const disks = useLocalDisks(deps.listDisks);

  // Переключение вкладки с уведомлением родителя (запоминание между открытиями).
  const setActiveTab = useCallback(
    (tab: HotlistTab) => {
      setActiveTabState(tab);
      onTabChange?.(tab);
    },
    [onTabChange],
  );

  // Одноразовая загрузка при монтировании — синхронизация с внешним
  // хранилищем (backend), допустимое использование эффекта для data fetching.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    let cancelled = false;
    setError(null);
    const load =
      kind === "favorites"
        ? deps.listBookmarks().then((b) => ({ b, h: [], rf: [] }))
        : Promise.all([deps.listHistory(), deps.listRecentFiles()]).then(([h, rf]) => ({
            b: [],
            h,
            rf,
          }));
    load
      .then(({ b, h, rf }) => {
        if (!cancelled) {
          setBookmarks(b);
          setHistory(h);
          setRecentFiles(rf);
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
  }, [deps, kind]);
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
      const target = targetOfBookmark(bookmark);
      // Файлы в избранном открываются просмотрщиком; старые закладки и каталоги
      // сохраняют прежнее поведение навигации.
      if (bookmark.entryKind === "file") {
        onOpenFile?.(target);
      } else {
        onOpen(target);
      }
      onClose();
    },
    [onOpen, onOpenFile, onClose],
  );

  const openHistory = useCallback(
    (entry: HistoryEntry) => {
      onOpen(targetOfHistoryEntry(entry));
      onClose();
    },
    [onOpen, onClose],
  );

  // Открытие недавнего файла: если задан `onOpenFile` — открываем файл в
  // просмотрщике и оставляем историю открытой: закрытие просмотрщика возвращает
  // пользователя к той же точке выбора. Без просмотрщика деградируем к
  // навигации в родительский каталог (через `onOpen`) и закрываем модалку,
  // чтобы клик не был no-op в средах без просмотрщика (тесты).
  const openRecentFile = useCallback(
    (entry: RecentFileEntry) => {
      const target = targetOfRecentFile(entry);
      if (onOpenFile !== undefined) {
        onOpenFile(target);
      } else {
        const dir = parentPath(entry.path);
        onOpen(entry.kind === "remote" ? { kind: "remote", alias: entry.alias, path: dir } : { kind: "local", path: dir });
        onClose();
      }
    },
    [onOpenFile, onOpen, onClose],
  );

  // Опции селекта «Хост» — только фактические источники, встречающиеся в
  // закладках/истории/недавних файлах (см. `collectHostFilterOptions`).
  const hostOptions = useMemo(
    () => collectHostFilterOptions(bookmarks, history, recentFiles),
    [bookmarks, history, recentFiles],
  );
  const hostSelectOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: HOST_FILTER_ALL_VALUE, label: t("hotlist.filter.hostAll") },
      ...hostOptions.map((source) => ({
        value: encodeHostFilter(source),
        label:
          source.kind === "local"
            ? t("hostSelector.local")
            : source.kind === "device"
              ? t("hostSelector.device")
              : source.kind === "mtp"
                ? "MTP"
              : source.alias,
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
  const filteredRecentFiles = filterRecentFilesForHotlist(recentFiles, filter, cascade);

  // Разделение избранного по типу записи. Записи без `entryKind` — legacy
  // закладки, созданные до появления файлов в избранном: это каталоги.
  const favoriteFolders = useMemo(
    () => filteredBookmarks.filter((bookmark) => bookmark.entryKind !== "file"),
    [filteredBookmarks],
  );
  const favoriteFiles = useMemo(
    () => filteredBookmarks.filter((bookmark) => bookmark.entryKind === "file"),
    [filteredBookmarks],
  );
  const visibleFolders = kind === "favorites" ? favoriteFolders : filteredHistory;
  const visibleFiles = kind === "favorites" ? favoriteFiles : filteredRecentFiles;

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t(kind === "favorites" ? "hotlist.favorites.title" : "hotlist.history.title")}
        data-testid={kind === "favorites" ? "favorites-dialog" : "history-dialog"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 className={styles.title}>
            {t(kind === "favorites" ? "hotlist.favorites.title" : "hotlist.history.title")}
          </h2>
          <Tooltip label={t("hotlist.close")}>
            <IconButton
              label={t("hotlist.close")}
              size="sm"
              testId="hotlist-close"
              onClick={onClose}
            >
              <CloseIcon aria-hidden="true" />
            </IconButton>
          </Tooltip>
        </div>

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

        <div
          className={styles.tabs}
          role="tablist"
          aria-label={t(kind === "favorites" ? "hotlist.favorites.title" : "hotlist.history.title")}
        >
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
              {t(tab === "folders" ? "hotlist.tab.folders" : "hotlist.tab.files")}
            </button>
          ))}
        </div>

        <div className={styles.body} role="tabpanel">
          {activeTab === "folders" &&
            (visibleFolders.length === 0 ? (
              <p className={styles.empty}>
                {t(kind === "favorites" ? "hotlist.favorites.emptyFolders" : "hotlist.history.emptyFolders")}
              </p>
            ) : (
              <ul className={styles.list}>
                {kind === "favorites"
                  ? favoriteFolders.map((bookmark) => (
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
                          <TruncatedText
                            className={styles.itemPath}
                            highlight={pathHighlight(bookmark.path)}
                            testId={`hotlist-path-${bookmark.id}`}
                          >
                            {bookmark.path}
                          </TruncatedText>
                        </button>
                      </li>
                    ))
                  : filteredHistory.map((entry, idx) => (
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
                          <TruncatedText
                            className={styles.itemPath}
                            highlight={pathHighlight(entry.path)}
                            testId={`hotlist-history-path-${idx}`}
                          >
                            {entry.path}
                          </TruncatedText>
                        </button>
                      </li>
                    ))}
              </ul>
            ))}

          {activeTab === "files" &&
            (visibleFiles.length === 0 ? (
              <p className={styles.empty}>
                {t(kind === "favorites" ? "hotlist.favorites.emptyFiles" : "hotlist.history.emptyFiles")}
              </p>
            ) : (
              <ul className={styles.list}>
                {kind === "favorites"
                  ? favoriteFiles.map((bookmark) => (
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
                          <TruncatedText
                            className={styles.itemPath}
                            highlight={pathHighlight(bookmark.path)}
                            testId={`hotlist-file-path-${bookmark.id}`}
                          >
                            {bookmark.path}
                          </TruncatedText>
                        </button>
                      </li>
                    ))
                  : filteredRecentFiles.map((entry, idx) => (
                      <li
                        key={`rf:${entry.kind}:${entry.kind === "remote" ? entry.alias : ""}:${entry.path}`}
                        className={styles.item}
                      >
                        <button
                          type="button"
                          className={styles.itemButton}
                          data-testid={`hotlist-recent-${idx}`}
                          onClick={() => openRecentFile(entry)}
                        >
                          {entry.kind === "remote" && (
                            <span className={styles.itemAlias}>{entry.alias}:</span>
                          )}
                          {(() => {
                            const meta = RECENT_ACTION_META[entry.action];
                            if (meta === undefined) {
                              return null;
                            }
                            const Icon = meta.icon;
                            return (
                              <span className={styles.itemActionTooltip}>
                                <Tooltip label={t(meta.labelKey)}>
                                  <span
                                    className={`${styles.itemAction} ${styles[meta.className]}`}
                                    role="img"
                                    aria-label={t(meta.labelKey)}
                                  >
                                    <Icon aria-hidden="true" data-testid={`recent-action-${entry.action}`} />
                                  </span>
                                </Tooltip>
                              </span>
                            );
                          })()}
                          <TruncatedText
                            className={styles.itemPath}
                            highlight={pathHighlight(entry.path)}
                            testId={`hotlist-recent-path-${idx}`}
                          >
                            {entry.path}
                          </TruncatedText>
                        </button>
                      </li>
                    ))}
              </ul>
            ))}
        </div>
      </div>
    </div>
  );
}
