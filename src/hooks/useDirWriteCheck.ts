/**
 * Ленивая загрузка права на запись в текущую директорию панели — для гейтинга
 * кнопок удаления/переименования. Точечный запрос при смене пути/источника,
 * «последний запрос побеждает» (как {@link useDiskUsage}) — устаревший ответ
 * не перетирает актуальный после быстрой навигации.
 *
 * Отсутствие загрузчика и ошибка загрузки одинаково дают `null`, что
 * `lib/writeAccess` трактует как permissive («не блокировать»). Это осознанная
 * деградация, а не маскировка бага: гейтинг — UX-подсказка, реальное
 * принуждение прав остаётся за ОС/сервером при самой операции, поэтому сбой
 * вспомогательного запроса не должен ни спамить toast, ни превращаться в
 * функциональный блокер.
 */
import { useEffect, useRef, useState } from "react";
import type { DirWriteCheck } from "@/services/fs";
import type { PanelSource } from "@/types/panel";

/** Инъектируемый загрузчик проверки прав (обычно `services/fs.checkWriteAccess`). */
export type LoadDirWriteCheck = (source: PanelSource, path: string) => Promise<DirWriteCheck>;

export function useDirWriteCheck(
  checkWriteAccess: LoadDirWriteCheck | undefined,
  source: PanelSource,
  path: string,
): DirWriteCheck | null {
  const [check, setCheck] = useState<DirWriteCheck | null>(null);
  // Монотонный id запроса: результат применяется, только если он от самого
  // свежего запроса (защита от гонки «последний побеждает»).
  const requestIdRef = useRef(0);

  // Синхронизация с внешней ФС (точечная проверка прав) — допустимое
  // использование эффекта для data fetching.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (checkWriteAccess === undefined) {
      setCheck(null);
      return;
    }
    const id = ++requestIdRef.current;
    // Сбрасываем прошлый результат при смене директории: права предыдущей
    // директории не должны применяться к новой (иначе кнопки могли бы
    // остаться задизейбленными после ухода из read-only каталога).
    setCheck(null);
    void checkWriteAccess(source, path)
      .then((result) => {
        if (requestIdRef.current === id) {
          setCheck(result);
        }
      })
      .catch(() => {
        // Деградация: права неизвестны — не блокируем UI (null = permissive).
        if (requestIdRef.current === id) {
          setCheck(null);
        }
      });
  }, [checkWriteAccess, source, path]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return check;
}
