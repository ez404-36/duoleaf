/**
 * Чистая логика «можно ли удалить/переименовать запись» по данным проверки
 * прав родительской директории ({@link DirWriteCheck}). Вынесена отдельно для
 * юнит-тестирования без DOM и backend.
 *
 * Правила Unix, которые здесь воспроизводятся:
 *
 * - Удаление (`unlink`) и переименование (`rename`) разрешаются по правам
 *   **родительской** директории, а не самой записи — поэтому базой служит
 *   `writable` (результат `access(dir, W_OK)` на backend).
 * - При взведённом sticky-бите (`/tmp`-подобные каталоги) наличия write-бита
 *   мало: трогать можно только записи, чьим владельцем является текущий
 *   пользователь, либо любые — если он владелец самой директории. root это
 *   ограничение обходит.
 *
 * **Это UX-подсказка, а не граница безопасности:** реальное принуждение прав
 * остаётся за ОС/сервером при самой операции. Поэтому во всех случаях
 * неопределённости (данных нет, uid неизвестен, источник remote) результат —
 * permissive (`true`): вспомогательная проверка не должна становиться
 * функциональным блокером.
 */
import type { DirWriteCheck } from "@/services/fs";
import type { FileEntry } from "@/types/sftp";

/**
 * Можно ли удалить/переименовать конкретную запись в проверенной директории.
 *
 * `check === null` — данные ещё не загружены, загрузчик не подключён или
 * запрос упал: неопределённость → `true` (не блокируем).
 */
export function canModifyEntry(check: DirWriteCheck | null, entry: FileEntry): boolean {
  if (check === null) {
    return true;
  }
  if (!check.writable) {
    return false;
  }
  if (check.isRoot) {
    // root обходит и permission bits, и sticky-ограничение.
    return true;
  }
  if (!check.sticky) {
    return true;
  }
  if (check.currentUid === null) {
    // uid текущего пользователя неизвестен (Windows/remote-деградация) —
    // сравнивать не с чем, не блокируем.
    return true;
  }
  if (check.currentUid === check.dirUid) {
    // Владелец sticky-директории может трогать любые записи в ней.
    return true;
  }
  if (entry.uid === null) {
    // uid записи неизвестен — та же неопределённость, permissive.
    return true;
  }
  return check.currentUid === entry.uid;
}

/**
 * Можно ли выполнить операцию над **всем** набором целей (выделение панели).
 *
 * Достаточно одной недоступной цели, чтобы кнопка была задизейблена — это
 * безопаснее, чем частичный сбой групповой операции на середине списка.
 *
 * Пустой набор даёт `false`: операции нечего делать (кнопка и так гейтится
 * `hasTarget`, но функция не должна возвращать «разрешено» без целей).
 */
export function canModifyEntries(
  check: DirWriteCheck | null,
  entries: readonly FileEntry[],
): boolean {
  if (entries.length === 0) {
    return false;
  }
  return entries.every((entry) => canModifyEntry(check, entry));
}
