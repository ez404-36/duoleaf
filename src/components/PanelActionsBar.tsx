import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import type { PanelAction } from "@/lib/panelShortcuts";
import { formatCombo } from "@/lib/keymap";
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

/**
 * Шорткат действия из текущей раскладки (первая назначенная комбинация),
 * отформатированный для тултипа (`Ctrl+D`), либо `undefined` если действие не
 * привязано. Для back/forward возвращает `undefined` — у них нет шортката в
 * `DEFAULT_KEYMAP`, но API остаётся единым для всех кнопок тулбара.
 */
function useShortcut(action: PanelAction): string | undefined {
  const { keymap } = useSettings();
  const combos = keymap[action];
  return combos.length > 0 ? formatCombo(combos[0]!) : undefined;
}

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

/** Доп. пропы для тулбар-кнопки с action. */
interface ActionButtonProps {
  readonly action: PanelAction;
  readonly labelKey: Parameters<ReturnType<typeof useSettings>["t"]>[0];
  readonly testId: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly icon: JSX.Element;
}

/** Тулбар-кнопка с тултипом + бейджем шортката действия (из настроек). */
function ActionButton({ action, labelKey, testId, disabled, onClick, icon }: ActionButtonProps): JSX.Element {
  const { t } = useSettings();
  const shortcut = useShortcut(action);
  return (
    <Tooltip label={t(labelKey)} {...(shortcut !== undefined ? { shortcut } : {})}>
      <button
        type="button"
        className={styles.button}
        aria-label={t(labelKey)}
        data-testid={testId}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        {icon}
      </button>
    </Tooltip>
  );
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
      <ActionButton
        action="refresh"
        labelKey="actions.reload"
        testId="action-reload"
        disabled={false}
        onClick={onReload}
        icon={<ReloadIcon aria-hidden="true" />}
      />
      <ActionButton
        action="mkdir"
        labelKey="actions.mkdir"
        testId="action-mkdir"
        disabled={false}
        onClick={onMkdir}
        icon={<NewFolderIcon aria-hidden="true" />}
      />
      <ActionButton
        action="search"
        labelKey="actions.search"
        testId="action-search"
        disabled={false}
        onClick={onSearch}
        icon={<SearchIcon aria-hidden="true" />}
      />
      <ActionButton
        action="copy"
        labelKey="actions.copy"
        testId="action-copy"
        disabled={!hasTarget}
        onClick={onCopy}
        icon={<CopyIcon aria-hidden="true" />}
      />
      <ActionButton
        action="rename"
        labelKey="actions.rename"
        testId="action-rename"
        disabled={!hasTarget || !canModify}
        onClick={onRename}
        icon={<RenameIcon aria-hidden="true" />}
      />
      <ActionButton
        action="delete"
        labelKey="actions.delete"
        testId="action-delete"
        disabled={!hasTarget || !canModify}
        onClick={onDelete}
        icon={<TrashIcon aria-hidden="true" />}
      />
    </div>
  );
}
