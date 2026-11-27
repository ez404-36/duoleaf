/**
 * Чистая логика дефолтных папок сайдбара (XDG user-dirs, без React):
 * роли пунктов, парсер `~/.config/user-dirs.dirs` и fallback-сопоставление
 * известных имён по листингу home. Реальные имена папок локализованы
 * (freedesktop xdg-user-dirs создаёт на русской системе `Документы`/`Загрузки`/
 * `Музыка`/`Изображения`/`Видео`, а не Documents/Downloads/…), поэтому
 * авторитетный источник — конфиг, а догадки по именам — только fallback.
 */
import type { FileEntry } from "@/types/sftp";
import { isWindowsPath, joinPath } from "@/lib/fsPath";

/** Роль дефолтной папки (XDG): id пункта сайдбара и ключ конфига user-dirs. */
export type SidebarRole = "documents" | "downloads" | "music" | "pictures" | "videos";

/** Стабильный порядок пунктов сайдбара (как в Nautilus). */
export const ROLE_ORDER: readonly SidebarRole[] = [
  "documents",
  "downloads",
  "music",
  "pictures",
  "videos",
];

/** Ключ роли в `~/.config/user-dirs.dirs` (`XDG_<KEY>_DIR`). */
const ROLE_CONFIG_KEY: Record<SidebarRole, string> = {
  documents: "DOCUMENTS",
  downloads: "DOWNLOAD",
  music: "MUSIC",
  pictures: "PICTURES",
  videos: "VIDEOS",
};

/**
 * Известные имена папок роли для fallback-сопоставления по листингу home —
 * когда `user-dirs.dirs` нет (Windows/macOS, минимальный сервер). Английские
 * `Documents`/`Music`/… — только часть таблицы; `Movies` — macOS-имя для
 * видео. Сопоставление — точное по имени записи home.
 */
const ROLE_NAME_CANDIDATES: Record<SidebarRole, readonly string[]> = {
  documents: ["Documents", "Документы"],
  downloads: ["Downloads", "Загрузки"],
  music: ["Music", "Музыка"],
  pictures: ["Pictures", "Изображения"],
  videos: ["Videos", "Video", "Movies", "Видео"],
};

/** Строка конфига user-dirs: `XDG_<KEY>_DIR="$HOME/yyy"` (или без кавычек). */
const CONFIG_LINE_RE = /^\s*XDG_(DOCUMENTS|DOWNLOAD|MUSIC|PICTURES|VIDEOS)_DIR\s*=\s*(.+?)\s*$/;

/** Путь конфига user-dirs: `<home>/.config/user-dirs.dirs`. */
export function userDirsConfigPath(home: string): string {
  return joinPath(joinPath(home, ".config"), "user-dirs.dirs");
}

/**
 * Парсит `~/.config/user-dirs.dirs` (freedesktop) в пути ролей. Поддерживает
 * `$HOME`-интерполяцию, тильду, кавычки и абсолютные пути; комментарии,
 * нерелевантные ключи (DESKTOP/TEMPLATES/…) и относительные значения
 * пропускаются. Роли без валидной строки в результате отсутствуют.
 */
export function parseUserDirs(raw: string, home: string): Partial<Record<SidebarRole, string>> {
  const result: Partial<Record<SidebarRole, string>> = {};
  const roleByKey = new Map(
    Object.entries(ROLE_CONFIG_KEY).map(([role, key]) => [key, role as SidebarRole]),
  );
  for (const line of raw.split(/\r?\n/)) {
    const match = CONFIG_LINE_RE.exec(line);
    if (match === null) {
      continue;
    }
    const role = roleByKey.get(match[1]!);
    if (role === undefined) {
      continue;
    }
    let value = match[2]!;
    // Стандартный формат — значение в кавычках (xdg-user-dirs-update всегда
    // пишет в кавычках), но файл пользовательский: допускаем и без кавычек.
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    // $HOME → home; ведущий ~/ — тоже home (нестандартная, но встречающаяся
    // форма пользовательских правок).
    if (value === "$HOME") {
      value = home;
    } else if (value.startsWith("$HOME/")) {
      value = joinPath(home, value.slice("$HOME/".length));
    } else if (value.startsWith("~/")) {
      value = joinPath(home, value.slice("~/".length));
    }
    // Только абсолютные пути: относительное значение конфига невалидно, а
    // равный home путь продублировал бы пункт «Домашняя папка».
    if ((!value.startsWith("/") && !isWindowsPath(value)) || value === home) {
      continue;
    }
    result[role] = value;
  }
  return result;
}

/** Совпадение известного имени в листинге home. */
export interface RoleMatch {
  /** Роль, под которую распознана папка. */
  readonly role: SidebarRole;
  /** Реальное имя папки на диске (может отличаться от «канона» роли). */
  readonly name: string;
  /** Абсолютный путь (joinPath(home, name)). */
  readonly path: string;
}

/**
 * Сопоставляет записи ОДНОГО листинга home с таблицей известных имён ролей.
 * Возвращает ВСЕ совпадения, а не первое на роль: у пользователя могут
 * сосуществовать и локализованная (`Загрузки`), и английская (`Downloads`)
 * папки — показываются обе. Директории из листинга уже существуют —
 * lstat-проверка для таких путей избыточна.
 */
export function matchesFromListing(
  home: string,
  entries: readonly FileEntry[],
): readonly RoleMatch[] {
  const result: RoleMatch[] = [];
  const dirs = entries.filter((e) => e.kind === "directory");
  for (const role of ROLE_ORDER) {
    for (const dir of dirs) {
      if (ROLE_NAME_CANDIDATES[role].includes(dir.name)) {
        result.push({ role, name: dir.name, path: joinPath(home, dir.name) });
      }
    }
  }
  return result;
}
