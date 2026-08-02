import type { JSX } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { MultiRenameCaseMode, MultiRenameRule, RenamePair } from "@/lib/multiRename";
import { DEFAULT_MULTI_RENAME_RULE, buildRenamePlan, planSafeExecutionOrder } from "@/lib/multiRename";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import { Select } from "./Select";
import styles from "./MultiRenameDialog.module.css";

export type { RenamePair };

export interface MultiRenameDialogProps {
  /** Записи, участвующие в групповом переименовании (выделение/цель). */
  readonly entries: readonly FileEntry[];
  /**
   * Имена ВСЕХ записей директории (не только `entries`) — нужны для
   * обнаружения конфликта с файлами вне выделения, которые план иначе не
   * видит и рискует молча перезаписать (см. {@link buildRenamePlan}). Если не
   * задано — конфликты проверяются только внутри `entries`.
   */
  readonly siblingNames?: ReadonlySet<string>;
  /**
   * Выполняет переименования (только реально изменившиеся пары, уже в
   * безопасном порядке выполнения — см. {@link planSafeExecutionOrder}).
   * Ошибки по отдельным записям не должны прерывать остальные — вызывающий
   * копит их и возвращает как отклонённый промис только при полном сбое;
   * частичные ошибки репортятся отдельно (см. {@link DualPanelManager}).
   */
  readonly onRename: (pairs: readonly RenamePair[]) => Promise<void>;
  /** Закрытие диалога. */
  readonly onClose: () => void;
}

const CASE_MODES: readonly MultiRenameCaseMode[] = ["none", "upper", "lower"];

/**
 * Инструмент группового переименования (Multi-Rename Tool, в стиле Total
 * Commander): шаблон имени со счётчиком `[N]`/`[C]`, поиск/замена (литерал
 * или regex), регистр, live-превью «было → станет» с подсветкой конфликтов.
 * Кастомный overlay (не нативный `<dialog>`), как остальные диалоги проекта.
 */
export function MultiRenameDialog({
  entries,
  siblingNames,
  onRename,
  onClose,
}: MultiRenameDialogProps): JSX.Element {
  const { t } = useSettings();
  const [rule, setRule] = useState<MultiRenameRule>(DEFAULT_MULTI_RENAME_RULE);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const plan = useMemo(
    () => buildRenamePlan(entries, rule, siblingNames),
    [entries, rule, siblingNames],
  );
  const changedItems = useMemo(() => plan.items.filter((i) => i.from !== i.to), [plan.items]);
  const hasConflicts = plan.items.some((i) => i.conflict);
  const canRun = !plan.invalidRegex && !hasConflicts && changedItems.length > 0 && !busy;

  const patchRule = useCallback((patch: Partial<MultiRenameRule>) => {
    setRule((cur) => ({ ...cur, ...patch }));
  }, []);

  const run = useCallback(async () => {
    setErrors([]);
    setBusy(true);
    try {
      const pairs = changedItems.map((i) => ({ from: i.from, to: i.to }));
      // Цепочки/перестановки (a→b, b→a) должны выполняться в безопасном
      // порядке — backend rename() молча перезаписывает существующую цель
      // (см. planSafeExecutionOrder). Не является no-op даже для конфликтных
      // планов, поэтому применяется всегда, а не только при подозрении.
      await onRename(planSafeExecutionOrder(pairs));
      onClose();
    } catch (e) {
      // Отказ переименования (`permissionDenied`, `alreadyExists`) переводится
      // по коду, а не показывается дампом ОС в её локали.
      setErrors([fsErrorText(e, t)]);
    } finally {
      setBusy(false);
    }
  }, [onRename, changedItems, onClose, t]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("multiRename.title", { count: entries.length })}
        data-testid="multi-rename-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{t("multiRename.title", { count: entries.length })}</h2>

        <div className={styles.form}>
          <label className={styles.field}>
            <span className={styles.label}>{t("multiRename.findLabel")}</span>
            <input
              className={styles.input}
              type="text"
              value={rule.findText}
              data-testid="mrt-find"
              onChange={(e) => patchRule({ findText: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>{t("multiRename.replaceLabel")}</span>
            <input
              className={styles.input}
              type="text"
              value={rule.replaceText}
              data-testid="mrt-replace"
              onChange={(e) => patchRule({ replaceText: e.target.value })}
            />
          </label>

          <div className={styles.checkboxRow}>
            <input
              type="checkbox"
              id="mrt-regex"
              checked={rule.useRegex}
              data-testid="mrt-use-regex"
              onChange={(e) => patchRule({ useRegex: e.target.checked })}
            />
            <label htmlFor="mrt-regex">{t("multiRename.regexToggle")}</label>
          </div>
          <div className={styles.checkboxRow}>
            <input
              type="checkbox"
              id="mrt-case-sensitive"
              checked={rule.caseSensitive}
              data-testid="mrt-case-sensitive"
              onChange={(e) => patchRule({ caseSensitive: e.target.checked })}
            />
            <label htmlFor="mrt-case-sensitive">{t("multiRename.caseSensitiveToggle")}</label>
          </div>

          <label className={`${styles.field} ${styles.fieldWide}`}>
            <span className={styles.label}>{t("multiRename.namePatternLabel")}</span>
            <input
              className={styles.input}
              type="text"
              value={rule.namePattern}
              data-testid="mrt-name-pattern"
              onChange={(e) => patchRule({ namePattern: e.target.value })}
            />
          </label>

          <div className={`${styles.field} ${styles.fieldWide} ${styles.counterRow}`}>
            <label className={styles.field}>
              <span className={styles.label}>{t("multiRename.counterStart")}</span>
              <input
                className={`${styles.input} ${styles.numberInput}`}
                type="number"
                value={rule.counterStart}
                data-testid="mrt-counter-start"
                onChange={(e) => patchRule({ counterStart: Number(e.target.value) || 0 })}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{t("multiRename.counterStep")}</span>
              <input
                className={`${styles.input} ${styles.numberInput}`}
                type="number"
                value={rule.counterStep}
                data-testid="mrt-counter-step"
                onChange={(e) => patchRule({ counterStep: Number(e.target.value) || 0 })}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{t("multiRename.counterDigits")}</span>
              <input
                className={`${styles.input} ${styles.numberInput}`}
                type="number"
                min={1}
                value={rule.counterDigits}
                data-testid="mrt-counter-digits"
                onChange={(e) => patchRule({ counterDigits: Math.max(1, Number(e.target.value) || 1) })}
              />
            </label>
          </div>

          <label className={styles.field}>
            <span className={styles.label}>{t("multiRename.caseModeLabel")}</span>
            <Select
              value={rule.caseMode}
              options={CASE_MODES.map((mode) => ({
                value: mode,
                label: t(`multiRename.caseMode.${mode}`),
              }))}
              onChange={(next) => patchRule({ caseMode: next })}
              ariaLabel={t("multiRename.caseModeLabel")}
              testId="mrt-case-mode"
            />
          </label>
          <div className={styles.checkboxRow}>
            <input
              type="checkbox"
              id="mrt-apply-ext"
              checked={rule.applyToExtension}
              data-testid="mrt-apply-extension"
              onChange={(e) => patchRule({ applyToExtension: e.target.checked })}
            />
            <label htmlFor="mrt-apply-ext">{t("multiRename.applyToExtension")}</label>
          </div>
        </div>

        {plan.invalidRegex && (
          <p className={styles.error} role="alert" data-testid="mrt-invalid-regex">
            {t("multiRename.invalidRegex")}
          </p>
        )}

        {errors.map((message) => (
          <p key={message} className={styles.error} role="alert">
            {message}
          </p>
        ))}

        <div className={styles.previewWrap} data-testid="mrt-preview">
          <table className={styles.previewTable}>
            <thead>
              <tr>
                <th>{t("multiRename.previewFrom")}</th>
                <th>{t("multiRename.previewTo")}</th>
              </tr>
            </thead>
            <tbody>
              {plan.items.map((item) => (
                <tr
                  key={item.entry.name}
                  className={item.conflict ? `${styles.previewRow} ${styles.conflict}` : styles.previewRow}
                  data-testid={
                    item.conflict ? `mrt-conflict-${item.entry.name}` : `mrt-row-${item.entry.name}`
                  }
                  title={item.conflict ? t("multiRename.conflict", { name: item.to }) : undefined}
                >
                  <td>{item.from}</td>
                  <td>{item.to}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            disabled={busy}
            onClick={onClose}
            data-testid="mrt-close"
          >
            {t("action.cancel")}
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled={!canRun}
            onClick={() => void run()}
            data-testid="mrt-run"
          >
            {t("multiRename.run")}
          </button>
        </div>
      </div>
    </div>
  );
}
