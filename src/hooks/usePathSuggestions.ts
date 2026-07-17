/**
 * Живое автодополнение директорий для строки-инпута пути.
 *
 * Пока пользователь набирает абсолютный путь, хук листает набранную
 * родительскую директорию (через инъектируемый `listDir`) и возвращает имена
 * поддиректорий, совпадающих с незавершённым последним сегментом. Листинг
 * дебаунсится, и «последний запрос побеждает» — устаревшие ответы не затирают
 * свежие. Ошибки IO (нечитаемая директория) дают пустой список, а не бросок.
 */
import { useEffect, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import { filterDirSuggestions, splitTypedPath } from "@/lib/pathSuggest";

/** Инъектируемый листер директории (обычно loadDir, привязанный к источнику). */
export type ListDir = (dir: string) => Promise<FileEntry[]>;

/** Задержка дебаунса листинга (мс). */
export const SUGGEST_DEBOUNCE_MS = 150;

/** Стабильный пустой список, чтобы не плодить новые ссылки. */
const EMPTY: string[] = [];

export function usePathSuggestions(
  listDir: ListDir,
  draft: string,
  enabled: boolean,
): string[] {
  const [suggestions, setSuggestions] = useState<string[]>(EMPTY);
  /** Монотонный id запроса — медленный ответ не перезапишет более новый. */
  const requestId = useRef(0);

  // Синхронизация с внешней ФС/SSH (листинг) — допустимое использование эффекта
  // для data fetching; синхронный setState в ранних ветвях (disabled / не
  // абсолютный путь) осознан — глушим правило блочно (см. usePanel).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!enabled) {
      setSuggestions(EMPTY);
      return;
    }
    const split = splitTypedPath(draft);
    if (split === null) {
      setSuggestions(EMPTY);
      return;
    }
    const { dir, leaf } = split;
    const id = ++requestId.current;
    const handle = setTimeout(() => {
      void listDir(dir)
        .then((entries) => {
          if (id !== requestId.current) {
            return;
          }
          setSuggestions(filterDirSuggestions(entries, leaf));
        })
        .catch(() => {
          if (id !== requestId.current) {
            return;
          }
          setSuggestions(EMPTY);
        });
    }, SUGGEST_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [listDir, draft, enabled]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return suggestions;
}
