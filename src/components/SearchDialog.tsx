import type { JSX, MouseEvent as ReactMouseEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelSource } from "@/types/panel";
import type { SearchDoneEvent, SearchHit, SearchMatchMode, SearchQuery } from "@/types/search";
import type { SearchHandle, SearchHandlers } from "@/services/search";
import { startSearch as defaultStartSearch } from "@/services/search";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";
import { fsErrorPayloadText, fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import { ContextMenu } from "./ContextMenu";
import styles from "./SearchDialog.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface SearchDialogDeps {
  readonly startSearch: (
    source: PanelSource,
    query: SearchQuery,
    handlers: SearchHandlers,
  ) => Promise<SearchHandle>;
}

const defaultDeps: SearchDialogDeps = { startSearch: defaultStartSearch };

export interface SearchDialogProps {
  /** Источник активной панели (где искать). */
  readonly source: PanelSource;
  /** Корневой путь поиска (текущая директория панели). */
  readonly root: string;
  /** Открытие найденной записи (навигация к её директории). */
  readonly onOpenHit: (hit: SearchHit) => void;
  /** Показ свойств найденной записи (пункт «Свойства» контекстного меню). */
  readonly onShowProperties: (hit: SearchHit) => void;
  /** Закрытие диалога. */
  readonly onClose: () => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: SearchDialogDeps;
}

type Status = "idle" | "running" | "done" | "cancelled";

const DEFAULT_MAX_DEPTH = 20;
const DEFAULT_MAX_RESULTS = 1000;

/**
 * Диалог рекурсивного поиска: шаблон + опции (регистр, глубина), стриминг
 * результатов батчами, отмена. Кастомный overlay (не нативный `<dialog>`).
 * Предупреждает о потенциальной медленности на больших remote-деревьях.
 */
export function SearchDialog({
  source,
  root,
  onOpenHit,
  onShowProperties,
  onClose,
  deps = defaultDeps,
}: SearchDialogProps): JSX.Element {
  const { t } = useSettings();
  const [pattern, setPattern] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [mode, setMode] = useState<SearchMatchMode>("glob");
  const [maxDepth, setMaxDepth] = useState(DEFAULT_MAX_DEPTH);
  const [status, setStatus] = useState<Status>("idle");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [summary, setSummary] = useState<SearchDoneEvent | null>(null);
  // Ошибка запуска поиска хранится как `FsError` (код + params), а не как
  // готовая строка: перевод должен следовать смене локали, а не фиксироваться
  // на момент сбоя. Нормализация при записи, а не `unknown` в состоянии —
  // иначе реджект значением `null` был бы неотличим от «ошибки нет».
  const [error, setError] = useState<FsError | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [errorsExpanded, setErrorsExpanded] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    readonly x: number;
    readonly y: number;
    readonly hit: SearchHit;
  } | null>(null);
  const handleRef = useRef<SearchHandle | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Пока открыто контекстное меню, Escape должен закрыть только его (сам
      // ContextMenu обрабатывает это через document-listener) — не весь диалог.
      if (e.key === "Escape" && contextMenu === null) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, contextMenu]);

  const run = useCallback(async () => {
    setError(null);
    setHits([]);
    setSummary(null);
    setErrorsExpanded(false);
    setStatus("running");
    const query: SearchQuery = {
      root,
      pattern,
      caseSensitive,
      mode,
      maxDepth,
      maxResults: DEFAULT_MAX_RESULTS,
    };
    try {
      handleRef.current = await deps.startSearch(source, query, {
        onHits: (batch) => setHits((prev) => [...prev, ...batch]),
        onDone: (done) => {
          setSummary(done);
          setStatus(done.cancelled ? "cancelled" : "done");
          handleRef.current = null;
        },
      });
    } catch (e) {
      setError(toFsError(e));
      setStatus("idle");
    }
  }, [deps, source, root, pattern, caseSensitive, mode, maxDepth]);

  const cancel = useCallback(async () => {
    if (handleRef.current) {
      await handleRef.current.cancel();
    }
  }, []);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("search.dialogLabel")}
        data-testid="search-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{t("search.title", { root })}</h2>

        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <input
            className={styles.input}
            type="text"
            value={pattern}
            placeholder={mode === "regex" ? t("search.patternRegex") : t("search.pattern")}
            aria-label={t("search.patternLabel")}
            data-testid="search-pattern"
            onChange={(e) => setPattern(e.target.value)}
          />
          <div className={styles.modeGroup} role="radiogroup" aria-label={t("search.modeLabel")}>
            <label className={styles.option}>
              <input
                type="radio"
                name="search-mode"
                checked={mode === "glob"}
                data-testid="search-mode-glob"
                onChange={() => setMode("glob")}
              />
              {t("search.mode.glob")}
            </label>
            <label className={styles.option}>
              <input
                type="radio"
                name="search-mode"
                checked={mode === "regex"}
                data-testid="search-mode-regex"
                onChange={() => setMode("regex")}
              />
              {t("search.mode.regex")}
            </label>
          </div>
          <label className={styles.option}>
            <input
              type="checkbox"
              checked={caseSensitive}
              data-testid="search-case"
              onChange={(e) => setCaseSensitive(e.target.checked)}
            />
            {t("search.caseSensitive")}
          </label>
          <label className={styles.option}>
            {t("search.depth")}
            <input
              className={styles.depth}
              type="number"
              min={0}
              value={maxDepth}
              aria-label={t("search.depthLabel")}
              data-testid="search-depth"
              onChange={(e) => setMaxDepth(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <div className={styles.actions}>
            <button
              type="submit"
              className={styles.primary}
              disabled={status === "running"}
              data-testid="search-run"
            >
              {t("search.run")}
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={status !== "running"}
              onClick={() => void cancel()}
              data-testid="search-cancel"
            >
              {t("search.cancel")}
            </button>
            <button
              type="button"
              className={styles.button}
              onClick={onClose}
              data-testid="search-close"
            >
              {t("action.close")}
            </button>
          </div>
        </form>

        {source.kind === "remote" && (
          <p className={styles.warning} data-testid="search-remote-warning">
            {t("search.remoteWarning")}
          </p>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {fsErrorText(error, t)}
          </p>
        )}

        <div className={styles.results} data-testid="search-results">
          {hits.length === 0 && status !== "running" && summary === null ? (
            <p className={styles.empty}>{t("search.empty")}</p>
          ) : (
            <ul className={styles.list}>
              {hits.map((hit) => (
                <li key={hit.path} className={styles.hit}>
                  <button
                    type="button"
                    className={selected === hit.path ? `${styles.hitButton} ${styles.hitSelected}` : styles.hitButton}
                    aria-selected={selected === hit.path}
                    onClick={() => setSelected(hit.path)}
                    onDoubleClick={() => onOpenHit(hit)}
                    onContextMenu={(e: ReactMouseEvent) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelected(hit.path);
                      setContextMenu({ x: e.clientX, y: e.clientY, hit });
                    }}
                    data-testid={`search-hit-${hit.name}`}
                  >
                    <span className={styles.hitName}>{hit.name}</span>
                    <span className={styles.hitPath}>{hit.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {contextMenu !== null && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            items={[
              {
                key: "open",
                label: t("search.openHit"),
                onSelect: () => onOpenHit(contextMenu.hit),
              },
              {
                key: "properties",
                label: t("search.hitProperties"),
                onSelect: () => onShowProperties(contextMenu.hit),
              },
            ]}
            onClose={() => setContextMenu(null)}
          />
        )}

        {/*
          Список ошибок обхода: раньше показывалось только их количество, а
          сама причина (`reason`) не выводилась вовсе — пользователь видел
          «ошибок обхода: 214» и не мог узнать, какие каталоги пропущены и
          почему. Список скрыт по умолчанию (при обходе системных деревьев их
          сотни), но доступен по кнопке.
        */}
        {status === "done" && summary !== null && summary.errors.length > 0 && (
          <div className={styles.errorsBlock}>
            <button
              type="button"
              className={styles.errorsToggle}
              aria-expanded={errorsExpanded}
              data-testid="search-errors-toggle"
              onClick={() => setErrorsExpanded((prev) => !prev)}
            >
              {errorsExpanded ? t("search.errorsHide") : t("search.errorsToggle")}
            </button>
            {errorsExpanded && (
              <ul className={styles.errorsList} data-testid="search-errors-list">
                {summary.errors.map((dirError) => (
                  <li key={dirError.path} className={styles.errorsItem}>
                    <span className={styles.errorsPath}>{dirError.path}</span>
                    <span className={styles.errorsReason}>
                      {fsErrorPayloadText(dirError.reason, t)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <footer className={styles.status} data-testid="search-status">
          {status === "running" && <span>{t("search.running", { count: hits.length })}</span>}
          {status === "done" && summary !== null && (
            <span>
              {t("search.doneBase", { count: summary.matched })}
              {summary.truncated ? t("search.doneTruncated") : ""}
              {summary.errors.length > 0
                ? t("search.doneErrors", { count: summary.errors.length })
                : ""}
            </span>
          )}
          {status === "cancelled" && <span>{t("search.cancelled", { count: hits.length })}</span>}
        </footer>
      </div>
    </div>
  );
}
