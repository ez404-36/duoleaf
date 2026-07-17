import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { AttrChange } from "@/types/attrs";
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

export interface PropertiesDialogProps {
  /** Запись, чьи свойства редактируются. */
  readonly entry: FileEntry;
  /** Полный путь (в заголовке). */
  readonly path: string;
  /** Цель симлинка (если запись — симлинк), уже загруженная. */
  readonly symlinkTarget?: string | null;
  /** Применить изменения (только изменённые поля). */
  readonly onApply: (change: AttrChange) => Promise<void>;
  /** Закрыть диалог. */
  readonly onClose: () => void;
}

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
  path,
  symlinkTarget,
  onApply,
  onClose,
}: PropertiesDialogProps): JSX.Element {
  const { locale } = useSettings();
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

  const ownershipAvailable = entry.uid !== null || entry.gid !== null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
      // Ожидаемая ошибка (напр. chown Permission denied) — показываем как предупреждение.
      setError(e instanceof Error ? e.message : String(e));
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
