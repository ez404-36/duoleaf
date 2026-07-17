import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import * as bookmarksService from "@/services/bookmarks";
import { useSettings } from "@/settings/useSettings";
import { useToast } from "@/toast/useToast";
import BookmarkAddIcon from "@/assets/icons/bookmark-add.svg?react";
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
 * remote-путям. Клик по чипу — переход; кнопка с иконкой закладки добавляет
 * текущий путь; «×» на чипе — удаление.
 *
 * Добавление идемпотентно на уровне backend (`BookmarkStore::add` не создаёт
 * дубликат для уже сохранённой цели, а возвращает id существующей записи) —
 * повторный клик по уже добавленному пути не создаёт вторую закладку. Без
 * явной обратной связи это выглядело как «кнопка не работает» при повторном
 * клике (новый чип не появляется). Поэтому здесь id из ответа `add` сверяется
 * со списком записей, снятым *до* добавления: если запись с таким id уже там
 * была — показывается toast «уже в закладках» вместо молчаливого no-op.
 */
export function BookmarksBar({
  currentTarget,
  onOpen,
  deps = defaultDeps,
}: BookmarksBarProps): JSX.Element {
  const { t } = useSettings();
  const { show } = useToast();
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
      const id = await deps.add(currentTarget);
      // Backend идемпотентен: `add` для уже сохранённой цели возвращает id
      // существующей записи вместо создания дубликата. Совпадение с id из
      // *текущего* списка (снятого до вызова add) — сигнал дубликата.
      const existing = bookmarks.find((b) => b.id === id);
      if (existing !== undefined) {
        show(t("bookmarks.addDuplicate", { name: existing.name }), { variant: "info" });
        return;
      }
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [deps, currentTarget, reload, bookmarks, show, t]);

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
      <Tooltip label={t("bookmarks.add")}>
        <button
          type="button"
          className={styles.addButton}
          onClick={() => void addCurrent()}
          aria-label={t("bookmarks.add")}
          data-testid="bookmark-add"
        >
          <BookmarkAddIcon aria-hidden="true" />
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
              aria-label={t("bookmarks.open", { path: bookmark.path })}
            >
              {bookmark.kind === "remote" && bookmark.alias !== undefined && (
                <span className={styles.chipAlias}>{bookmark.alias}:</span>
              )}
              {bookmark.name}
            </button>
            <Tooltip label={t("bookmarks.remove", { name: bookmark.name })}>
              <button
                type="button"
                className={styles.chipRemove}
                onClick={() => void removeAt(bookmark.id)}
                aria-label={t("bookmarks.remove", { name: bookmark.name })}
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
