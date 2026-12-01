import type { JSX } from "react";
import { useEffect } from "react";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import styles from "./DropActionDialog.module.css";

/** Действие, выбранное пользователем для drop-передачи. */
export type DropAction = "copy" | "move" | "link";

/** Быстрые клавиши выбора по физическим кодам (независимо от раскладки). */
const KEY_ACTIONS: Record<string, DropAction> = {
  KeyC: "copy",
  KeyM: "move",
  KeyL: "link",
};

export interface DropActionDialogProps {
  /** Число перетаскиваемых файлов. */
  readonly filesCount: number;
  /** Число перетаскиваемых папок. */
  readonly foldersCount: number;
  /** Целевая директория (путь). */
  readonly targetDir: string;
  /** Целевая директория (путь). */
  /** Доступна ли опция «Создать ссылку» (та же ФС, локальные источник и цель). */
  readonly linkAvailable: boolean;
  /** Выбор действия. */
  readonly onChoose: (action: DropAction) => void;
  /** Отмена/закрытие (Escape, оверлей, «Отмена»). */
  readonly onCancel: () => void;
}

/**
 * Модал выбора действия после отпускания файлов при перетаскивании
 * (модификаторы клавиатуры в drag-событиях WebKitGTK ненадёжны, поэтому
 * действие спрашивается явно). Кнопки: Копировать / Переместить /
 * Создать ссылку (опционально) + Отмена. Escape/оверлей — отмена,
 * C/M/L — быстрый выбор.
 */
/** Формы слова «файл»/«папка» по категориям CLDR (i18n-ключи). */
const FILE_KEYS: Record<Intl.LDMLPluralRule, MessageKey> = {
  zero: "dnd.fileOther",
  one: "dnd.fileOne",
  two: "dnd.fileOther",
  few: "dnd.fileFew",
  many: "dnd.fileMany",
  other: "dnd.fileOther",
};
const FOLDER_KEYS: Record<Intl.LDMLPluralRule, MessageKey> = {
  zero: "dnd.folderOther",
  one: "dnd.folderOne",
  two: "dnd.folderOther",
  few: "dnd.folderFew",
  many: "dnd.folderMany",
  other: "dnd.folderOther",
};

/** «N файлов, M папок» с локализованными формами слов. */
function buildBody(
  t: (key: MessageKey) => string,
  locale: Intl.LocalesArgument,
  files: number,
  folders: number,
): string {
  const rules = new Intl.PluralRules(typeof locale === "string" ? locale : undefined);
  const filesWord = t(FILE_KEYS[rules.select(files)]);
  const foldersWord = t(FOLDER_KEYS[rules.select(folders)]);
  return `Выберите вариант действия (${files} ${filesWord}, ${folders} ${foldersWord})`;
}

export function DropActionDialog({
  filesCount,
  foldersCount,
  targetDir,
  linkAvailable,
  onChoose,
  onCancel,
}: DropActionDialogProps): JSX.Element {
  const { t, locale } = useSettings();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      const action = KEY_ACTIONS[e.code];
      if (action !== undefined) {
        e.preventDefault();
        onChoose(action);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onChoose]);

  return (
    <Dialog
      role="dialog"
      ariaLabel={t("dnd.title")}
      title={t("dnd.title")}
      width="sm"
      testId="drop-action-dialog"
      showCloseButton
      closeButtonLabel={t("dialog.close")}
      onClose={onCancel}
      footer={
        <div className={styles.actions}>
          <Button size="sm" testId="drop-action-copy" onClick={() => onChoose("copy")}>
            {t("dnd.copy")}
          </Button>
          <Button size="sm" testId="drop-action-move" onClick={() => onChoose("move")}>
            {t("dnd.move")}
          </Button>
          {linkAvailable && (
            <Button size="sm" testId="drop-action-link" onClick={() => onChoose("link")}>
              {t("dnd.link")}
            </Button>
          )}
        </div>
      }
    >
      <p data-testid="drop-action-body">
        {buildBody(t, locale, filesCount, foldersCount)}
      </p>
      <p className={styles.targetDir} data-testid="drop-action-target">
        {t("dnd.targetDirPrefix")}{" "}
        <strong className={styles.targetDirPath}>{targetDir}</strong>
      </p>
    </Dialog>
  );
}

