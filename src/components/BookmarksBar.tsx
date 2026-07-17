import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import * as bookmarksService from "@/services/bookmarks";
import { Tooltip } from "./Tooltip";
import styles from "./BookmarksBar.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface BookmarksBarDeps {
  readonly list: () => Promise<Bookmark[]>;
  readonly add: (target: BookmarkTarget, name?: string) => Promise<string>;
  readonly remove: (id: string) => Promise<boolean>;
}

const defaultDeps: BookmarksBarDeps = {
  list: bookmarksService.listBookmarks,
  add: bookmarksService.addBookmark,
  remove: bookmarksService.removeBookmark,
};

export interface BookmarksBarProps {
  /** Текущая цель активной панели (для кнопки «добавить текущий путь»). */
  readonly currentTarget: BookmarkTarget;
  /** Переход к закладке (навигация активной панели). */
  readonly onOpen: (bookmark: Bookmark) => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: BookmarksBarDeps;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined (только презентация). */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Панель закладок: горизонтальный ряд чипов быстрого доступа к local- и
 * remote-путям. Клик по чипу — переход; «+» добавляет текущий путь; «×» на
 * чипе — удаление.
 */
export function BookmarksBar({
  currentTarget,
  onOpen,
  deps = defaultDeps,
}: BookmarksBarProps): JSX.Element {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    try {
      setBookmarks(await deps.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [deps]);

  // Одноразовая загрузка закладок при монтировании — синхронизация с внешним
  // хранилищем (backend), допустимое использование эффекта для data fetching.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    void reload();
  }, [reload]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const addCurrent = useCallback(async () => {
    setError(null);
    try {
      await deps.add(currentTarget);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [deps, currentTarget, reload]);

  const removeAt = useCallback(
    async (id: string) => {
      setError(null);
      try {
        await deps.remove(id);
        await reload();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [deps, reload],
  );

  return (
    <div className={styles.bar} data-testid="bookmarks-bar">
      <Tooltip label="Добавить текущий путь в закладки">
        <button
          type="button"
          className={styles.addButton}
          onClick={() => void addCurrent()}
          aria-label="Добавить текущий путь в закладки"
          data-testid="bookmark-add"
        >
          +
        </button>
      </Tooltip>
      {error !== null && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
      <ul className={styles.list}>
        {bookmarks.map((bookmark) => (
          <li
            key={bookmark.id}
            className={cx(styles.chip, bookmark.kind === "remote" && styles.chipRemote)}
            data-testid={`bookmark-${bookmark.id}`}
          >
            <button
              type="button"
              className={styles.chipOpen}
              onClick={() => onOpen(bookmark)}
              aria-label={`Открыть ${bookmark.path}`}
            >
              {bookmark.kind === "remote" && bookmark.alias !== undefined && (
                <span className={styles.chipAlias}>{bookmark.alias}:</span>
              )}
              {bookmark.name}
            </button>
            <Tooltip label={`Удалить закладку ${bookmark.name}`}>
              <button
                type="button"
                className={styles.chipRemove}
                onClick={() => void removeAt(bookmark.id)}
                aria-label={`Удалить закладку ${bookmark.name}`}
                data-testid={`bookmark-remove-${bookmark.id}`}
              >
                ×
              </button>
            </Tooltip>
          </li>
        ))}
      </ul>
    </div>
  );
}
