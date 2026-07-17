/**
 * Ленивая загрузка свободного/общего места ФС текущей директории панели
 * (показатель в шапке). Точечный запрос при смене пути/источника, «последний
 * запрос побеждает» — устаревший ответ (медленная remote-сессия) не перетирает
 * актуальный после быстрой навигации.
 *
 * Ошибка загрузки и отсутствие данных (Windows-ФС / сервер без
 * `statvfs@openssh.com`) одинаково дают `null` — показатель просто скрывается.
 * Это ожидаемая деградация, а не маскировка бага: `services/fs.diskUsage`
 * возвращает `null` легитимно, а реальные сбои (напр. путь не существует) для
 * этого несущественного индикатора не должны спамить toast или ронять панель.
 */
import { useEffect, useRef, useState } from "react";
import type { DiskUsage } from "@/services/fs";

/** Инъектируемый загрузчик (обычно привязан к источнику панели). */
export type LoadDiskUsage = (path: string) => Promise<DiskUsage | null>;

export function useDiskUsage(
  diskUsage: LoadDiskUsage | undefined,
  path: string,
): DiskUsage | null {
  const [usage, setUsage] = useState<DiskUsage | null>(null);
  // Монотонный id запроса: результат применяется, только если он от самого
  // свежего запроса (защита от гонки «последний побеждает»).
  const requestIdRef = useRef(0);

  // Синхронизация с внешней ФС/SSH (точечный показатель) — допустимое
  // использование эффекта для data fetching.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (diskUsage === undefined) {
      setUsage(null);
      return;
    }
    const id = ++requestIdRef.current;
    // Сбрасываем прошлое значение при смене пути — старая цифра не должна
    // «залипать» на новой директории, пока грузится новая.
    setUsage(null);
    void diskUsage(path)
      .then((result) => {
        if (requestIdRef.current === id) {
          setUsage(result);
        }
      })
      .catch(() => {
        // Деградация: не удалось получить статистику — скрываем показатель.
        if (requestIdRef.current === id) {
          setUsage(null);
        }
      });
  }, [diskUsage, path]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return usage;
}
