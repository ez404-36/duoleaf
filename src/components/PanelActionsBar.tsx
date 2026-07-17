import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import NewFolderIcon from "@/assets/icons/new-folder.svg?react";
import CopyIcon from "@/assets/icons/copy.svg?react";
import MoveIcon from "@/assets/icons/move.svg?react";
import RenameIcon from "@/assets/icons/rename.svg?react";
import TrashIcon from "@/assets/icons/trash.svg?react";
import { Tooltip } from "./Tooltip";
import styles from "./PanelActionsBar.module.css";

/** Действия тулбара панели (уже привязаны к своей стороне в менеджере). */
export interface PanelActions {
  /** Создать новую папку в этой панели. */
  readonly onMkdir: () => void;
  /** Копировать цель этой панели в соседнюю. */
  readonly onCopy: () => void;
  /** Переместить цель этой панели в соседнюю. */
  readonly onMove: () => void;
  /** Переименовать цель этой панели. */
  readonly onRename: () => void;
  /** Удалить цель этой панели безвозвратно. */
  readonly onDelete: () => void;
  /** Есть ли цель (выделение/курсор) — гейт для copy/move/rename/delete. */
  readonly hasTarget: boolean;
}

export interface PanelActionsBarProps {
  readonly actions: PanelActions;
}

/**
 * Тулбар функциональных кнопок панели: новая папка / копировать / переместить /
 * удалить. По одному на каждую панель — действует «из этой панели». Copy/move/
 * delete отключены без цели. Иконки — SVG-файлы (`currentColor`), тексты — i18n.
 * Каждая кнопка снабжена кастомным тултипом ({@link Tooltip}) с тем же текстом,
 * что и `aria-label` (нативный `title` запрещён UI-конвенциями).
 */
export function PanelActionsBar({ actions }: PanelActionsBarProps): JSX.Element {
  const { t } = useSettings();
  const { onMkdir, onCopy, onMove, onRename, onDelete, hasTarget } = actions;

  return (
    <div className={styles.bar} data-testid="panel-actions">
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
      <Tooltip label={t("actions.move")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.move")}
          data-testid="action-move"
          disabled={!hasTarget}
          onClick={(e) => {
            e.stopPropagation();
            onMove();
          }}
        >
          <MoveIcon aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("actions.rename")}>
        <button
          type="button"
          className={styles.button}
          aria-label={t("actions.rename")}
          data-testid="action-rename"
          disabled={!hasTarget}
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
          disabled={!hasTarget}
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
