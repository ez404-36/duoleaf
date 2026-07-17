/**
 * Ленивый подсчёт количества дочерних записей для видимых директорий панели
 * (колонка «Размер» директории показывает число объектов, а не `<DIR>`).
 *
 * Каждый счётчик — отдельный точечный запрос (`fs_*_count_entries`), не
 * побочный эффект обычного листинга: избегаем N+1 SFTP round-trip'ов при
 * листинге remote-директорий (см. AGENTS.md). Кэш ключуется полным путём —
 * не сбрасывается при навигации, живёт на сессию панели (простая реализация
 * для MVP, без явного вытеснения, аналогично кэшу закладок/колонок).
 */
import { useEffect, useRef, useState } from "react";
import { joinPath } from "@/lib/fsPath";

/** Инъектируемая функция подсчёта (обычно привязана к источнику панели). */
export type CountDir = (path: string) => Promise<number>;

export function useDirCounts(
  countDir: CountDir | undefined,
  basePath: string,
  dirNames: readonly string[],
): ReadonlyMap<string, number> {
  const cacheRef = useRef<Map<string, number>>(new Map());
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map());
  // Стабильный ключ для эффекта — идентичность массива меняется каждый
  // рендер (map/filter в вызывающем коде), а точки сработки эффекта не должны.
  const namesKey = dirNames.join("\u0000");

  // Синхронизация с внешней ФС/SSH (точечные счётчики) — допустимое
  // использование эффекта для data fetching; синхронный setState в раннем
  // возврате (countDir не задан/нет директорий) отсутствует — просто no-op.
  useEffect(() => {
    if (countDir === undefined || dirNames.length === 0) {
      return;
    }
    let cancelled = false;
    const missing = dirNames.filter((name) => !cacheRef.current.has(joinPath(basePath, name)));
    if (missing.length === 0) {
      return;
    }
    void Promise.allSettled(
      missing.map(async (name) => {
        const path = joinPath(basePath, name);
        const count = await countDir(path);
        return [path, count] as const;
      }),
    ).then((results) => {
      if (cancelled) {
        return;
      }
      let changed = false;
      for (const result of results) {
        if (result.status === "fulfilled") {
          cacheRef.current.set(result.value[0], result.value[1]);
          changed = true;
        }
      }
      if (changed) {
        setCounts(new Map(cacheRef.current));
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countDir, basePath, namesKey]);

  return counts;
}
