import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { AttrChange } from "@/types/attrs";
import type { PanelSource } from "@/types/panel";
import type { DirSizeDoneEvent, DirSizeProgressEvent } from "@/types/dirSize";
import type { DirSizeHandle, DirSizeHandlers } from "@/services/dirSize";
import { startDirSize as defaultStartDirSize } from "@/services/dirSize";
import type { ModeMatrix, Perm, Role } from "@/lib/mode";
import {
  formatModeOctal,
  matrixToMode,
  modeToMatrix,
  parseModeOctal,
  PERMS,
  ROLES,
  toggleBit,
} from "@/lib/mode";
import { formatDateTimeFull } from "@/lib/dateTime";
import { formatSize } from "@/lib/fileSort";
import { pluralRu } from "@/lib/pluralRu";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";
import type { Translate } from "@/lib/fsErrorText";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import styles from "./PropertiesDialog.module.css";

function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

const ROLE_LABEL: Record<Role, string> = {
  owner: "Владелец",
  group: "Группа",
  other: "Остальные",
};
/** Человекочитаемые названия прав (не "r"/"w"/"x") — заголовки матрицы и aria-label. */
const PERM_LABEL: Record<Perm, string> = {
  read: "Чтение",
  write: "Запись",
  execute: "Выполнение",
};

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface PropertiesDialogDeps {
  readonly startDirSize: (
    source: PanelSource,
    path: string,
    handlers: DirSizeHandlers,
  ) => Promise<DirSizeHandle>;
}

const defaultDeps: PropertiesDialogDeps = { startDirSize: defaultStartDirSize };

export interface PropertiesDialogProps {
  /** Запись, чьи свойства редактируются. */
  readonly entry: FileEntry;
  /** Источник записи (для фонового подсчёта размера директории). */
  readonly source: PanelSource;
  /** Полный путь (в заголовке). */
  readonly path: string;
  /** Цель симлинка (если запись — симлинк), уже загруженная. */
  readonly symlinkTarget?: string | null;
  /** Применить изменения (только изменённые поля). */
  readonly onApply: (change: AttrChange) => Promise<void>;
  /** Закрыть диалог. */
  readonly onClose: () => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: PropertiesDialogDeps;
}

/**
 * Состояние фонового подсчёта размера директории.
 *
 * Ошибка хранится как {@link FsError} (код + params), а не как готовая строка:
 * перевод должен следовать смене локали, а не фиксироваться на момент сбоя —
 * иначе `t` пришлось бы добавлять в зависимости эффекта запуска подсчёта, и
 * смена языка перезапускала бы обход дерева.
 */
type DirSizeState =
  | { readonly status: "counting"; readonly bytes: number; readonly entries: number }
  | { readonly status: "done"; readonly done: DirSizeDoneEvent }
  | { readonly status: "error"; readonly error: FsError };

/** Опциональное число из строки; пустая строка → undefined; иначе валидное >=0. */
function parseOptionalNumber(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") {
    return undefined; // не менять
  }
  if (!/^\d+$/.test(trimmed)) {
    return null; // некорректно
  }
  return Number(trimmed);
}

export function PropertiesDialog({
  entry,
  source,
  path,
  symlinkTarget,
  onApply,
  onClose,
  deps = defaultDeps,
}: PropertiesDialogProps): JSX.Element {
  const { locale, t } = useSettings();
  // mode доступен только если известны права (на Windows-local — null).
  const modeAvailable = entry.permissions !== null;
  const initialMode = entry.permissions ?? 0;

  const [matrix, setMatrix] = useState<ModeMatrix>(() => modeToMatrix(initialMode));
  const [octal, setOctal] = useState(() => formatModeOctal(initialMode));
  const [octalValid, setOctalValid] = useState(true);
  const [uid, setUid] = useState(entry.uid === null ? "" : String(entry.uid));
  const [gid, setGid] = useState(entry.gid === null ? "" : String(entry.gid));
  const [mtime, setMtime] = useState(entry.mtime === null ? "" : String(entry.mtime));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isDirectory = entry.kind === "directory";
  const [dirSize, setDirSize] = useState<DirSizeState | null>(() =>
    isDirectory ? { status: "counting", bytes: 0, entries: 0 } : null,
  );
  const dirSizeHandleRef = useRef<DirSizeHandle | null>(null);

  const ownershipAvailable = entry.uid !== null || entry.gid !== null;
  // MTP не переносит POSIX-модель: эти блоки вводили бы пользователя в
  // заблуждение, вместо «деградированных» полей ввода их нужно скрывать.
  const posixAvailable = source.kind !== "mtp";

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Фоновый подсчёт размера папки: запускается при монтировании для
  // директорий (не блокирует остальной рендер диалога), отменяется при
  // размонтировании (закрытие диалога) — как в SearchDialog/handleRef.
  useEffect(() => {
    if (!isDirectory) {
      return;
    }
    let cancelled = false;

    const onProgress = (progress: DirSizeProgressEvent): void => {
      if (!cancelled) {
        setDirSize({ status: "counting", bytes: progress.bytes, entries: progress.entries });
      }
    };
    const onDone = (done: DirSizeDoneEvent): void => {
      if (!cancelled) {
        setDirSize({ status: "done", done });
      }
      dirSizeHandleRef.current = null;
    };

    deps
      .startDirSize(source, path, { onProgress, onDone })
      .then((handle) => {
        if (cancelled) {
          void handle.cancel();
        } else {
          dirSizeHandleRef.current = handle;
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          // Отказ обхода (`permissionDenied` на системных каталогах) хранится
          // структурно и переводится при рендере — не дампом ОС в её локали.
          setDirSize({ status: "error", error: toFsError(e) });
        }
      });

    return () => {
      cancelled = true;
      if (dirSizeHandleRef.current) {
        void dirSizeHandleRef.current.cancel();
        dirSizeHandleRef.current = null;
      }
    };
  }, [isDirectory, deps, source, path]);

  const onToggle = (role: Role, perm: Perm): void => {
    const next = toggleBit(matrix, role, perm);
    setMatrix(next);
    setOctal(formatModeOctal(matrixToMode(next)));
    setOctalValid(true);
  };

  const onOctalChange = (value: string): void => {
    setOctal(value);
    const parsed = parseModeOctal(value);
    if (parsed === null) {
      setOctalValid(false);
    } else {
      setOctalValid(true);
      setMatrix(modeToMatrix(parsed));
    }
  };

  const uidParsed = parseOptionalNumber(uid);
  const gidParsed = parseOptionalNumber(gid);
  const mtimeParsed = parseOptionalNumber(mtime);
  const inputsValid =
    octalValid && uidParsed !== null && gidParsed !== null && mtimeParsed !== null;

  const change = useMemo((): AttrChange => {
    const result: {
      mode?: number;
      uid?: number;
      gid?: number;
      mtime?: number;
    } = {};
    if (modeAvailable) {
      const newMode = matrixToMode(matrix);
      if (newMode !== (entry.permissions ?? 0)) {
        result.mode = newMode;
      }
    }
    if (uidParsed !== undefined && uidParsed !== null && uidParsed !== entry.uid) {
      result.uid = uidParsed;
    }
    if (gidParsed !== undefined && gidParsed !== null && gidParsed !== entry.gid) {
      result.gid = gidParsed;
    }
    if (mtimeParsed !== undefined && mtimeParsed !== null && mtimeParsed !== entry.mtime) {
      result.mtime = mtimeParsed;
    }
    return result;
  }, [modeAvailable, matrix, entry, uidParsed, gidParsed, mtimeParsed]);

  const hasChanges =
    change.mode !== undefined ||
    change.uid !== undefined ||
    change.gid !== undefined ||
    change.mtime !== undefined;

  const apply = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onApply(change);
      onClose();
    } catch (e) {
      // Ожидаемая ошибка (напр. chown Permission denied) — показываем как
      // предупреждение, переведённое по коду, а не дампом ОС в её локали.
      setError(fsErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={`Свойства ${entry.name}`}
        data-testid="properties-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{path}</h2>

        {error !== null && (
          <div className={styles.error} role="alert">
            {error}
          </div>
        )}

        {isDirectory && (
          <div className={styles.section}>
            <p className={styles.sectionTitle}>Размер</p>
            <DirSizeDisplay state={dirSize} t={t} />
          </div>
        )}

        {posixAvailable && (
          <div className={styles.section}>
            <p className={styles.sectionTitle}>Права (mode)</p>
          {modeAvailable ? (
            <>
              <div className={styles.matrix}>
                <span />
                {PERMS.map((perm) => (
                  <span key={perm} className={styles.matrixHead}>
                    {PERM_LABEL[perm]}
                  </span>
                ))}
                {ROLES.map((role) => (
                  <RoleRow key={role} role={role} matrix={matrix} onToggle={onToggle} />
                ))}
              </div>
              <div className={styles.octalRow}>
                <span className={styles.label}>Восьмерично</span>
                <input
                  className={cx(styles.input, !octalValid && styles.inputInvalid)}
                  data-testid="octal-input"
                  value={octal}
                  onChange={(e) => onOctalChange(e.target.value)}
                  aria-invalid={!octalValid}
                  aria-label="mode восьмерично"
                />
              </div>
            </>
          ) : (
            <p className={styles.degraded} data-testid="mode-degraded">
              Права недоступны для этого источника (Windows-локальная ФС).
            </p>
          )}
          </div>
        )}

        {posixAvailable && (
          <div className={styles.section}>
            <p className={styles.sectionTitle}>Владелец</p>
          {ownershipAvailable ? (
            <>
              <div className={styles.field}>
                <span className={styles.label}>uid</span>
                <input
                  className={cx(styles.input, uidParsed === null && styles.inputInvalid)}
                  data-testid="uid-input"
                  value={uid}
                  onChange={(e) => setUid(e.target.value)}
                  aria-label="uid"
                />
              </div>
              <div className={styles.field}>
                <span className={styles.label}>gid</span>
                <input
                  className={cx(styles.input, gidParsed === null && styles.inputInvalid)}
                  data-testid="gid-input"
                  value={gid}
                  onChange={(e) => setGid(e.target.value)}
                  aria-label="gid"
                />
              </div>
            </>
          ) : (
            <p className={styles.degraded} data-testid="owner-degraded">
              uid/gid недоступны для этого источника.
            </p>
          )}
          </div>
        )}

        <div className={styles.section}>
          <p className={styles.sectionTitle}>Время</p>
          <div className={styles.field}>
            <span className={styles.label}>Создан</span>
            <span className={styles.readonlyValue} data-testid="birthtime-display">
              {entry.birthtime !== null ? formatDateTimeFull(entry.birthtime, locale) : "—"}
            </span>
          </div>
          <div className={styles.field}>
            <span className={styles.label}>Изменён</span>
            <span className={styles.readonlyValue} data-testid="mtime-display">
              {mtimeParsed !== null && mtimeParsed !== undefined
                ? formatDateTimeFull(mtimeParsed, locale)
                : "—"}
            </span>
          </div>
          <div className={styles.field}>
            <span className={styles.label}>mtime</span>
            <input
              className={cx(styles.input, mtimeParsed === null && styles.inputInvalid)}
              data-testid="mtime-input"
              value={mtime}
              onChange={(e) => setMtime(e.target.value)}
              aria-label="mtime (unix, секунды)"
            />
          </div>
        </div>

        {entry.kind === "symlink" && (
          <div className={styles.section}>
            <p className={styles.sectionTitle}>Симлинк</p>
            <span className={styles.symlink} data-testid="symlink-target">
              → {symlinkTarget ?? "…"}
            </span>
          </div>
        )}

        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={cx(styles.button, styles.primary)}
            data-testid="apply-button"
            disabled={busy || !inputsValid || !hasChanges}
            onClick={() => void apply()}
          >
            Применить
          </button>
        </div>
      </div>
    </div>
  );
}

interface RoleRowProps {
  readonly role: Role;
  readonly matrix: ModeMatrix;
  readonly onToggle: (role: Role, perm: Perm) => void;
}

function RoleRow({ role, matrix, onToggle }: RoleRowProps): JSX.Element {
  return (
    <>
      <span className={styles.matrixRole}>{ROLE_LABEL[role]}</span>
      {PERMS.map((perm) => (
        <span key={perm} className={styles.cell}>
          <input
            type="checkbox"
            data-testid={`perm-${role}-${perm}`}
            checked={matrix[role][perm]}
            onChange={() => onToggle(role, perm)}
            aria-label={`${ROLE_LABEL[role]} ${PERM_LABEL[perm]}`}
          />
        </span>
      ))}
    </>
  );
}

interface DirSizeDisplayProps {
  readonly state: DirSizeState | null;
  /** Функция перевода — ошибка переводится при рендере, а не при сбое. */
  readonly t: Translate;
}

/**
 * Отображение фонового подсчёта размера папки: спиннер-лоадер + счётчик
 * объектов пока идёт подсчёт (`PROGRESS_STEP` промежуточных обновлений от
 * backend), итоговый размер по завершении, ошибка запуска — предупреждением.
 * Ошибки листинга отдельных поддиректорий (`done.errors`, напр. Permission
 * denied) не считаются крахом — показываются припиской к итогу.
 */
function DirSizeDisplay({ state, t }: DirSizeDisplayProps): JSX.Element | null {
  if (state === null) {
    return null;
  }
  if (state.status === "error") {
    return (
      <p className={styles.degraded} data-testid="dir-size-error">
        Не удалось посчитать размер: {fsErrorText(state.error, t)}
      </p>
    );
  }
  if (state.status === "counting") {
    return (
      <div className={styles.dirSizeRow} data-testid="dir-size-counting">
        <span
          className={styles.spinner}
          role="img"
          aria-label="Подсчёт размера…"
          data-testid="dir-size-spinner"
        />
        <span className={styles.readonlyValue}>
          Подсчитывается… {formatSize(state.bytes, false)}, {state.entries}{" "}
          {pluralRu(state.entries, { one: "объект", few: "объекта", many: "объектов" })}
        </span>
      </div>
    );
  }
  const { done } = state;
  return (
    <div data-testid="dir-size-done">
      <span className={styles.readonlyValue}>
        {formatSize(done.bytes, false)}, {done.entries}{" "}
        {pluralRu(done.entries, { one: "объект", few: "объекта", many: "объектов" })}
      </span>
      {done.errors.length > 0 && (
        <p className={styles.degraded} data-testid="dir-size-errors">
          Не удалось прочитать {done.errors.length}{" "}
          {pluralRu(done.errors.length, {
            one: "директорию",
            few: "директории",
            many: "директорий",
          })}
        </p>
      )}
    </div>
  );
}
