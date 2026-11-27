/**
 * Ленивый подсчёт количества дочерних записей для видимых директорий панели
 * (колонка «Размер» директории показывает число объектов, а не `<DIR>`).
 *
 * Каждый счётчик — отдельный точечный запрос (`fs_*_count_entries`), не
 * побочный эффект обычного листинга: избегаем N+1 SFTP round-trip'ов при
 * листинге remote-директорий (см. AGENTS.md). Кэш ключуется полным путём —
 * не сбрасывается при навигации, живёт на сессию панели (простая реализация
 * для MVP, без явного вытеснения, аналогично кэшу закладок/колонок).
 *
 * Актуальность кэша (он же — возвращаемая карта) поддерживается двумя
 * механизмами:
 * 1. `selfEntryCount` — точное число записей текущей директории, известное из
 *    её успешного листинга. Листинг — авторитетный источник: он перекрывает
 *    закэшированное значение этой директории (иначе после изменения её
 *    содержимого — напр. удаления всех объектов — родитель навсегда показывал
 *    бы устаревший счётчик, и «Обновить» родителя это не лечило бы).
 * 2. `resetKey` — монотонный счётчик явных обновлений панели (F2). Явное
 *    «Обновить» сбрасывает весь кэш: пользователь просит перечитать данные, а
 *    не переиспользовать закэшированные значения (в т.ч. изменённые вне
 *    приложения).
 */
import { useEffect, useState } from "react";
import { joinPath } from "@/lib/fsPath";

/** Инъектируемая функция подсчёта (обычно привязана к источнику панели). */
export type CountDir = (path: string) => Promise<number>;

/** Параметры актуализации кэша (см. описание в шапке файла). */
export interface DirCountsSync {
  /**
   * Точное число записей текущей директории (`basePath`) по её успешному
   * листингу — полный листинг включает скрытые записи, как и
   * `fs_*_count_entries`. `undefined` = листинг неуспешен (ошибка), перекрывать
   * кэш нечем. Значение известно без отдельного запроса — синхронизация
   * бесплатна.
   */
  readonly selfEntryCount?: number | undefined;
  /**
   * Монотонный счётчик явных обновлений панели (F2/«Обновить»). Изменение
   * значения сбрасывает кэш: все видимые директории пересчитываются заново.
   */
  readonly resetKey?: number | undefined;
}

export function useDirCounts(
  countDir: CountDir | undefined,
  basePath: string,
  dirNames: readonly string[],
  sync?: DirCountsSync,
): ReadonlyMap<string, number> {
  // Кэш и отображение — одна карта: значения, попавшие сюда один раз (в т.ч.
  // синхронизированные из листинга), переживают навигацию в рамках панели.
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map());
  // Снимок уже применённой актуализации (паттерн React «корректировка state
  // при изменении props») — см. блок ниже.
  const [appliedSync, setAppliedSync] = useState<{
    basePath: string;
    resetKey: number | undefined;
    selfEntryCount: number | undefined;
  } | null>(null);
  // Стабильный ключ для эффекта — идентичность массива меняется каждый
  // рендер (map/filter в вызывающем коде), а точки сработки эффекта не должны.
  const namesKey = dirNames.join("\u0000");

  // Актуализация кэша — синхронно с рендером (React: "adjusting state when
  // props change"): устаревшее число не должно мигать один кадр до эффекта.
  // Триггеры: смена директории, явное обновление (resetKey) или новое
  // значение из листинга (selfEntryCount).
  const resetKey = sync?.resetKey;
  const selfEntryCount = sync?.selfEntryCount;
  if (
    appliedSync === null ||
    appliedSync.basePath !== basePath ||
    appliedSync.resetKey !== resetKey ||
    appliedSync.selfEntryCount !== selfEntryCount
  ) {
    let next: Map<string, number> | undefined;
    // Явное «Обновить» (resetKey изменился): закэшированные значения
    // недостоверны — сбрасываем, видимые директории пересчитаются эффектом.
    if (appliedSync !== null && appliedSync.resetKey !== resetKey) {
      next = new Map<string, number>();
    }
    // Листинг текущей директории — авторитетное значение её собственного
    // счётчика (перекрывает кэш, если разошлось). undefined = листинг неуспешен
    // (ошибка), перекрывать кэш нечем.
    if (selfEntryCount !== undefined && (next ?? counts).get(basePath) !== selfEntryCount) {
      next = new Map(next ?? counts);
      next.set(basePath, selfEntryCount);
    }
    setAppliedSync({ basePath, resetKey, selfEntryCount });
    if (next !== undefined) {
      setCounts(next);
    }
  }

  // Точечные запросы для видимых директорий — допустимое использование
  // эффекта для data fetching. Синхронный setState здесь отсутствует:
  // актуализация кэша выполнена на рендере (блок выше).
  useEffect(() => {
    if (countDir === undefined) {
      return;
    }
    if (dirNames.length === 0) {
      return;
    }
    let cancelled = false;
    const missing = dirNames.filter((name) => !counts.has(joinPath(basePath, name)));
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
      setCounts((prev) => {
        let changed = false;
        const merged = new Map(prev);
        for (const result of results) {
          if (result.status === "fulfilled" && merged.get(result.value[0]) !== result.value[1]) {
            merged.set(result.value[0], result.value[1]);
            changed = true;
          }
        }
        return changed ? merged : prev;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countDir, basePath, namesKey, resetKey]);

  return counts;
}
