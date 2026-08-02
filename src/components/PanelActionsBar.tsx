import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import ArrowLeftIcon from "@/assets/icons/arrow-left.svg?react";
import ArrowRightIcon from "@/assets/icons/arrow-right.svg?react";
import ReloadIcon from "@/assets/icons/reload.svg?react";
import NewFolderIcon from "@/assets/icons/new-folder.svg?react";
import CopyIcon from "@/assets/icons/copy.svg?react";
import RenameIcon from "@/assets/icons/rename.svg?react";
import TrashIcon from "@/assets/icons/trash.svg?react";
import SearchIcon from "@/assets/icons/search.svg?react";
import { Tooltip } from "./Tooltip";
import styles from "./PanelActionsBar.module.css";

/** Действия тулбара панели (уже привязаны к своей стороне в менеджере). */
export interface PanelActions {
  /** Переход в предыдущую директорию из истории навигации этой панели. */
  readonly onBack: () => void;
  /** Переход вперёд (после `onBack`) в истории навигации этой панели. */
  readonly onForward: () => void;
  /** Есть ли директория для перехода назад — гейт кнопки «Назад». */
  readonly canGoBack: boolean;
  /** Есть ли директория для перехода вперёд — гейт кнопки «Вперёд». */
  readonly canGoForward: boolean;
  /** Перечитать листинг текущей директории этой панели. */
  readonly onReload: () => void;
  /** Создать новую папку в этой панели. */
  readonly onMkdir: () => void;
  /** Копировать цель этой панели в соседнюю. */
  readonly onCopy: () => void;
  /** Переименовать цель этой панели. */
  readonly onRename: () => void;
  /** Удалить цель этой панели безвозвратно. */
  readonly onDelete: () => void;
  /** Открыть диалог поиска с корнем — текущей директорией этой панели. */
  readonly onSearch: () => void;
  /** Есть ли цель (выделение/курсор) — гейт для copy/rename/delete. */
  readonly hasTarget: boolean;
  /**
   * Разрешают ли права ФС изменять **все** текущие цели: удаление и
   * переименование требуют write на родительскую директорию (плюс корректную
   * sticky-bit семантику). `false` дизейблит rename/delete дополнительно к
   * `hasTarget`; copy этим не гейтится — он не пишет в исходную директорию.
   *
   * Для remote-источников и не-Unix ФС всегда `true` (гейтить нечем —
   * см. `lib/writeAccess`).
   */
  readonly canModify: boolean;
}

export interface PanelActionsBarProps {
  readonly actions: PanelActions;
}

/**
 * Тулбар функциональных кнопок панели: назад / вперёд (история навигации) /
 * новая папка / копировать / переименовать / удалить. По одному на каждую
 * панель — действует «из этой панели». Кнопка «Переместить» не дублируется
 * тулбаром (совпадает по назначению с «Копировать» на уровне UI — перемещение
 * доступно через F6/контекстное меню); back/forward и copy/rename/delete
 * отключены без соответствующей истории/цели, а rename/delete — дополнительно
 * без права записи в родительскую директорию (`canModify`). Иконки — SVG-файлы
 * (`currentColor`), тексты — i18n. Каждая кнопка снабжена кастомным тултипом
 * ({@link Tooltip}) с тем же текстом, что и `aria-label` (нативный `title`
 * запрещён UI-конвенциями).
 */
export function PanelActionsBar({ actions }: PanelActionsBarProps): JSX.Element {
  const { t } = useSettings();
  const {
    onBack,
    onForward,
    canGoBack,
    canGoForward,
    onReload,
    onMkdir,
    onCopy,
    onRename,
    onDelete,
    onSearch,
    hasTarget,
    canModify,
  } = actions;

  return (
    <div className={styles.bar} data-testid="panel-actions">
      <Tooltip label={t("actions.back")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.back")}
          data-testid="action-back"
          disabled={!canGoBack}
          onClick={(e) => {
            e.stopPropagation();
            onBack();
          }}
        >
          <ArrowLeftIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.forward")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.forward")}
          data-testid="action-forward"
          disabled={!canGoForward}
          onClick={(e) => {
            e.stopPropagation();
            onForward();
          }}
        >
          <ArrowRightIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.reload")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.reload")}
          data-testid="action-reload"
          onClick={(e) => {
            e.stopPropagation();
            onReload();
          }}
        >
          <ReloadIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.mkdir")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.mkdir")}
          data-testid="action-mkdir"
          onClick={(e) => {
            e.stopPropagation();
            onMkdir();
          }}
        >
          <NewFolderIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.search")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.search")}
          data-testid="action-search"
          onClick={(e) => {
            e.stopPropagation();
            onSearch();
          }}
        >
          <SearchIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.copy")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.copy")}
          data-testid="action-copy"
          disabled={!hasTarget}
          onClick={(e) => {
            e.stopPropagation();
            onCopy();
          }}
        >
          <CopyIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.rename")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.rename")}
          data-testid="action-rename"
          disabled={!hasTarget || !canModify}
          onClick={(e) => {
            e.stopPropagation();
            onRename();
          }}
        >
          <RenameIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.delete")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.delete")}
          data-testid="action-delete"
          disabled={!hasTarget || !canModify}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <TrashIcon aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  );
}
