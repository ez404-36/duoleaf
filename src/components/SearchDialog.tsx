import type { JSX } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelSource } from "@/types/panel";
import type { SearchDoneEvent, SearchHit, SearchQuery } from "@/types/search";
import type { SearchHandle, SearchHandlers } from "@/services/search";
import { startSearch as defaultStartSearch } from "@/services/search";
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
  onClose,
  deps = defaultDeps,
}: SearchDialogProps): JSX.Element {
  const [pattern, setPattern] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [maxDepth, setMaxDepth] = useState(DEFAULT_MAX_DEPTH);
  const [status, setStatus] = useState<Status>("idle");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [summary, setSummary] = useState<SearchDoneEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handleRef = useRef<SearchHandle | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = useCallback(async () => {
    setError(null);
    setHits([]);
    setSummary(null);
    setStatus("running");
    const query: SearchQuery = {
      root,
      pattern,
      caseSensitive,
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
      setError(e instanceof Error ? e.message : String(e));
      setStatus("idle");
    }
  }, [deps, source, root, pattern, caseSensitive, maxDepth]);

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
        aria-label="Поиск файлов"
        data-testid="search-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>Поиск в {root}</h2>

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
            placeholder="Шаблон (напр. *.rs или часть имени)"
            aria-label="Шаблон поиска"
            data-testid="search-pattern"
            onChange={(e) => setPattern(e.target.value)}
          />
          <label className={styles.option}>
            <input
              type="checkbox"
              checked={caseSensitive}
              data-testid="search-case"
              onChange={(e) => setCaseSensitive(e.target.checked)}
            />
            Учитывать регистр
          </label>
          <label className={styles.option}>
            Глубина
            <input
              className={styles.depth}
              type="number"
              min={0}
              value={maxDepth}
              aria-label="Максимальная глубина"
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
              Искать
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={status !== "running"}
              onClick={() => void cancel()}
              data-testid="search-cancel"
            >
              Отмена
            </button>
          </div>
        </form>

        {source.kind === "remote" && (
          <p className={styles.warning} data-testid="search-remote-warning">
            Поиск по SFTP на больших деревьях может быть медленным.
          </p>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.results} data-testid="search-results">
          {hits.length === 0 && status !== "running" && summary === null ? (
            <p className={styles.empty}>Результатов нет.</p>
          ) : (
            <ul className={styles.list}>
              {hits.map((hit) => (
                <li key={hit.path} className={styles.hit}>
                  <button
                    type="button"
                    className={styles.hitButton}
                    onClick={() => onOpenHit(hit)}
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

        <footer className={styles.status} data-testid="search-status">
          {status === "running" && <span>Поиск… найдено {hits.length}</span>}
          {status === "done" && summary !== null && (
            <span>
              Готово: {summary.matched}
              {summary.truncated ? " (лимит достигнут)" : ""}
              {summary.errors.length > 0 ? `, ошибок обхода: ${summary.errors.length}` : ""}
            </span>
          )}
          {status === "cancelled" && <span>Отменено. Частично найдено: {hits.length}</span>}
        </footer>
      </div>
    </div>
  );
}
