/**
 * Определение диска-владельца пути по списку {@link MountPoint} (селектор
 * дисков панели, группировка вкладок по хосту+диску в `usePanelTabs`).
 *
 * Единая логика вынесена сюда, чтобы не дублировать префиксный матчинг между
 * `DiskSelector` (подсветка активного диска) и `usePanelTabs` (группировка
 * вкладок «хост + диск» — см. AGENTS.md, «не дублировать логику»).
 */
import type { MountPoint } from "@/services/fs";
import type { PanelSource } from "@/types/panel";
import { isWindowsPath } from "@/lib/fsPath";

/**
 * Является ли `prefix` префиксом-путём `path` на границе компонента пути
 * (а не подстроки): `/mnt` — префикс `/mnt/data`, но не `/mnt2`. Корень `/`
 * — префикс любого абсолютного пути.
 *
 * Работает и с Windows-путями (`C:\`, `D:\Data`, см. `lib/fsPath`):
 * разделитель для проверки границы выбирается по `isWindowsPath(path)`, а не
 * жёстко `/` — иначе для `path` вида `C:\Users` и `prefix` вида `C:` условие
 * `startsWith("C:/")` никогда не совпадёт (Windows использует `\`), из-за
 * чего диск оставался бы не найден (см. регрессионный тест
 * `diskIdForPath` — «Windows без device»). Для POSIX-путей `\` НЕ
 * рассматривается разделителем (литеральный `\` в имени файла на Linux не
 * должен ошибочно совпасть с границей пути).
 */
export function isPrefixPath(prefix: string, path: string): boolean {
  if (prefix === path) {
    return true;
  }
  const sep = isWindowsPath(path) ? "\\" : "/";
  if (prefix.endsWith(sep)) {
    return path.startsWith(prefix);
  }
  return path.startsWith(`${prefix}${sep}`);
}

/**
 * Находит диск (уже смонтированный), которому принадлежит `path`: тот, чей
 * `path` — самый длинный совпадающий префикс. Вложенные точки монтирования
 * (напр. `/` и `/mnt/data`) оба префиксы `/mnt/data/x` — выбирается более
 * специфичная (длиннее). Немонтированные записи (`mounted: false`, `path ===
 * ""`) не участвуют. `null`, если совпадений нет (пустой список/путь вне
 * известных точек монтирования).
 */
export function findDiskForPath(disks: readonly MountPoint[], path: string): MountPoint | null {
  let best: MountPoint | null = null;
  for (const disk of disks) {
    if (
      disk.mounted &&
      isPrefixPath(disk.path, path) &&
      (best === null || disk.path.length > best.path.length)
    ) {
      best = disk;
    }
  }
  return best;
}

/**
 * Стабильный идентификатор диска-владельца `path` — `device`, если известен
 * (Linux/UDisks2), иначе путь точки монтирования (Windows: `device` не
 * задаётся, но путь диска стабилен; macOS — единственный корень). Пустая
 * строка, если диск не определён (пустой/недогруженный список дисков) —
 * тогда группировка по диску деградирует в «один диск на весь local».
 */
export function diskIdForPath(disks: readonly MountPoint[], path: string): string {
  const disk = findDiskForPath(disks, path);
  if (disk === null) {
    return "";
  }
  return disk.device ?? disk.path;
}

/**
 * Ключ группы вкладок «хост + диск» (см. `usePanelTabs` — фильтрация вкладок
 * по текущему источнику). Remote группируется только по `alias` (для remote
 * нет понятия «диск» — SFTP видит единственную ФС сервера), device —
 * собственным ключом (иначе вкладка телефона на "/" попала бы в группу
 * local-диска "/"). Local дополнительно учитывает диск-владелец пути
 * ({@link diskIdForPath}), чтобы вкладки на разных локальных дисках (`/`,
 * `/media/user/USB`, …) не смешивались в одном списке — как в Проводнике ОС.
 */
export function tabGroupKey(
  source: PanelSource,
  path: string,
  disks: readonly MountPoint[],
): string {
  if (source.kind === "remote") {
    return `remote:${source.alias}`;
  }
  if (source.kind === "device") {
    return "device";
  }
  if (source.kind === "mtp") {
    return `mtp:${source.deviceId}:${source.storageId}`;
  }
  return `local:${diskIdForPath(disks, path)}`;
}
