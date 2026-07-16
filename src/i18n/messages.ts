/**
 * Словари локализации Duoleaf (Фаза 6, задача 14).
 *
 * Русский (`ru`) — эталонный словарь: его форма задаёт множество ключей
 * ([`MessageKey`]). Английский (`en`) обязан покрыть те же ключи — иначе
 * typecheck упадёт (`Record<MessageKey, string>`). Это гарантирует отсутствие
 * пропущенных переводов на уровне типов.
 *
 * Плейсхолдеры — `{name}`; подстановка в [`translate`](./translate).
 */

/** Поддерживаемые языки интерфейса. */
export type Locale = "ru" | "en";

/** Список локалей для UI переключателя (порядок стабилен). */
export const LOCALES: readonly Locale[] = ["ru", "en"];

/** Эталонный русский словарь. Форма задаёт [`MessageKey`]. */
export const ru = {
  // Общее / оболочка
  "app.name": "Duoleaf",
  "app.status.ready": "Готово",
  "app.status.initializing": "Инициализация…",

  // Настройки
  "settings.title": "Настройки",
  "settings.open": "Настройки",
  "settings.language": "Язык",
  "settings.theme": "Тема",
  "settings.theme.light": "Светлая",
  "settings.theme.dark": "Тёмная",
  "settings.theme.system": "Как в системе",
  "settings.language.ru": "Русский",
  "settings.language.en": "English",
  "settings.close": "Закрыть",

  // Общие действия / кнопки
  "action.apply": "Применить",
  "action.cancel": "Отмена",
  "action.close": "Закрыть",
  "action.confirm": "Подтвердить",

  // Панель / менеджер
  "panel.local": "Локальная ФС",
  "panel.mkdir.prompt": "Имя новой директории",
  "panel.delete.confirm": "Удалить {count} объект(ов)?",

  // Просмотрщик
  "viewer.loading": "Загрузка…",
  "viewer.close": "Закрыть",
  "viewer.binary": "Бинарный файл ({size} байт). Hex-превью:",
  "viewer.tooLarge": "Файл слишком большой для просмотра ({size} байт, лимит {limit}).",

  // Закладки
  "bookmarks.add": "Добавить текущий путь в закладки",
  "bookmarks.remove": "Удалить закладку {name}",
  "bookmarks.open": "Открыть {path}",

  // Поиск
  "search.title": "Поиск в {root}",
  "search.pattern": "Шаблон (напр. *.rs или часть имени)",
  "search.caseSensitive": "Учитывать регистр",
  "search.depth": "Глубина",
  "search.run": "Искать",
  "search.cancel": "Отмена",
  "search.remoteWarning": "Поиск по SFTP на больших деревьях может быть медленным.",
  "search.empty": "Результатов нет.",
  "search.running": "Поиск… найдено {count}",
  "search.doneBase": "Готово: {count}",
  "search.doneTruncated": " (лимит достигнут)",
  "search.doneErrors": ", ошибок обхода: {count}",
  "search.cancelled": "Отменено. Частично найдено: {count}",

  // Архивы
  "archive.createTitle": "Создать архив ({count} объектов)",
  "archive.extractTitle": "Распаковать архив",
  "archive.name": "Имя архива",
  "archive.formats": "Форматы: .zip, .tar, .tar.gz, .tgz",
  "archive.remoteWarning":
    "Архивация remote-дерева идёт транзитом через локальную машину и может быть медленной.",
  "archive.create": "Создать",
  "archive.extract": "Распаковать",
  "archive.unsupportedFormat":
    "Неподдерживаемый формат: используйте .zip, .tar, .tar.gz или .tgz",

  // Свойства / права
  "props.title": "Свойства",
  "props.mode": "Права (mode)",
  "props.owner": "Владелец",
  "props.times": "Времена",
  "props.symlink": "Ссылка на",
  "props.modeDegraded": "Права недоступны на этой ФС (Windows).",
  "props.ownerDegraded": "Владелец/группа недоступны на этой ФС (Windows).",

  // Хосты / host-key
  "hosts.title": "SSH-хосты",
  "hosts.empty": "Хостов нет — добавьте запись в ~/.ssh/config.",
  "hosts.check": "Проверить",
  "hosts.checking": "проверка…",
  "hosts.reachable": "доступен",
  "hosts.unreachable": "недоступен",

  // Toast
  "toast.dismiss": "Закрыть уведомление",
} as const;

/** Ключ сообщения (выводится из эталонного словаря). */
export type MessageKey = keyof typeof ru;

/** Английский словарь. Должен покрывать все [`MessageKey`]. */
export const en: Record<MessageKey, string> = {
  "app.name": "Duoleaf",
  "app.status.ready": "Ready",
  "app.status.initializing": "Initializing…",

  "settings.title": "Settings",
  "settings.open": "Settings",
  "settings.language": "Language",
  "settings.theme": "Theme",
  "settings.theme.light": "Light",
  "settings.theme.dark": "Dark",
  "settings.theme.system": "System",
  "settings.language.ru": "Русский",
  "settings.language.en": "English",
  "settings.close": "Close",

  "action.apply": "Apply",
  "action.cancel": "Cancel",
  "action.close": "Close",
  "action.confirm": "Confirm",

  "panel.local": "Local FS",
  "panel.mkdir.prompt": "New directory name",
  "panel.delete.confirm": "Delete {count} item(s)?",

  "viewer.loading": "Loading…",
  "viewer.close": "Close",
  "viewer.binary": "Binary file ({size} bytes). Hex preview:",
  "viewer.tooLarge": "File too large to view ({size} bytes, limit {limit}).",

  "bookmarks.add": "Add current path to bookmarks",
  "bookmarks.remove": "Remove bookmark {name}",
  "bookmarks.open": "Open {path}",

  "search.title": "Search in {root}",
  "search.pattern": "Pattern (e.g. *.rs or part of a name)",
  "search.caseSensitive": "Case sensitive",
  "search.depth": "Depth",
  "search.run": "Search",
  "search.cancel": "Cancel",
  "search.remoteWarning": "SFTP search over large trees may be slow.",
  "search.empty": "No results.",
  "search.running": "Searching… found {count}",
  "search.doneBase": "Done: {count}",
  "search.doneTruncated": " (limit reached)",
  "search.doneErrors": ", traversal errors: {count}",
  "search.cancelled": "Cancelled. Partially found: {count}",

  "archive.createTitle": "Create archive ({count} items)",
  "archive.extractTitle": "Extract archive",
  "archive.name": "Archive name",
  "archive.formats": "Formats: .zip, .tar, .tar.gz, .tgz",
  "archive.remoteWarning":
    "Archiving a remote tree transits through the local machine and may be slow.",
  "archive.create": "Create",
  "archive.extract": "Extract",
  "archive.unsupportedFormat": "Unsupported format: use .zip, .tar, .tar.gz or .tgz",

  "props.title": "Properties",
  "props.mode": "Permissions (mode)",
  "props.owner": "Owner",
  "props.times": "Times",
  "props.symlink": "Symlink to",
  "props.modeDegraded": "Permissions unavailable on this FS (Windows).",
  "props.ownerDegraded": "Owner/group unavailable on this FS (Windows).",

  "hosts.title": "SSH hosts",
  "hosts.empty": "No hosts — add an entry to ~/.ssh/config.",
  "hosts.check": "Check",
  "hosts.checking": "checking…",
  "hosts.reachable": "reachable",
  "hosts.unreachable": "unreachable",

  "toast.dismiss": "Dismiss notification",
};

/** Полный набор словарей по локали. */
export const messages: Record<Locale, Record<MessageKey, string>> = { ru, en };
