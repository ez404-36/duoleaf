/**
 * Словари локализации Duoleaf (Фаза 6, задача 14).
 *
 * Русский (`ru`) — эталонный словарь: его форма задаёт множество ключей
 * ([`MessageKey`]). Английский (`en`) обязан покрыть те же ключи — иначе
 * typecheck упадёт (`Record<MessageKey, string>`). Это гарантирует отсутствие
 * пропущенных переводов на уровне типов.
 *
 * Плейсхолдеры — `{name}`; подстановка в [`translate`](./translate).
 * Плюрализация количества — ICU-блок `{count, plural, one{...} few{...}
 * many{...} other{...}}` (см. `resolvePlurals` в [`translate`](./translate)).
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

  // Статус-бар (сводка активной панели)
  "status.summary":
    "{selSize} из {totalSize}, файлов: {selFiles} из {totalFiles}, папок: {selDirs} из {totalDirs}",

  // Настройки
  "settings.title": "Настройки",
  "settings.open": "Настройки",
  "settings.tab.general": "Общие",
  "settings.tab.appearance": "Оформление",
  "settings.tab.shortcuts": "Горячие клавиши",
  "settings.tab.fbar": "Панель хоткеев",
  "settings.language": "Язык",
  "settings.theme": "Тема",
  "settings.theme.light": "Светлая",
  "settings.theme.dark": "Тёмная",
  "settings.language.ru": "Русский",
  "settings.language.en": "English",
  "settings.showHidden": "Отображать скрытые папки и файлы",
  "settings.foldersFirst": "Папки всегда сверху",
  "settings.restoreTabsOnStartup": "Сохранять открытые вкладки после перезапуска",
  "settings.close": "Закрыть",

  // Настройки — горячие клавиши (таб «Shortcuts»)
  "settings.shortcuts.action": "Действие",
  "settings.shortcuts.keys": "Комбинации",
  "settings.shortcuts.add": "Добавить комбинацию",
  "settings.shortcuts.remove": "Удалить комбинацию «{combo}»",
  "settings.shortcuts.resetRow": "Сбросить к дефолту",
  "settings.shortcuts.resetAll": "Сбросить все горячие клавиши",
  "settings.shortcuts.capture": "Нажмите сочетание клавиш… (Esc — отмена)",
  "settings.shortcuts.none": "Не назначено",
  "settings.shortcuts.conflict": "Комбинация «{combo}» уже назначена действию «{action}»",
  "settings.shortcuts.action.view": "Просмотр",
  "settings.shortcuts.action.edit": "Редактировать",
  "settings.shortcuts.action.copy": "Копировать",
  "settings.shortcuts.action.move": "Переместить",
  "settings.shortcuts.action.mkdir": "Создать папку",
  "settings.shortcuts.action.delete": "Удалить безвозвратно",
  "settings.shortcuts.action.trash": "В корзину",
  "settings.shortcuts.action.rename": "Переименовать",
  "settings.shortcuts.action.up": "На уровень вверх",
  "settings.shortcuts.action.refresh": "Обновить",
  "settings.shortcuts.action.properties": "Свойства",
  "settings.shortcuts.action.search": "Поиск",
  "settings.shortcuts.action.archive": "Упаковать в архив",
  "settings.shortcuts.action.extract": "Распаковать архив",
  "settings.shortcuts.action.selectAll": "Выделить всё",
  "settings.shortcuts.action.filter": "Фильтр списка",
  "settings.shortcuts.action.newTab": "Новая вкладка",
  "settings.shortcuts.action.closeTab": "Закрыть вкладку",
  "settings.shortcuts.action.nextTab": "Следующая вкладка",
  "settings.shortcuts.action.multiRename": "Групповое переименование",
  "settings.shortcuts.action.clipCopy": "Копировать в буфер",
  "settings.shortcuts.action.clipCut": "Вырезать в буфер",
  "settings.shortcuts.action.clipPaste": "Вставить из буфера",
  "settings.shortcuts.action.hotlist": "Быстрый доступ к путям",

  // Настройки — панель хоткеев (F-bar, таб «Панель хоткеев»)
  "settings.fbar.show": "Показывать панель хоткеев",
  "settings.fbar.count": "Выбрано {count} из {max} действий",
  "settings.fbar.resetAll": "Сбросить набор действий по умолчанию",
  "settings.fbar.activeTitle": "Отображаются в панели",
  "settings.fbar.inactiveTitle": "Не отображаются",
  "settings.fbar.activeEmpty": "Нет отображаемых действий",
  "settings.fbar.inactiveEmpty": "Все действия уже отображаются",
  "settings.fbar.remove": "Убрать «{action}» из панели",
  "settings.fbar.add": "Добавить «{action}» в панель",
  "settings.fbar.moveUp": "Переместить «{action}» выше",
  "settings.fbar.moveDown": "Переместить «{action}» ниже",
  "settings.fbar.reorderHint":
    "Перетащите действие или используйте стрелки, чтобы изменить порядок кнопок",
  "settings.fbar.moved": "«{action}» — позиция {position} из {total}",

  // Общие действия / кнопки
  "action.apply": "Применить",
  "action.cancel": "Отмена",
  "action.close": "Закрыть",
  "action.confirm": "Подтвердить",

  // Панель / менеджер
  "panel.local": "Локальная ФС",
  "panel.mkdir.prompt": "Имя новой директории",
  "panel.delete.confirm":
    "Удалить безвозвратно {count} {count, plural, one{объект} few{объекта} many{объектов} other{объектов}}?",
  "panel.trash.confirm":
    "Переместить в корзину {count} {count, plural, one{объект} few{объекта} many{объектов} other{объектов}}?",
  "panel.trash.unsupported":
    "Корзина недоступна на этой платформе/окружении: {message}. Используйте безвозвратное удаление (F8).",
  "panel.empty": "Директория пуста.",
  "panel.reconnect": "Подключиться",

  // Свободное/общее место ФС источника (показатель в шапке панели)
  "disk.usage": "свободно {free} из {total}",

  // Селектор дисков (кнопки дисков/точек монтирования над путём панели)
  "disk.select": "Выбор диска",
  "disk.selectDrive": "Перейти к {path}",
  "disk.mountDrive": "Подключить «{name}»",
  "disk.mounting": "Подключение…",
  "disk.status.mounted": "Подключён",
  "disk.status.unmounted": "Не подключён",
  "disk.contextMenu.mount": "Смонтировать",
  "disk.contextMenu.unmount": "Размонтировать",

  // Быстрый inline-фильтр списка (по имени)
  "filter.placeholder": "Фильтр (по имени)",
  "filter.label": "Фильтр списка по имени",

  // Вкладки директорий (folder tabs)
  "tabs.new": "Новая вкладка",
  "tabs.close": "Закрыть вкладку",
  "tabs.pin": "Закрепить вкладку",
  "tabs.unpin": "Открепить вкладку",
  "tabs.duplicate": "Дублировать вкладку",

  // Функциональные кнопки панели
  "actions.back": "Назад",
  "actions.forward": "Вперёд",
  "actions.reload": "Обновить",
  "actions.mkdir": "Новая папка",
  "actions.search": "Поиск в этой папке",
  "actions.copy": "Копировать в соседнюю панель",
  "actions.delete": "Удалить безвозвратно",
  "actions.rename": "Переименовать",

  // Контекстное меню (ПКМ по записи)
  "contextMenu.copy": "Копировать",
  "contextMenu.cut": "Вырезать",
  "contextMenu.paste": "Вставить",
  "contextMenu.rename": "Переименовать",
  "contextMenu.trash": "В корзину",
  "contextMenu.deletePermanently": "Удалить безвозвратно",
  "contextMenu.properties": "Свойства",
  "contextMenu.multiRename": "Групповое переименование",
  "contextMenu.copyPath": "Копировать полный путь",
  "contextMenu.pathCopied": "Путь скопирован в буфер обмена",
  "contextMenu.bookmarkAdd": "Добавить в закладки",
  "contextMenu.bookmarkRemove": "Удалить из закладок",

  // Переименование
  "rename.prompt": "Новое имя для «{name}»",

  // Групповое переименование (Multi-Rename Tool)
  "multiRename.title": "Групповое переименование ({count})",
  "multiRename.findLabel": "Найти",
  "multiRename.replaceLabel": "Заменить на",
  "multiRename.regexToggle": "Регулярное выражение",
  "multiRename.caseSensitiveToggle": "Учитывать регистр",
  "multiRename.namePatternLabel": "Шаблон имени ([C] — текущее имя, [N] — счётчик)",
  "multiRename.counterStart": "Счётчик: начало",
  "multiRename.counterStep": "Счётчик: шаг",
  "multiRename.counterDigits": "Счётчик: цифр",
  "multiRename.caseModeLabel": "Регистр",
  "multiRename.caseMode.none": "Без изменений",
  "multiRename.caseMode.upper": "ВЕРХНИЙ",
  "multiRename.caseMode.lower": "нижний",
  "multiRename.applyToExtension": "Применять к расширению",
  "multiRename.previewFrom": "Было",
  "multiRename.previewTo": "Станет",
  "multiRename.conflict": "Конфликт имени: «{name}»",
  "multiRename.invalidRegex": "Некорректное регулярное выражение",
  "multiRename.run": "Выполнить",
  "multiRename.errorFor": "Не удалось переименовать «{name}»: {message}",
  "multiRename.noChanges": "Нет изменений имени.",

  // Диалоги prompt/confirm
  "dialog.ok": "ОК",
  "dialog.cancel": "Отмена",
  "dialog.delete": "Удалить",
  "dialog.rename": "Переименовать",
  "dialog.prompt.label": "Значение",

  // Колонки панели
  "column.name": "Имя",
  "column.size": "Размер",
  "column.perms": "Права",
  "column.mtime": "Изменён",
  "column.menu.open": "Настроить колонки",
  "column.menu.title": "Колонки",
  "column.resize": "Изменить ширину колонки {name}",
  "column.itemCount":
    "{count} {count, plural, one{объект} few{объекта} many{объектов} other{объектов}}",

  // Режим отображения записей (общий на обе панели)
  "viewMode.menu.open": "Режим отображения",
  "viewMode.menu.title": "Отображение",
  "viewMode.list": "Список",
  "viewMode.tree": "Дерево",
  "viewMode.tilesSmall": "Маленькие плитки",
  "viewMode.tilesLarge": "Большие плитки",
  "tree.expand": "Развернуть {name}",
  "tree.collapse": "Свернуть {name}",

  // Строка пути (инпут + автодополнение)
  "path.fieldLabel": "Путь",
  "path.label": "Текущий путь (Enter — перейти)",
  "path.suggest.label": "Директории",

  // Просмотрщик
  "viewer.title": "Просмотр {name}",
  "viewer.loading": "Загрузка…",
  "viewer.close": "Закрыть",
  "viewer.edit": "Редактировать",
  "viewer.imageAlt": "Просмотр изображения",
  "viewer.binary": "Бинарный файл ({size} байт). Hex-превью:",
  "viewer.tooLarge": "Файл слишком большой для просмотра ({size} байт, лимит {limit}).",

  // Редактор F4
  "editor.title": "Редактирование {name}",
  "editor.save": "Сохранить",
  "editor.close": "Закрыть",
  "editor.saveError": "Не удалось сохранить: {message}",
  "editor.unsavedConfirm": "Сохранить перед закрытием?",
  "editor.unsavedYes": "Да",
  "editor.unsavedNo": "Нет",
  "editor.notEditable": "Файл «{name}» нельзя редактировать — открыт для просмотра.",
  "editor.saved": "Файл «{name}» сохранён",

  // Закладки
  "bookmarks.add": "Добавить текущий путь в закладки",
  "bookmarks.addDuplicate": "Путь уже есть в закладках: «{name}»",
  "bookmarks.remove": "Удалить закладку {name}",
  "bookmarks.open": "Открыть {path}",

  // Directory Hotlist (быстрый доступ к путям, Ctrl+D)
  "hotlist.title": "Быстрый доступ к путям",
  "hotlist.open": "Открыть быстрый доступ к путям",
  "hotlist.filter.placeholder": "Фильтр по имени/пути",
  "hotlist.section.bookmarks": "Закладки",
  "hotlist.section.history": "История",
  "hotlist.section.recentFiles": "Недавние файлы",
  "hotlist.empty.bookmarks": "Закладок нет",
  "hotlist.empty.history": "История пуста",
  "hotlist.empty.recentFiles": "Недавних файлов нет",
  "hotlist.recentFiles.opened": "открыт",
  "hotlist.recentFiles.edited": "изменён",
  "hotlist.close": "Закрыть",
  "hotlist.filter.host": "Хост",
  "hotlist.filter.hostAll": "Все хосты",
  "hotlist.filter.disk": "Диск",
  "hotlist.filter.diskAll": "Все диски",

  // Поиск
  "search.title": "Поиск в {root}",
  "search.pattern": "Шаблон (напр. *.rs или часть имени)",
  "search.patternRegex": "Regex (напр. ^lib.*\\.rs$)",
  "search.mode.glob": "Glob",
  "search.mode.regex": "Regex",
  "search.caseSensitive": "Учитывать регистр",
  "search.depth": "Глубина",
  "search.run": "Искать",
  "search.cancel": "Отмена",
  "search.remoteWarning": "Поиск по SFTP на больших деревьях может быть медленным.",
  "search.empty": "Результатов нет.",
  "search.running": "Поиск… найдено {count}",
  "search.doneBase": "Готово: {count}",
  "search.doneTruncated": " (лимит достигнут)",
  "search.doneErrors":
    ", {count} {count, plural, one{ошибка} few{ошибки} many{ошибок} other{ошибок}} обхода",
  "search.cancelled": "Отменено. Частично найдено: {count}",
  "search.errorsToggle": "Показать ошибки обхода",
  "search.errorsHide": "Скрыть ошибки обхода",
  "search.dialogLabel": "Поиск файлов",
  "search.patternLabel": "Шаблон поиска",
  "search.modeLabel": "Режим сопоставления",
  "search.depthLabel": "Максимальная глубина",
  "search.openHit": "Перейти",
  "search.hitProperties": "Свойства",

  // Архивы
  "archive.createTitle":
    "Создать архив ({count} {count, plural, one{объект} few{объекта} many{объектов} other{объектов}})",
  "archive.extractTitle": "Распаковать архив",
  "archive.name": "Имя архива",
  "archive.formats": "Форматы: .zip, .tar, .tar.gz, .tgz",
  "archive.remoteWarning":
    "Архивация remote-дерева идёт транзитом через локальную машину и может быть медленной.",
  "archive.create": "Создать",
  "archive.extract": "Распаковать",

  // Phone Link (передача «телефон ↔ ПК» по QR)
  "phoneLink.open": "Телефон",
  "phoneLink.title": "Передача файлов на телефон",
  "phoneLink.status.running": "Канал запущен ({host})",
  "phoneLink.status.stopped": "Канал остановлен",
  "phoneLink.idle": "нет активности: {secs} с",
  "phoneLink.qrHint": "Отсканируйте QR-код камерой телефона",
  "phoneLink.endpoint": "Адрес",
  "phoneLink.copyUrl": "Копировать ссылку",
  "phoneLink.copied": "Ссылка скопирована",
  "phoneLink.target": "Папка на ПК",
  "phoneLink.applyTarget": "Применить",
  "phoneLink.start": "Запустить",
  "phoneLink.stop": "Остановить",
  "phoneLink.securityWarning":
    "Передача идёт по HTTP без шифрования — используйте только в доверенной домашней сети.",
  "phoneLink.firewallHint":
    "Телефон не подключается? Разрешите Duoleaf в файрволе (Windows) и в доступе к локальной сети (macOS).",
  "phoneLink.targetMissing": "Целевая папка недоступна — выберите другую",
  "phoneLink.transfers": "Передачи",
  "phoneLink.transfers.empty": "Нет передач",
  "phoneLink.upload": "Приём",
  "phoneLink.download": "Отдача",
  "phoneLink.transfer.done": "готово",
  "phoneLink.transfer.failed": "ошибка",
  "phoneLink.uploadDoneToast": "Получен файл «{name}»",
  "phoneLink.uploadFailedToast": "Ошибка приёма «{name}»: {message}",
  "phoneLink.downloadDoneToast": "Файл «{name}» отдан телефону",
  "phoneLink.stopped.idle": "Канал остановлен автоматически (нет активности)",
  "phoneLink.stopped.manual": "Канал остановлен",
  "phoneLink.fingerprint": "Отпечаток сертификата: {fp} — на телефоне при первом заходе подтвердите доверие",
  "phoneLink.phoneShared": "Телефон расшарил папку: {root} — откройте её через селектор «Телефон» в панели",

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

  // Хост-селектор панели (выбор источника: localhost / SSH-хост)
  "hostSelector.label": "Источник панели",
  "hostSelector.open": "Выбрать источник панели",
  "hostSelector.local": "Локальная ФС",
  "hostSelector.phone": "Телефон (расшаренная папка)",
  "hostSelector.empty": "SSH-хостов нет — добавьте запись в ~/.ssh/config.",
  "hostSelector.connecting": "Подключение к {alias}…",
  "hostSelector.connectError": "Не удалось подключиться к {alias}: {message}",

  // Селектор пользователя панели (переключение SSH User для remote; local — заглушка)
  "userSelector.label": "Пользователь сессии",
  "userSelector.open": "Выбрать пользователя",
  "userSelector.unavailableLocal": "Смена пользователя локальной ФС недоступна",
  "userSelector.root": "root",

  // Запрос пароля SSH-хоста (agent/ключ не сработали)
  "passwordPrompt.title": "Пароль для {host}",
  "passwordPrompt.hint":
    "Не удалось войти по ключу/агенту. Введите пароль — он будет сохранён в системном хранилище и использован автоматически при следующих подключениях.",
  "passwordPrompt.inputLabel": "Пароль",
  "passwordPrompt.connect": "Подключиться",
  "passwordPrompt.connecting": "Подключение…",
  "passwordPrompt.saveError": "Не удалось сохранить пароль: {message}",
  "passwordPrompt.authFailed": "Пароль не подошёл. Попробуйте снова.",

  // Ошибки файловых операций (коды `FsErrorCode` с backend). Ключ `other`
  // не используется: для него показывается технический текст самой ошибки
  // (см. `lib/fsErrorText`) — терять диагностическую информацию нельзя.
  "fsError.permissionDenied": "Нет доступа",
  "fsError.notFound": "Путь не найден",
  "fsError.notADirectory": "Это не папка",
  "fsError.alreadyExists": "Уже существует",
  "fsError.directoryNotEmpty": "Папка не пуста",

  // Ошибки SSH (подключение, host-key, инвентарь). Плейсхолдеры подставляются
  // из `params` ошибки (`alias`, `fingerprint`, `knownKeyType`) — без них
  // сообщение потеряло бы конкретику.
  "fsError.sshAuthFailed": "Аутентификация не удалась",
  "fsError.sshHostKeyUnknown": "Ключ хоста неизвестен (отпечаток {fingerprint})",
  "fsError.sshHostKeyChanged":
    "Ключ хоста изменился — возможна атака. Новый отпечаток {fingerprint}, ранее был ключ {knownKeyType}",
  "fsError.sshKeyLoadFailed": "Не удалось загрузить ключ",
  "fsError.sshHostNotFound": "Хост «{alias}» не найден в инвентаре",
  "fsError.sshNoHome": "Не удалось определить домашнюю директорию",
  "fsError.sshInvalidAlias":
    "Некорректное имя хоста «{alias}»: недопустимы пробелы и символы * ? !",
  "fsError.sshAliasExists": "Хост «{alias}» уже существует",
  "fsError.sshAliasNotFound": "Хост «{alias}» не найден",

  // Ошибки архивации
  "fsError.archiveUnknownFormat":
    "Нераспознанный формат архива «{name}» — используйте .zip, .tar, .tar.gz или .tgz",
  "fsError.archiveSourceMissing": "Источник «{path}» не найден",
  "fsError.archiveUnsafeEntry":
    "Архив содержит небезопасный путь «{path}» — распаковка отменена",

  // Ошибки поиска
  "fsError.searchInvalidPattern": "Неверный шаблон поиска",

  // Ошибки Phone Link
  "fsError.phoneLinkAlreadyRunning": "Канал связи с телефоном уже запущен",
  "fsError.phoneLinkNoNetwork": "Не найден сетевой адрес для QR-кода",
  "fsError.phoneLinkStartFailed": "Не удалось запустить канал связи с телефоном",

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

  "status.summary":
    "{selSize} of {totalSize}, files: {selFiles} of {totalFiles}, folders: {selDirs} of {totalDirs}",

  "settings.title": "Settings",
  "settings.open": "Settings",
  "settings.tab.general": "General",
  "settings.tab.appearance": "Appearance",
  "settings.tab.shortcuts": "Shortcuts",
  "settings.tab.fbar": "F-bar",
  "settings.language": "Language",
  "settings.theme": "Theme",
  "settings.theme.light": "Light",
  "settings.theme.dark": "Dark",
  "settings.language.ru": "Русский",
  "settings.language.en": "English",
  "settings.showHidden": "Show hidden files and folders",
  "settings.foldersFirst": "Always show folders first",
  "settings.restoreTabsOnStartup": "Restore open tabs on restart",
  "settings.close": "Close",

  // Settings — keyboard shortcuts (Shortcuts tab)
  "settings.shortcuts.action": "Action",
  "settings.shortcuts.keys": "Shortcuts",
  "settings.shortcuts.add": "Add shortcut",
  "settings.shortcuts.remove": "Remove shortcut “{combo}”",
  "settings.shortcuts.resetRow": "Reset to default",
  "settings.shortcuts.resetAll": "Reset all shortcuts",
  "settings.shortcuts.capture": "Press a key combination… (Esc to cancel)",
  "settings.shortcuts.none": "Unassigned",
  "settings.shortcuts.conflict": "Shortcut “{combo}” is already assigned to “{action}”",
  "settings.shortcuts.action.view": "View",
  "settings.shortcuts.action.edit": "Edit",
  "settings.shortcuts.action.copy": "Copy",
  "settings.shortcuts.action.move": "Move",
  "settings.shortcuts.action.mkdir": "Create folder",
  "settings.shortcuts.action.delete": "Delete permanently",
  "settings.shortcuts.action.trash": "Move to trash",
  "settings.shortcuts.action.rename": "Rename",
  "settings.shortcuts.action.up": "Go up",
  "settings.shortcuts.action.refresh": "Refresh",
  "settings.shortcuts.action.properties": "Properties",
  "settings.shortcuts.action.search": "Search",
  "settings.shortcuts.action.archive": "Create archive",
  "settings.shortcuts.action.extract": "Extract archive",
  "settings.shortcuts.action.selectAll": "Select all",
  "settings.shortcuts.action.filter": "Filter list",
  "settings.shortcuts.action.newTab": "New tab",
  "settings.shortcuts.action.closeTab": "Close tab",
  "settings.shortcuts.action.nextTab": "Next tab",
  "settings.shortcuts.action.multiRename": "Multi-rename",
  "settings.shortcuts.action.clipCopy": "Copy to clipboard",
  "settings.shortcuts.action.clipCut": "Cut to clipboard",
  "settings.shortcuts.action.clipPaste": "Paste from clipboard",
  "settings.shortcuts.action.hotlist": "Directory hotlist",

  // Settings — function key bar (F-bar tab)
  "settings.fbar.show": "Show function key bar",
  "settings.fbar.count": "{count} of {max} actions selected",
  "settings.fbar.resetAll": "Reset to default actions",
  "settings.fbar.activeTitle": "Shown in the bar",
  "settings.fbar.inactiveTitle": "Not shown",
  "settings.fbar.activeEmpty": "No actions shown",
  "settings.fbar.inactiveEmpty": "All actions are already shown",
  "settings.fbar.remove": "Remove “{action}” from the bar",
  "settings.fbar.add": "Add “{action}” to the bar",
  "settings.fbar.moveUp": "Move “{action}” up",
  "settings.fbar.moveDown": "Move “{action}” down",
  "settings.fbar.reorderHint": "Drag an action or use the arrows to change the button order",
  "settings.fbar.moved": "“{action}” — position {position} of {total}",

  "action.apply": "Apply",
  "action.cancel": "Cancel",
  "action.close": "Close",
  "action.confirm": "Confirm",

  "panel.local": "Local FS",
  "panel.mkdir.prompt": "New directory name",
  "panel.delete.confirm":
    "Permanently delete {count} {count, plural, one{item} other{items}}?",
  "panel.trash.confirm":
    "Move {count} {count, plural, one{item} other{items}} to trash?",
  "panel.trash.unsupported":
    "Trash is unavailable on this platform/environment: {message}. Use permanent delete (F8) instead.",
  "panel.empty": "Directory is empty.",
  "panel.reconnect": "Connect",

  "disk.usage": "{free} free of {total}",

  "disk.select": "Select drive",
  "disk.selectDrive": "Go to {path}",
  "disk.mountDrive": "Mount \"{name}\"",
  "disk.mounting": "Mounting…",
  "disk.status.mounted": "Mounted",
  "disk.status.unmounted": "Not mounted",
  "disk.contextMenu.mount": "Mount",
  "disk.contextMenu.unmount": "Unmount",

  "filter.placeholder": "Filter (by name)",
  "filter.label": "Filter list by name",

  "tabs.new": "New tab",
  "tabs.close": "Close tab",
  "tabs.pin": "Pin tab",
  "tabs.unpin": "Unpin tab",
  "tabs.duplicate": "Duplicate tab",

  "actions.back": "Back",
  "actions.forward": "Forward",
  "actions.reload": "Reload",
  "actions.mkdir": "New folder",
  "actions.search": "Search in this folder",
  "actions.copy": "Copy to the other panel",
  "actions.delete": "Delete permanently",
  "actions.rename": "Rename",

  "contextMenu.copy": "Copy",
  "contextMenu.cut": "Cut",
  "contextMenu.paste": "Paste",
  "contextMenu.rename": "Rename",
  "contextMenu.trash": "Move to trash",
  "contextMenu.deletePermanently": "Delete permanently",
  "contextMenu.properties": "Properties",
  "contextMenu.multiRename": "Multi-rename",
  "contextMenu.copyPath": "Copy full path",
  "contextMenu.pathCopied": "Path copied to clipboard",
  "contextMenu.bookmarkAdd": "Add to bookmarks",
  "contextMenu.bookmarkRemove": "Remove from bookmarks",

  "rename.prompt": "New name for “{name}”",

  "multiRename.title": "Multi-Rename Tool ({count})",
  "multiRename.findLabel": "Find",
  "multiRename.replaceLabel": "Replace with",
  "multiRename.regexToggle": "Regular expression",
  "multiRename.caseSensitiveToggle": "Case sensitive",
  "multiRename.namePatternLabel": "Name pattern ([C] — current name, [N] — counter)",
  "multiRename.counterStart": "Counter: start",
  "multiRename.counterStep": "Counter: step",
  "multiRename.counterDigits": "Counter: digits",
  "multiRename.caseModeLabel": "Case",
  "multiRename.caseMode.none": "Unchanged",
  "multiRename.caseMode.upper": "UPPERCASE",
  "multiRename.caseMode.lower": "lowercase",
  "multiRename.applyToExtension": "Apply to extension",
  "multiRename.previewFrom": "From",
  "multiRename.previewTo": "To",
  "multiRename.conflict": "Name conflict: “{name}”",
  "multiRename.invalidRegex": "Invalid regular expression",
  "multiRename.run": "Run",
  "multiRename.errorFor": "Failed to rename “{name}”: {message}",
  "multiRename.noChanges": "No name changes.",

  "dialog.ok": "OK",
  "dialog.cancel": "Cancel",
  "dialog.delete": "Delete",
  "dialog.rename": "Rename",
  "dialog.prompt.label": "Value",

  "column.name": "Name",
  "column.size": "Size",
  "column.perms": "Perms",
  "column.mtime": "Modified",
  "column.menu.open": "Configure columns",
  "column.menu.title": "Columns",
  "column.resize": "Resize {name} column",
  "column.itemCount": "{count} {count, plural, one{item} other{items}}",

  "viewMode.menu.open": "View mode",
  "viewMode.menu.title": "View",
  "viewMode.list": "List",
  "viewMode.tree": "Tree",
  "viewMode.tilesSmall": "Small tiles",
  "viewMode.tilesLarge": "Large tiles",
  "tree.expand": "Expand {name}",
  "tree.collapse": "Collapse {name}",

  "path.fieldLabel": "Path",
  "path.label": "Current path (Enter to go)",
  "path.suggest.label": "Folders",

  "viewer.title": "Viewing {name}",
  "viewer.loading": "Loading…",
  "viewer.close": "Close",
  "viewer.edit": "Edit",
  "viewer.imageAlt": "Image preview",
  "viewer.binary": "Binary file ({size} bytes). Hex preview:",
  "viewer.tooLarge": "File too large to view ({size} bytes, limit {limit}).",

  // Editor (F4)
  "editor.title": "Editing {name}",
  "editor.save": "Save",
  "editor.close": "Close",
  "editor.saveError": "Failed to save: {message}",
  "editor.unsavedConfirm": "Save before closing?",
  "editor.unsavedYes": "Yes",
  "editor.unsavedNo": "No",
  "editor.notEditable": "File “{name}” is not editable — opened for viewing.",
  "editor.saved": "File “{name}” saved",

  "bookmarks.add": "Add current path to bookmarks",
  "bookmarks.addDuplicate": "Path is already bookmarked: “{name}”",
  "bookmarks.remove": "Remove bookmark {name}",
  "bookmarks.open": "Open {path}",

  "hotlist.title": "Directory hotlist",
  "hotlist.open": "Open directory hotlist",
  "hotlist.filter.placeholder": "Filter by name/path",
  "hotlist.section.bookmarks": "Bookmarks",
  "hotlist.section.history": "History",
  "hotlist.section.recentFiles": "Recent files",
  "hotlist.empty.bookmarks": "No bookmarks",
  "hotlist.empty.history": "History is empty",
  "hotlist.empty.recentFiles": "No recent files",
  "hotlist.recentFiles.opened": "opened",
  "hotlist.recentFiles.edited": "edited",
  "hotlist.close": "Close",
  "hotlist.filter.host": "Host",
  "hotlist.filter.hostAll": "All hosts",
  "hotlist.filter.disk": "Disk",
  "hotlist.filter.diskAll": "All disks",

  "search.title": "Search in {root}",
  "search.pattern": "Pattern (e.g. *.rs or part of a name)",
  "search.patternRegex": "Regex (e.g. ^lib.*\\.rs$)",
  "search.mode.glob": "Glob",
  "search.mode.regex": "Regex",
  "search.caseSensitive": "Case sensitive",
  "search.depth": "Depth",
  "search.run": "Search",
  "search.cancel": "Cancel",
  "search.remoteWarning": "SFTP search over large trees may be slow.",
  "search.empty": "No results.",
  "search.running": "Searching… found {count}",
  "search.doneBase": "Done: {count}",
  "search.doneTruncated": " (limit reached)",
  "search.doneErrors": ", {count} traversal {count, plural, one{error} other{errors}}",
  "search.cancelled": "Cancelled. Partially found: {count}",
  "search.errorsToggle": "Show traversal errors",
  "search.errorsHide": "Hide traversal errors",
  "search.dialogLabel": "File search",
  "search.patternLabel": "Search pattern",
  "search.modeLabel": "Match mode",
  "search.depthLabel": "Maximum depth",
  "search.openHit": "Go to",
  "search.hitProperties": "Properties",

  "archive.createTitle":
    "Create archive ({count} {count, plural, one{item} other{items}})",
  "archive.extractTitle": "Extract archive",
  "archive.name": "Archive name",
  "archive.formats": "Formats: .zip, .tar, .tar.gz, .tgz",
  "archive.remoteWarning":
    "Archiving a remote tree transits through the local machine and may be slow.",
  "archive.create": "Create",
  "archive.extract": "Extract",

  // Phone Link (phone ↔ PC transfer via QR)
  "phoneLink.open": "Phone",
  "phoneLink.title": "Phone file transfer",
  "phoneLink.status.running": "Channel is running ({host})",
  "phoneLink.status.stopped": "Channel is stopped",
  "phoneLink.idle": "idle: {secs}s",
  "phoneLink.qrHint": "Scan the QR code with your phone camera",
  "phoneLink.endpoint": "Address",
  "phoneLink.copyUrl": "Copy link",
  "phoneLink.copied": "Link copied",
  "phoneLink.target": "Folder on this PC",
  "phoneLink.applyTarget": "Apply",
  "phoneLink.start": "Start",
  "phoneLink.stop": "Stop",
  "phoneLink.securityWarning":
    "Transfer uses unencrypted HTTP — use it in a trusted home network only.",
  "phoneLink.firewallHint":
    "Phone can't connect? Allow Duoleaf in the firewall (Windows) and local network access (macOS).",
  "phoneLink.targetMissing": "Target folder is unavailable — choose another one",
  "phoneLink.transfers": "Transfers",
  "phoneLink.transfers.empty": "No transfers",
  "phoneLink.upload": "Receive",
  "phoneLink.download": "Send",
  "phoneLink.transfer.done": "done",
  "phoneLink.transfer.failed": "failed",
  "phoneLink.uploadDoneToast": "Received file “{name}”",
  "phoneLink.uploadFailedToast": "Failed to receive “{name}”: {message}",
  "phoneLink.downloadDoneToast": "File “{name}” sent to phone",
  "phoneLink.stopped.idle": "Channel stopped automatically (no activity)",
  "phoneLink.stopped.manual": "Channel stopped",
  "phoneLink.fingerprint": "Certificate fingerprint: {fp} — confirm trust on the phone at first visit",
  "phoneLink.phoneShared": "Phone shared folder: {root} — open it via the “Phone” selector in the panel",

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

  "hostSelector.label": "Panel source",
  "hostSelector.open": "Choose panel source",
  "hostSelector.local": "Local FS",
  "hostSelector.phone": "Phone (shared folder)",
  "hostSelector.empty": "No SSH hosts — add an entry to ~/.ssh/config.",
  "hostSelector.connecting": "Connecting to {alias}…",
  "hostSelector.connectError": "Failed to connect to {alias}: {message}",

  "userSelector.label": "Session user",
  "userSelector.open": "Choose user",
  "userSelector.unavailableLocal": "Switching local FS user is unavailable",
  "userSelector.root": "root",

  "passwordPrompt.title": "Password for {host}",
  "passwordPrompt.hint":
    "Key/agent authentication failed. Enter a password — it will be saved in the system keychain and used automatically for future connections.",
  "passwordPrompt.inputLabel": "Password",
  "passwordPrompt.connect": "Connect",
  "passwordPrompt.connecting": "Connecting…",
  "passwordPrompt.saveError": "Failed to save password: {message}",
  "passwordPrompt.authFailed": "Password rejected. Please try again.",

  "fsError.permissionDenied": "Access denied",
  "fsError.notFound": "Path not found",
  "fsError.notADirectory": "Not a folder",
  "fsError.alreadyExists": "Already exists",
  "fsError.directoryNotEmpty": "Folder is not empty",

  "fsError.sshAuthFailed": "Authentication failed",
  "fsError.sshHostKeyUnknown": "Host key is unknown (fingerprint {fingerprint})",
  "fsError.sshHostKeyChanged":
    "Host key has changed — possible attack. New fingerprint {fingerprint}, previously {knownKeyType}",
  "fsError.sshKeyLoadFailed": "Failed to load the key",
  "fsError.sshHostNotFound": "Host “{alias}” is not in the inventory",
  "fsError.sshNoHome": "Could not determine the home directory",
  "fsError.sshInvalidAlias": "Invalid host name “{alias}”: spaces and * ? ! are not allowed",
  "fsError.sshAliasExists": "Host “{alias}” already exists",
  "fsError.sshAliasNotFound": "Host “{alias}” not found",

  "fsError.archiveUnknownFormat":
    "Unrecognised archive format “{name}” — use .zip, .tar, .tar.gz or .tgz",
  "fsError.archiveSourceMissing": "Source “{path}” not found",
  "fsError.archiveUnsafeEntry":
    "The archive contains an unsafe path “{path}” — extraction cancelled",

  "fsError.searchInvalidPattern": "Invalid search pattern",

  // Phone Link errors
  "fsError.phoneLinkAlreadyRunning": "The phone link channel is already running",
  "fsError.phoneLinkNoNetwork": "No network address found for the QR code",
  "fsError.phoneLinkStartFailed": "Failed to start the phone link channel",

  "toast.dismiss": "Dismiss notification",
};

/** Полный набор словарей по локали. */
export const messages: Record<Locale, Record<MessageKey, string>> = { ru, en };
