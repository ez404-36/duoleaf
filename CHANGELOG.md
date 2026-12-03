# Changelog

All notable changes to Duoleaf are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.4] - 2026-12-03

### Added

- **Ui:** Add archive actions to context menu
- **Ui:** Unified open menu with system app picker
- **Duoleaf-link:** Improve channel and transfer UX
- **Dnd:** Выбор действия в модале после отпускания файлов
- **Ui:** Клавиатурная навигация панелей — Tab, Ctrl+стрелки, Enter, «..»
- **Ui:** Сайдбар дефолтных папок у каждой панели
- Terminal integration and quick access workflow
- **Ui:** Быстрое SSH-подключение и иконки контекстного меню
- **Path-input:** Tab-автодополнение пути с циклическим листанием подсказок
- **Release:** Добавить CI, релизы и автообновление
- **Link:** Добавить Duoleaf Link TV Mode
- **Ui:** Системное открытие файлов и обновить шапку
- **Ui:** Улучшить тулбар и подпись удаления
- **Ui:** Добавить ui-kit и унифицировать интерфейс
- **Mtp:** Расширить копирование и деградации UI
- **Mtp:** Добавить USB/MTP-источник панели
- **Duoleaf-link:** Безопасность из proc_mix http_server, выбор порта, нейминг device
- **Phone-link:** TLS-канал, расшаренная папка телефона, фасад и диалог
- **Phone-link:** Ядро канала «телефон ↔ ПК» по QR — песочница, токен, axum-сервер, страница телефона
- Настройка порядка кнопок F-bar — два списка с DnD и стрелками
- Закрепление вкладок и сохранение сессии вкладок между запусками
- Единая верхняя строка панели (хост/пользователь/диск-селекторы)
- Тултипы со шорткатом и защитой от переполнения viewport
- Кнопка ★ открытия Directory Hotlist в полосе над панелями
- Вкладка «Недавние файлы» в Directory Hotlist
- Пункт контекстного меню «Копировать полный путь»
- Гейтинг операций по правам ФС и понятные сообщения об ошибках
- Directory Hotlist (Ctrl+D) — быстрый доступ к закладкам и истории путей
- Фоновый подсчёт размера папки в диалоге свойств
- **Disks:** Селектор дисков — монтирование, вкладки по диску, UX
- **Path-input:** Показывать путь панели с завершающим разделителем
- **Panel:** Открытие директории в новой вкладке по клику средней кнопкой мыши
- Встроенный текстовый редактор F4 (local text)
- **Settings:** Custom Select, vertical nav layout, compact header
- Настраиваемые горячие клавиши панели
- Настройки показа скрытых/сортировки, regex-поиск, мультипереименование
- **Panel:** File clipboard, cut dimming, exclusive selection, no text-select

### Changed

- **Release:** V0.3.4
- **Changelog:** Release v0.3.3
- **Release:** V0.3.3
- **Deps:** Sync rustfmt and Cargo.lock pins
- **Changelog:** Release v0.3.2
- **Release:** V0.3.2
- **Release:** V0.3.1
- **Release:** V0.3.0
- Убрать тултип кнопки скрытия сайдбара
- **Changelog:** Заметки v0.2.0 на английском
- **Release:** V0.2.0
- **Changelog:** Описать ручной DEB-релиз
- **Release:** Включить локальную сборку DEB без Actions
- Bb: automated commit
- Clippy needless_borrow в тесте transport_manager
- **Dev:** Ускорение холодного старта webview — optimizeDeps + manualChunks
- Remove unused BookmarksBar component
- План дизейбла кнопок удаления/переименования по правам ФС
- Настраиваемая панель хоткеев (F-bar): вкл/выкл, выбор действий, лимиты
- Переставить строку вкладок панели вплотную к тулбару
- Доработать зелёную тему панели: фильтр/путь, тулбары, метка пути
- Сменить порт dev-сервера с 1420 на 1540
- Добавить логотип Duoleaf в шапку и заменить иконку приложения
- Заменить переключатель темы на Select, убрать опцию "system"
- Обновить идеи (hotlist, sync dirs)
- Sync docs in git
- Track docs/ in git (ideas, plans, overview)
- Навигация стрелками по всем направлениям в режиме плиток
- Навигация списком стрелками + фикс мелькания индикатора места
- Режимы отображения панелей: список, дерево, плитки (общий тулбар)
- Селектор дисков локальной ФС + перенос хост-селектора, кнопка «Обновить»
- Вкладки: полное сохранение per-tab состояния (F2) + фикс метки
- Вкладки директорий (folder tabs, F1)
- TC-parity UI: F-панель, статус-бар, свободное место, иконки типов, inline-фильтр
- Ввод/сохранение SSH-пароля, remote home dir, UI/UX-доработки панелей
- Add trash, tooltips, selection shortcuts, context menu, host selector, item counts
- Track Cargo.lock for reproducible builds
- Implement Duoleaf MVP (phases 0-6)

### Fixed

- **Panels:** Recover gracefully when remote home resolution fails
- **Ssh:** Restore fs_remote_home_dir registration
- **Ci:** Define npm_version inside changelog check step
- **Release:** Enable signed updater artifacts
- **Deps:** Align clipboard manager versions
- **Disks:** Show Windows Explorer drive names
- **Release:** Publish draft by GitHub release ID
- **Windows:** Include required imports for all platforms
- **Windows:** Compile picker, agent and disk code without unsafe
- **Release:** Pin compatible Tauri CLI
- **Windows:** Declare static CRT in Tauri config
- **Windows:** Allow Pageant API and disk enumeration
- **Portability:** Restore cross-platform compiler support
- **Release:** Use npm tauri script for bundles
- **Release:** Build with npx on all platforms
- **Tests:** Remove headless keychain dependency
- **Validation:** Simplify drive root check
- **Release:** Read changelog version from package manifest
- **Release:** Use tag name when checking changelog
- **Ui:** Счётчик объектов директорий в колонке «Размер» больше не устаревает
- **Fs:** Переносить директории целиком на любую глубину
- **Sftp:** Рекурсивное удаление remote-директорий с защитой целей
- **Dev:** Белый экран повторного старта — Cache-Control: no-store в dev-сервере
- **Mtp:** Показывать телефоны в селекторе и переживать занятые устройства
- **Phone-link:** Три регрессии phone-панели — битый id в webui, стартовый путь, группировка вкладок
- **Phone-link:** Селектор адреса под QR — кастомный popover по канону UI
- **Phone-link:** Читаемый тёмный селектор адреса под QR-кодом
- **Phone-link:** Клик по подсказке автодополнения не дополнял путь
- **Tabs-bar:** Keep + button visible and adjacent to tabs on overflow
- **Context-menu:** Clamp position to viewport bounds
- Скрыть «В корзину» для remote-панелей (SFTP не поддерживает trash)
- Шорткаты не работали на русской (и др. не-Latin) раскладке
- **Panel:** Дерево строится от корня ФС, клик выделяет узлы вне текущей директории
- **I18n:** Корректная русская плюрализация числа объектов
- **Panel:** Unify column resize to always resize the next column

## [0.3.3] - 2026-12-03

### Added

- **Ui:** Add archive actions to context menu

### Changed

- **Deps:** Sync rustfmt and Cargo.lock pins

### Fixed

- **Release:** Publish draft by GitHub release ID
- **Release:** Enable signed updater artifacts
- **Deps:** Align clipboard manager versions
- **Disks:** Show Windows Explorer drive names

## [0.3.2] - 2026-12-02

### Added

- **Ui:** Unified open menu with system app picker

## [0.3.1] - 2026-12-02

### Added

- **Duoleaf Link:** Header quick toggle, persisted port/autostart settings, recent target-folder history, the absolute destination path shown to the device, an activity log, and expanded on-device instructions.
- **Device transfers:** Uploaded files now queue before sending, so files can be removed from the queue before upload and cleared progressively as each transfer starts.
- **Device transfers:** Active upload and download transfers can be canceled from the device page.

### Changed

- **Duoleaf Link:** Simplified the channel as an inherently LAN-based service and removed the redundant network-scope toggle.

## [0.3.0] - 2026-12-01

### Added

- **DnD:** Action chooser modal after dropping files onto a panel — Copy / Move / Create symlink (within one drive), with C/M/L shortcuts that work regardless of keyboard layout. Includes the new `fs_symlink_create` command.
- **UI:** Panel keyboard navigation — Tab switches panel focus, Ctrl+←/→ moves focus to a specific panel, Enter activates the cursor row (go up via «..», enter a directory, open a file; Alt+Enter opens Properties), and arrow keys can now reach the «..» parent row.
- **UI:** Per-panel sidebar with default folders — Home plus XDG directories, showing real localized folder names read from `~/.config/user-dirs.dirs` (locally and over SFTP).

### Changed

- Removed the tooltip on the sidebar collapse button.

## [0.2.0] - 2026-11-27

### Added

- Terminal integration and quick access workflow.
- **UI:** Quick SSH connection and context menu icons.
- **Path input:** Tab path autocompletion with cycling suggestions.

### Fixed

- **Panels:** Directory item counts («Размер» column) no longer go stale — a directory's own listing overrides the cached count after its contents change (e.g. after deleting everything inside), and «Обновить» (F2) now re-counts visible directories instead of reusing the cache.

## [0.1.0] - 2026-11-24

### Added

- Initial public release of the dual-pane file manager.
- Local and SSH/SFTP filesystems with native in-process SSH transport and a reusable session pool.
- File operations, permissions and metadata, recursive SFTP search, archives, bookmarks and Duoleaf Link.
- Manual DEB package distribution for Linux on amd64.
- Built-in updater UI with release notes and download progress.
