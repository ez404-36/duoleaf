import type { JSX } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import styles from "./FileEditor.module.css";

export interface FileEditorProps {
  /** Имя редактируемого файла (в заголовке). */
  readonly name: string;
  /** Исходное содержимое файла (базовая линия для флага «изменено»). */
  readonly initialText: string;
  /** Сохранение содержимого (Ctrl+S / кнопка). Может отклониться — тогда ошибка. */
  readonly onSave: (text: string) => Promise<void>;
  /** Закрытие редактора (после гарда несохранённых изменений). */
  readonly onClose: () => void;
  /**
   * Спрашивает при несохранённых изменениях «Сохранить перед закрытием?».
   * Возвращает решение пользователя:
   * - `"save"` — сохранить и закрыть,
   * - `"discard"` — закрыть без сохранения,
   * - `"cancel"` — остаться в редакторе (Escape/оверлей на диалоге).
   * Инъекция позволяет переиспользовать кастомный `ConfirmDialog` менеджера и
   * тестировать компонент без него.
   */
  readonly confirmClose: () => Promise<"save" | "discard" | "cancel">;
}

/**
 * Редактор F4 (local text): моноширинный `<textarea>` с сохранением по Ctrl+S и
 * обязательным гардом несохранённых изменений при закрытии. Кастомный overlay
 * (не нативный `<dialog>`), как {@link FileViewer}. Только текстовые файлы —
 * бинарные/большие/изображения открываются read-only во `FileViewer` (решение
 * менеджера, сюда не попадают).
 */
export function FileEditor({
  name,
  initialText,
  onSave,
  onClose,
  confirmClose,
}: FileEditorProps): JSX.Element {
  const { t } = useSettings();
  const [draft, setDraft] = useState(initialText);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const dirty = draft !== initialText;

  // Фокус на текстовом поле при монтировании (правка начинается сразу).
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  // Сохраняет содержимое. Возвращает `true` при успехе, `false` при ошибке
  // (ошибка показывается inline). Результат нужен, чтобы гард закрытия не закрыл
  // редактор, если сохранение по «Да» провалилось.
  const save = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      return true;
    } catch (e) {
      // Отказ записи (`permissionDenied`, `notFound`) переводится по коду, а
      // не показывается дампом ОС в её локали.
      setError(fsErrorText(e, t));
      return false;
    } finally {
      setSaving(false);
    }
  }, [onSave, draft, t]);

  // Закрытие с гардом: при несохранённых изменениях спрашиваем «Сохранить перед
  // закрытием?». «Да» — сохранить и (при успехе) закрыть; «Нет» — закрыть без
  // сохранения; «Отмена» (Escape/оверлей на диалоге) — остаться в редакторе.
  const requestClose = useCallback(async () => {
    if (!dirty) {
      onClose();
      return;
    }
    const decision = await confirmClose();
    if (decision === "cancel") {
      return;
    }
    if (decision === "save") {
      const ok = await save();
      if (!ok) {
        return; // ошибка сохранения — остаёмся, чтобы не потерять правки
      }
    }
    onClose();
  }, [dirty, onClose, confirmClose, save]);

  // Ctrl+S сохраняет; Escape закрывает через гард. Хендлер на самом диалоге
  // (фокус внутри textarea) — не документный, чтобы не конфликтовать с панелью.
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        void save();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        void requestClose();
      }
    },
    [save, requestClose],
  );

  return (
    <div className={styles.overlay} role="presentation" onClick={() => void requestClose()}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("editor.title", { name })}
        data-testid="file-editor"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <span className={styles.name}>
            {name}
            {dirty && (
              <span className={styles.dirtyMark} data-testid="editor-dirty" aria-hidden="true">
                {" •"}
              </span>
            )}
          </span>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.save}
              data-testid="editor-save"
              disabled={saving || !dirty}
              onClick={() => void save()}
            >
              {t("editor.save")}
            </button>
            <button
              type="button"
              className={styles.close}
              data-testid="editor-close"
              onClick={() => void requestClose()}
            >
              {t("editor.close")}
            </button>
          </div>
        </header>
        {error !== null && (
          <div className={styles.error} role="alert" data-testid="editor-error">
            {t("editor.saveError", { message: error })}
          </div>
        )}
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          data-testid="editor-textarea"
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={t("editor.title", { name })}
        />
      </div>
    </div>
  );
}
