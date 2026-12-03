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

  // Настройки — обновления
  "settings.updates.title": "Обновления",
  "settings.updates.check": "Проверить обновления",
  "settings.updates.currentVersion": "Текущая версия: {version}",
  "settings.updates.upToDate": "Установлена актуальная версия",

  // Обновление приложения
  "update.available": "Доступно обновление",
  "update.title": "Обновление Duoleaf",
  "update.releaseNotes": "Что нового",
  "update.openReleasePage": "Страница релиза на GitHub",
  "update.checking": "Проверка…",
  "update.downloading": "Загрузка {percent}%",
  "update.installing": "Установка…",
  "update.install": "Обновить",
  "update.retry": "Повторить",
  "update.later": "Позже",
  "update.error": "Ошибка обновления",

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
  "settings.shortcuts.action.delete": "Удалить",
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
  "settings.shortcuts.action.switchPanel": "Переключить панель",
  "settings.shortcuts.action.focusLeftPanel": "Левая панель",
  "settings.shortcuts.action.focusRightPanel": "Правая панель",
  "settings.shortcuts.action.multiRename": "Групповое переименование",
  "settings.shortcuts.action.clipCopy": "Копировать в буфер",
  "settings.shortcuts.action.clipCut": "Вырезать в буфер",
  "settings.shortcuts.action.clipPaste": "Вставить из буфера",
  "settings.shortcuts.action.hotlist": "Избранное",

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
  "panel.remoteHomeDegraded":
    "Не удалось определить домашнюю директорию {alias} — открыта корневая папка",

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
  "transfer.title": "Передача",
  "transfer.copy": "Копирование",
  "transfer.move": "Перемещение",
  "transfer.fileCounter": "Файл {current} из {total}",
  "transfer.progress": "{transferred} из {total}",
  "transfer.transferred": "Передано: {transferred}",
  "transfer.cancel": "Отменить",
  // Плашка над целью drag-and-drop: действие + цель, чип Shift — альтернатива.
  "dnd.title": "Выбор действия",
  "dnd.targetDirPrefix": "В папку:",
  "dnd.fileOne": "файл",
  "dnd.fileFew": "файла",
  "dnd.fileMany": "файлов",
  "dnd.fileOther": "файла",
  "dnd.folderOne": "папка",
  "dnd.folderFew": "папки",
  "dnd.folderMany": "папок",
  "dnd.folderOther": "папок",
  "dnd.copy": "Копировать",
  "dnd.move": "Переместить",
  "dnd.link": "Создать ссылку",

  // Телефон по USB (MTP)
  "mtp.devices": "Устройства",
  "mtp.extract": "Извлечь",
  "mtp.noDevices": "Телефоны не найдены",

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
  "actions.delete": "Удалить",
  "actions.rename": "Переименовать",

  // Контекстное меню (ПКМ по записи)
  "contextMenu.copy": "Копировать",
  "contextMenu.open": "Открыть",
  "contextMenu.openDefault": "По умолчанию",
  "contextMenu.openInNewTab": "Открыть в новой вкладке",
  "contextMenu.openWith": "Открыть с помощью",
  "contextMenu.viewInApp": "Просмотр",
  "contextMenu.cut": "Вырезать",
  "contextMenu.paste": "Вставить",
  "contextMenu.rename": "Переименовать",
  "contextMenu.trash": "В корзину",
  "contextMenu.delete": "Удалить",
  "contextMenu.deletePermanently": "Безвозвратно",
  "contextMenu.properties": "Свойства",
  "contextMenu.archiveCreate": "Архивировать",
  "contextMenu.archiveExtract": "Распаковать",
  "contextMenu.multiRename": "Групповое переименование",
  "contextMenu.copyPath": "Копировать полный путь",
  "contextMenu.selectAll": "Выделить всё",
  "contextMenu.createFolder": "Создать папку",
  "contextMenu.openInTerminal": "Открыть в терминале",
  "contextMenu.pathCopied": "Путь скопирован в буфер обмена",
  "contextMenu.bookmarkAdd": "Добавить в закладки",
  "contextMenu.bookmarkRemove": "Удалить из закладок",
  "contextMenu.dirCount":
    "{count} {count, plural, one{папка} few{папки} many{папок} other{папки}}",
  "contextMenu.fileCount":
    "{count} {count, plural, one{файл} few{файла} many{файлов} other{файлов}}",

  // Переименование
  "rename.prompt": "Новое имя для «{name}»",

  // Выбор приложения для «Открыть с помощью»
  "applicationPicker.ariaLabel": "Выбор приложения",
  "applicationPicker.title": "Открыть «{name}» с помощью",
  "applicationPicker.searchLabel": "Поиск программы",
  "applicationPicker.searchPlaceholder": "Введите название программы",
  "applicationPicker.listLabel": "Установленные программы",
  "applicationPicker.loadError": "Не удалось получить список программ.",
  "applicationPicker.empty": "Программы не найдены.",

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
  "dialog.close": "Закрыть",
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
  "favorite.add": "Добавить «{name}» в избранное",
  "favorite.remove": "Удалить «{name}» из избранного",

  // Быстрый доступ: избранное и история — отдельные модалки.
  "hotlist.favorites.title": "Избранное",
  "hotlist.favorites.open": "Открыть избранное",
  "hotlist.favorites.emptyFolders": "Избранных папок нет",
  "hotlist.favorites.emptyFiles": "Избранных файлов нет",
  "hotlist.history.title": "История",
  "hotlist.history.open": "Открыть историю",
  "hotlist.history.emptyFolders": "История папок пуста",
  "hotlist.history.emptyFiles": "История файлов пуста",
  "hotlist.tab.folders": "Папки",
  "hotlist.tab.files": "Файлы",
  "hotlist.filter.placeholder": "Фильтр по имени/пути",
  "hotlist.recentFiles.opened": "открыт",
  "hotlist.recentFiles.edited": "изменён",
  "hotlist.recentFiles.deleted": "удалён",
  "hotlist.recentFiles.moved": "перемещён",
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

  // Duoleaf Link (передача «устройство ↔ ПК» по QR; историческое имя — Phone Link)
  "duoleafLink.open": "Duoleaf Link",
  "duoleafLink.title": "Передача файлов с устройства",
  "duoleafLink.status.running": "Канал запущен ({host})",
  "duoleafLink.status.stopped": "Канал остановлен",
  "duoleafLink.idle": "нет активности: {secs} с",
  "duoleafLink.qrHint": "Отсканируйте QR-код камерой устройства",
  "duoleafLink.endpoint": "Адрес",
  "duoleafLink.copyUrl": "Копировать ссылку",
  "duoleafLink.copied": "Ссылка скопирована",
  "duoleafLink.tv.title": "Телевизор",
  "duoleafLink.tv.hint":
    "Откройте адрес /tv в браузере телевизора и введите код сопряжения",
  "duoleafLink.tv.url": "Адрес телевизора",
  "duoleafLink.tv.code": "Код сопряжения",
  "duoleafLink.target": "Папка на ПК",
  "duoleafLink.targetHistory": "Последние папки приёма",
  "duoleafLink.port": "Порт веб-интерфейса",
  "duoleafLink.portAuto": "пусто — авто",
  "duoleafLink.portInvalid": "Порт: число от 1024 до 65535 или пусто (авто)",
  "duoleafLink.applyTarget": "Применить",
  "duoleafLink.start": "Запустить",
  "duoleafLink.stop": "Остановить",
  "duoleafLink.securityWarning":
    "Передача идёт по HTTPS с самоподписанным сертификатом — подтвердите его отпечаток на устройстве и используйте канал только в доверенной домашней сети.",
  "duoleafLink.firewallHint":
    "Устройство не подключается? Разрешите Duoleaf в файрволе (Windows) и в доступе к локальной сети (macOS).",
  "duoleafLink.targetMissing": "Целевая папка недоступна — выберите другую",
  "duoleafLink.transfers": "Передачи",
  "duoleafLink.transfers.empty": "Нет передач",
  "duoleafLink.upload": "Приём",
  "duoleafLink.download": "Отдача",
  "duoleafLink.transfer.done": "готово",
  "duoleafLink.transfer.failed": "ошибка",
  "duoleafLink.uploadDoneToast": "Получен файл «{name}»",
  "duoleafLink.uploadFailedToast": "Ошибка приёма «{name}»: {message}",
  "duoleafLink.downloadDoneToast": "Файл «{name}» отдан устройству",
  "duoleafLink.stopped.idle": "Канал остановлен автоматически (нет активности)",
  "duoleafLink.stopped.manual": "Канал остановлен",
  "duoleafLink.fingerprint": "Отпечаток сертификата: {fp} — на устройстве при первом заходе подтвердите доверие",
  "duoleafLink.deviceShared": "Устройство расшарило папку: {root} — откройте её через селектор «Duoleaf Link» в панели",
  "duoleafLink.settings.autostart": "Запускать канал при старте приложения",
  "duoleafLink.log.title": "Журнал активности",
  "duoleafLink.log.empty": "Нет запросов",
  "duoleafLink.manual.title": "Как подключить устройство",
  "duoleafLink.manual.step1": "Выберите папку на ПК и запустите канал.",
  "duoleafLink.manual.step2": "Отсканируйте QR камерой устройства и подтвердите отпечаток сертификата.",
  "duoleafLink.manual.step3": "Выберите файлы на устройстве и отправьте их; при необходимости уберите лишние до отправки.",
  "duoleafLink.manual.tokenHint":
    "Токен существует только в текущей сессии и передается в фрагменте QR-ссылки; он не уходит в HTTP-запросы. Остановка канала делает старую ссылку недействительной.",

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
  "hostSelector.device": "Устройство (расшаренная папка)",
  "hostSelector.empty": "SSH-хостов нет — добавьте запись в ~/.ssh/config.",
  "hostSelector.connecting": "Подключение к {alias}…",
  "hostSelector.cancel": "Отмена",
  "hostSelector.connectError": "Не удалось подключиться к {alias}: {message}",
  "hostSelector.connectSsh": "Подключиться по SSH",

  // Сайдбар панели (дефолтные папки, стиль проводника Linux)
  "sidebar.label": "Дефолтные папки",
  "sidebar.toggle": "Показать/скрыть боковую панель",
  "sidebar.hide": "Скрыть боковую панель",
  "sidebar.home": "Домашняя папка",
  "sidebar.documents": "Документы",
  "sidebar.downloads": "Загрузки",
  "sidebar.music": "Музыка",
  "sidebar.pictures": "Изображения",
  "sidebar.videos": "Видео",

  "sshConnect.title": "Подключиться по SSH",
  "sshConnect.user": "Пользователь",
  "sshConnect.host": "IP или адрес",
  "sshConnect.port": "Порт (опционально)",
  "sshConnect.password": "Пароль (опционально)",
  "sshConnect.connect": "Подключиться",
  "sshConnect.connecting": "Подключение…",
  "sshConnect.userRequired": "Введите пользователя",
  "sshConnect.hostRequired": "Введите IP или адрес",
  "sshConnect.invalidValue": "Значение не должно содержать пробелы, * или ?",
  "sshConnect.portInvalid": "Порт — число от 1 до 65535",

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

  // Ошибки Duoleaf Link
  "fsError.duoleafLinkAlreadyRunning": "Канал Duoleaf Link уже запущен",
  "fsError.duoleafLinkNoNetwork": "Не найден сетевой адрес для QR-кода",
  "fsError.duoleafLinkStartFailed": "Не удалось запустить канал Duoleaf Link",
  "fsError.duoleafLinkPortInUse":
    "Порт {port} занят другим приложением — очистите поле порта, чтобы ОС выбрала свободный",
  "fsError.duoleafLinkInvalidPort":
    "Порт {port} вне диапазона 1024–65535 — очистите поле порта для авто",
  "fsError.mtpDeviceBusy": "Телефон занят другим приложением",
  "fsError.mtpDeviceGone": "Телефон отключён",
  "fsError.mtpExclusiveAccess":
    "ОС не даёт открыть USB-устройство. Закройте процесс, который его использует.",
  "fsError.insufficientStorage": "Недостаточно места в хранилище телефона",
  "fsError.invalidPath": "Некорректный путь телефона",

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

  // Settings — updates
  "settings.updates.title": "Updates",
  "settings.updates.check": "Check for updates",
  "settings.updates.currentVersion": "Current version: {version}",
  "settings.updates.upToDate": "You are using the latest version",

  // App update
  "update.available": "Update available",
  "update.title": "Duoleaf update",
  "update.releaseNotes": "What’s new",
  "update.openReleasePage": "Release page on GitHub",
  "update.checking": "Checking…",
  "update.downloading": "Downloading {percent}%",
  "update.installing": "Installing…",
  "update.install": "Update",
  "update.retry": "Retry",
  "update.later": "Later",
  "update.error": "Update error",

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
  "settings.shortcuts.action.delete": "Delete",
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
  "settings.shortcuts.action.switchPanel": "Switch panel",
  "settings.shortcuts.action.focusLeftPanel": "Left panel",
  "settings.shortcuts.action.focusRightPanel": "Right panel",
  "settings.shortcuts.action.multiRename": "Multi-rename",
  "settings.shortcuts.action.clipCopy": "Copy to clipboard",
  "settings.shortcuts.action.clipCut": "Cut to clipboard",
  "settings.shortcuts.action.clipPaste": "Paste from clipboard",
  "settings.shortcuts.action.hotlist": "Favorites",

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
  "panel.remoteHomeDegraded":
    "Could not determine the home directory of {alias} — opened the root folder",

  "disk.usage": "{free} free of {total}",

  "disk.select": "Select drive",
  "disk.selectDrive": "Go to {path}",
  "disk.mountDrive": "Mount \"{name}\"",
  "disk.mounting": "Mounting…",
  "disk.status.mounted": "Mounted",
  "disk.status.unmounted": "Not mounted",
  "disk.contextMenu.mount": "Mount",
  "disk.contextMenu.unmount": "Unmount",
  "transfer.title": "Transfer",
  "transfer.copy": "Copy",
  "transfer.move": "Move",
  "transfer.fileCounter": "File {current} of {total}",
  "transfer.progress": "{transferred} of {total}",
  "transfer.transferred": "Transferred: {transferred}",
  "transfer.cancel": "Cancel",
  // Drop-hint plate: action + target, Shift chip is the alternative action.
  "dnd.title": "Choose action",
  "dnd.targetDirPrefix": "Into folder:",
  "dnd.fileOne": "file",
  "dnd.fileFew": "files",
  "dnd.fileMany": "files",
  "dnd.fileOther": "files",
  "dnd.folderOne": "folder",
  "dnd.folderFew": "folders",
  "dnd.folderMany": "folders",
  "dnd.folderOther": "folders",
  "dnd.copy": "Copy",
  "dnd.move": "Move",
  "dnd.link": "Create link",

  "mtp.devices": "Devices",
  "mtp.extract": "Eject",
  "mtp.noDevices": "No phones found",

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
  "actions.delete": "Delete",
  "actions.rename": "Rename",

  "contextMenu.copy": "Copy",
  "contextMenu.open": "Open",
  "contextMenu.openDefault": "Default app",
  "contextMenu.openInNewTab": "Open in new tab",
  "contextMenu.openWith": "Open with",
  "contextMenu.viewInApp": "View",
  "contextMenu.cut": "Cut",
  "contextMenu.paste": "Paste",
  "contextMenu.rename": "Rename",
  "contextMenu.trash": "Move to trash",
  "contextMenu.delete": "Delete",
  "contextMenu.deletePermanently": "Permanently",
  "contextMenu.properties": "Properties",
  "contextMenu.archiveCreate": "Archive",
  "contextMenu.archiveExtract": "Extract",
  "contextMenu.multiRename": "Multi-rename",
  "contextMenu.copyPath": "Copy full path",
  "contextMenu.selectAll": "Select all",
  "contextMenu.createFolder": "Create folder",
  "contextMenu.openInTerminal": "Open in terminal",
  "contextMenu.pathCopied": "Path copied to clipboard",
  "contextMenu.bookmarkAdd": "Add to bookmarks",
  "contextMenu.bookmarkRemove": "Remove from bookmarks",
  "contextMenu.dirCount": "{count} {count, plural, one{folder} other{folders}}",
  "contextMenu.fileCount": "{count} {count, plural, one{file} other{files}}",

  "rename.prompt": "New name for “{name}”",

  "applicationPicker.ariaLabel": "Application picker",
  "applicationPicker.title": "Open “{name}” with",
  "applicationPicker.searchLabel": "Search apps",
  "applicationPicker.searchPlaceholder": "Type an app name",
  "applicationPicker.listLabel": "Installed applications",
  "applicationPicker.loadError": "The application list is unavailable.",
  "applicationPicker.empty": "No applications found.",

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
  "dialog.close": "Close",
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
  "favorite.add": "Add “{name}” to favorites",
  "favorite.remove": "Remove “{name}” from favorites",

  "hotlist.favorites.title": "Favorites",
  "hotlist.favorites.open": "Open favorites",
  "hotlist.favorites.emptyFolders": "No favorite folders",
  "hotlist.favorites.emptyFiles": "No favorite files",
  "hotlist.history.title": "History",
  "hotlist.history.open": "Open history",
  "hotlist.history.emptyFolders": "Folder history is empty",
  "hotlist.history.emptyFiles": "File history is empty",
  "hotlist.tab.folders": "Folders",
  "hotlist.tab.files": "Files",
  "hotlist.filter.placeholder": "Filter by name/path",
  "hotlist.recentFiles.opened": "opened",
  "hotlist.recentFiles.edited": "edited",
  "hotlist.recentFiles.deleted": "deleted",
  "hotlist.recentFiles.moved": "moved",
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

  // Duoleaf Link (device ↔ PC transfer via QR; historical name — Phone Link)
  "duoleafLink.open": "Duoleaf Link",
  "duoleafLink.title": "Device file transfer",
  "duoleafLink.status.running": "Channel is running ({host})",
  "duoleafLink.status.stopped": "Channel is stopped",
  "duoleafLink.idle": "idle: {secs}s",
  "duoleafLink.qrHint": "Scan the QR code with your device camera",
  "duoleafLink.endpoint": "Address",
  "duoleafLink.copyUrl": "Copy link",
  "duoleafLink.copied": "Link copied",
  "duoleafLink.tv.title": "TV",
  "duoleafLink.tv.hint": "Open the /tv address in the TV browser and enter the pairing code",
  "duoleafLink.tv.url": "TV address",
  "duoleafLink.tv.code": "Pairing code",
  "duoleafLink.target": "Folder on this PC",
  "duoleafLink.targetHistory": "Recent target folders",
  "duoleafLink.port": "Web interface port",
  "duoleafLink.portAuto": "empty — auto",
  "duoleafLink.portInvalid": "Port: a number from 1024 to 65535, or empty for auto",
  "duoleafLink.applyTarget": "Apply",
  "duoleafLink.start": "Start",
  "duoleafLink.stop": "Stop",
  "duoleafLink.securityWarning":
    "Transfer runs over HTTPS with a self-signed certificate — verify its fingerprint on the device and use the channel in a trusted home network only.",
  "duoleafLink.firewallHint":
    "Device can't connect? Allow Duoleaf in the firewall (Windows) and local network access (macOS).",
  "duoleafLink.targetMissing": "Target folder is unavailable — choose another one",
  "duoleafLink.transfers": "Transfers",
  "duoleafLink.transfers.empty": "No transfers",
  "duoleafLink.upload": "Receive",
  "duoleafLink.download": "Send",
  "duoleafLink.transfer.done": "done",
  "duoleafLink.transfer.failed": "failed",
  "duoleafLink.uploadDoneToast": "Received file “{name}”",
  "duoleafLink.uploadFailedToast": "Failed to receive “{name}”: {message}",
  "duoleafLink.downloadDoneToast": "File “{name}” sent to the device",
  "duoleafLink.stopped.idle": "Channel stopped automatically (no activity)",
  "duoleafLink.stopped.manual": "Channel stopped",
  "duoleafLink.fingerprint": "Certificate fingerprint: {fp} — confirm trust on the device at first visit",
  "duoleafLink.deviceShared": "Device shared folder: {root} — open it via the “Duoleaf Link” selector in the panel",
  "duoleafLink.settings.autostart": "Start channel on app launch",
  "duoleafLink.log.title": "Activity log",
  "duoleafLink.log.empty": "No requests",
  "duoleafLink.manual.title": "How to connect a device",
  "duoleafLink.manual.step1": "Pick a folder on this PC and start the channel.",
  "duoleafLink.manual.step2": "Scan the QR with your device and confirm the certificate fingerprint.",
  "duoleafLink.manual.step3": "Choose files on the device and send them; remove unneeded ones before sending.",
  "duoleafLink.manual.tokenHint":
    "The token exists only for the current session and is carried in the QR fragment; it never goes in HTTP requests. Stopping the channel invalidates the old link.",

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
  "hostSelector.device": "Device (shared folder)",
  "hostSelector.empty": "No SSH hosts — add an entry to ~/.ssh/config.",
  "hostSelector.connecting": "Connecting to {alias}…",
  "hostSelector.cancel": "Cancel",
  "hostSelector.connectError": "Failed to connect to {alias}: {message}",
  "hostSelector.connectSsh": "Connect via SSH",

  // Panel sidebar (default folders, Linux file-manager style)
  "sidebar.label": "Default folders",
  "sidebar.toggle": "Show/hide sidebar",
  "sidebar.hide": "Hide sidebar",
  "sidebar.home": "Home Folder",
  "sidebar.documents": "Documents",
  "sidebar.downloads": "Downloads",
  "sidebar.music": "Music",
  "sidebar.pictures": "Pictures",
  "sidebar.videos": "Videos",

  "sshConnect.title": "Connect via SSH",
  "sshConnect.user": "User",
  "sshConnect.host": "IP or address",
  "sshConnect.port": "Port (optional)",
  "sshConnect.password": "Password (optional)",
  "sshConnect.connect": "Connect",
  "sshConnect.connecting": "Connecting…",
  "sshConnect.userRequired": "Enter a user",
  "sshConnect.hostRequired": "Enter an IP or address",
  "sshConnect.invalidValue": "Value must not contain spaces, *, or ?",
  "sshConnect.portInvalid": "Port must be a number from 1 to 65535",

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

  // Duoleaf Link errors
  "fsError.duoleafLinkAlreadyRunning": "The Duoleaf Link channel is already running",
  "fsError.duoleafLinkNoNetwork": "No network address found for the QR code",
  "fsError.duoleafLinkStartFailed": "Failed to start the Duoleaf Link channel",
  "fsError.duoleafLinkPortInUse":
    "Port {port} is already in use by another app — clear the port field to let the OS pick a free one",
  "fsError.duoleafLinkInvalidPort":
    "Port {port} is outside 1024–65535 — clear the port field for auto",
  "fsError.mtpDeviceBusy": "The phone is busy with another app",
  "fsError.mtpDeviceGone": "The phone is disconnected",
  "fsError.mtpExclusiveAccess":
    "The OS cannot open the USB device. Close the process that is using it.",
  "fsError.insufficientStorage": "Not enough space on the phone storage",
  "fsError.invalidPath": "Invalid phone path",

  "toast.dismiss": "Dismiss notification",
};

/** Полный набор словарей по локали. */
export const messages: Record<Locale, Record<MessageKey, string>> = { ru, en };
