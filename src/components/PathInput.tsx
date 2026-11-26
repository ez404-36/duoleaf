import type { JSX, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ListDir } from "@/hooks/usePathSuggestions";
import { usePathSuggestions } from "@/hooks/usePathSuggestions";
import { stripTrailingSep, withTrailingSep } from "@/lib/fsPath";
import { completePath, commonNamePrefix, completePathPrefix } from "@/lib/pathSuggest";
import { useSettings } from "@/settings/useSettings";
import styles from "./PathInput.module.css";

export interface PathInputProps {
  /** Канонический текущий путь панели (cwd). */
  readonly path: string;
  /** Листер директории для подсказок (обычно loadDir, привязанный к источнику). */
  readonly listDir: ListDir;
  /** Коммит навигации по Enter (панель грузит указанный путь). */
  readonly onNavigate: (path: string) => void;
  /** Суффикс id для aria-связи listbox с инпутом (уникален на панель). */
  readonly idSuffix: string;
}

/**
 * Редактируемая строка пути панели с живым автодополнением директорий.
 *
 * Черновик (`draft`) держится локально, чтобы пользователь мог свободно
 * набирать назначение; он ре-синхронизируется с `path` при внешней навигации,
 * но НЕ пока поле в фокусе (фоновой рефреш не затирает набор). Навигация
 * коммитится по Enter; Tab листает подсказки по кругу (Shift+Tab — назад),
 * Enter на подсвеченной дополняет путь её полным именем. Кастомный combobox
 * + listbox (не нативные примитивы).
 */
export function PathInput({ path, listDir, onNavigate, idSuffix }: PathInputProps): JSX.Element {
  const { t } = useSettings();
  const [draft, setDraft] = useState(withTrailingSep(path));
  const [focused, setFocused] = useState(false);
  /** После Enter/Escape держим список закрытым до осознанного повторного ввода. */
  const [dismissed, setDismissed] = useState(false);
  /** Индекс подсвеченной подсказки (-1 = нет). */
  const [active, setActive] = useState(-1);
  /** Прошлый список подсказок — чтобы переносить подсветку при пересчёте. */
  const prevSuggestionsRef = useRef<string[]>([]);

  // Ре-синхронизация черновика с каноническим путём при внешней навигации —
  // но не пока поле в фокусе (иначе фоновой рефреш затрёт набор пользователя).
  // Отображаемый черновик всегда с завершающим разделителем (это директория),
  // канонический `path` (без него) не меняется — только визуальное форматирование.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!focused) {
      setDraft(withTrailingSep(path));
    }
  }, [path, focused]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const suggestions = usePathSuggestions(listDir, draft, focused && !dismissed);
  const showSuggestions = focused && !dismissed && suggestions.length > 0;

  // Пересчёт подсказок не сбрасывает подсветку, если подсвеченное имя всё ещё
  // в списке (напр., после Tab-достройки общего префикса список тот же).
  // Иначе — новый набор, подсветка сбрасывается.
  useEffect(() => {
    const prev = prevSuggestionsRef.current;
    prevSuggestionsRef.current = suggestions;
    setActive((cur) => {
      if (cur < 0) {
        return -1;
      }
      const prevName = prev[cur];
      if (prevName === undefined) {
        return -1;
      }
      const idx = suggestions.indexOf(prevName);
      return idx >= 0 ? idx : -1;
    });
  }, [suggestions]);

  const completeWith = useCallback((name: string): void => {
    setDraft((cur) => completePath(cur, name));
    setActive(-1);
  }, []);

  /**
   * Tab листает подсказки циклически (как bash menu-complete): первый Tab
   * достраивает общий префикс и подсвечивает первую опцию, дальнейшие Tab
   * переключают подсветку по кругу; Shift+Tab — назад. Черновик при
   * переключении НЕ меняется (иначе фильтр сузил бы список до одной опции).
   * Enter коммитит подсвеченную опцию. Единственная подсказка дополняется
   * сразу полностью.
   */
  const handleTab = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>): void => {
      if (!showSuggestions) {
        return;
      }
      e.preventDefault();
      const count = suggestions.length;
      if (count === 1) {
        const only = suggestions[0];
        if (only !== undefined) {
          completeWith(only);
        }
        return;
      }
      const backward = e.shiftKey;
      if (active < 0) {
        // Первый Tab: достраиваем общий префикс (если он длиннее набранного)
        // и включаем подсветку — дальше Tab уже только листает.
        const prefix = commonNamePrefix(suggestions);
        if (prefix !== "") {
          setDraft((cur) => completePathPrefix(cur, prefix));
        }
        setActive(backward ? count - 1 : 0);
        return;
      }
      setActive(
        backward
          ? active <= 0
            ? count - 1
            : active - 1
          : (active + 1) % count,
      );
    },
    [active, completeWith, showSuggestions, suggestions],
  );

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>): void => {
      if (e.key === "Tab") {
        handleTab(e);
      } else if (e.key === "ArrowDown" && showSuggestions) {
        e.preventDefault();
        setActive((i) => (i + 1) % suggestions.length);
      } else if (e.key === "ArrowUp" && showSuggestions) {
        e.preventDefault();
        setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (showSuggestions && active >= 0) {
          const picked = suggestions[active];
          if (picked !== undefined) {
            completeWith(picked);
          }
          return;
        }
        // Коммит навигации; список закрыт до повторного фокуса. Хвостовой
        // разделитель — только отображение, для коммита и сравнения с
        // каноническим path он убирается. Пустой путь и путь, равный
        // текущему, игнорируются (no-op).
        setDismissed(true);
        const target = stripTrailingSep(draft.trim());
        if (target !== "" && target !== path) {
          onNavigate(target);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (showSuggestions) {
          setActive(-1);
          setDismissed(true);
        } else {
          setDraft(withTrailingSep(path));
          e.currentTarget.blur();
        }
      }
    },
    [active, completeWith, draft, handleTab, onNavigate, path, showSuggestions, suggestions],
  );

  const listboxId = `path-suggest-${idSuffix}`;
  const inputId = `path-input-field-${idSuffix}`;

  return (
    <div className={styles.wrap}>
      <label className={styles.fieldLabel} htmlFor={inputId}>
        {t("path.fieldLabel")}
      </label>
      <div className={styles.field}>
        <input
          id={inputId}
          type="text"
          className={styles.input}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          data-testid={`path-input-${idSuffix}`}
          role="combobox"
          aria-expanded={showSuggestions}
          aria-controls={listboxId}
          title={t("path.label")}
          onChange={(e) => {
            setDraft(e.target.value);
            setDismissed(false);
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            setFocused(true);
            setDismissed(false);
          }}
          onMouseDown={() => setDismissed(false)}
          // Задержка, чтобы onMouseDown по подсказке успел сработать до скрытия.
          onBlur={() => setTimeout(() => setFocused(false), 120)}
        />
        {showSuggestions && (
          <ul
            id={listboxId}
            className={styles.suggest}
            role="listbox"
            aria-label={t("path.suggest.label")}
            data-testid={`path-suggest-${idSuffix}`}
          >
            {suggestions.map((name, idx) => (
              <li
                key={name}
                className={styles.option}
                role="option"
                aria-selected={idx === active}
                data-active={idx === active}
                data-testid={`path-option-${name}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  completeWith(name);
                }}
                onMouseEnter={() => setActive(idx)}
              >
                {name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
