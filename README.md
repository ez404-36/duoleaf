<div align="center">

# 🍃 Duoleaf

**A native dual-pane file manager for local & remote (SSH/SFTP) file systems**
**Нативный двухпанельный файловый менеджер для локальной и удалённой (SSH/SFTP) файловой системы**

[![Status](https://img.shields.io/badge/status-MVP%20complete-brightgreen)](#-roadmap--дорожная-карта)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-backend-DE3F24?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Platforms](https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20Windows-lightgrey)](#)

</div>

---

## 🇬🇧 English

### What is Duoleaf?

Duoleaf is a cross-platform, standalone dual-pane file manager in the spirit of **Total
Commander** / **Midnight Commander**. Each pane can display either the local file system or a
remote server over SSH — side by side.

### ✨ Highlights

- 🪟 **Dual-pane UI** — classic orthodox file manager layout, Total Commander-style shortcuts.
- 🔐 **Native in-process SSH** — powered by `russh` + `russh-sftp`. No spawning of system
  `ssh`/`sftp` binaries, no remote shell execution — **SFTP only**.
- 🔁 **Session pooling** — SSH sessions are reused per host alias, with idle-timeout and
  auto-reconnect, instead of one process per operation.
- 🔑 **Smart authentication** — agent → key-file → password (system keychain), with
  Trust-On-First-Use host-key verification.
- 🔧 **Permissions & metadata** — chmod / chown / utimes over SFTP (`setstat`) and locally on
  Unix; symlink targets; a dedicated properties dialog with an rwx matrix.
- 🌉 **Remote↔remote transfers** — routed transparently through the local machine, no direct
  SFTP relay required.
- 🔍 **Recursive SFTP search** — streamed results in batches, cancellable, with depth and
  result limits; glob (`*`/`?`) or substring matching.
- 🗜️ **Archives** — zip / tar / tar.gz, created and extracted locally; remote sources transit
  through the local machine (download → archive → upload). Zip-Slip protected.
- 🔖 **Bookmarks** — quick access to frequent local & remote paths.
- ✏️ **Multi-Rename Tool** — batch rename with find/replace (literal or regex), a `[N]`/`[C]`
  counter-based name pattern, and case conversion; live before/after preview with conflict
  highlighting (`Ctrl+M` or context menu). Name swaps and rename chains (e.g. `a→b`, `b→a`) are
  executed in a data-safe order — the tool never lets a rename silently overwrite a file that
  hasn't been renamed away yet; if any step fails, execution stops instead of risking an
  overwrite from a broken dependency chain.
- 🌗 **Themes & i18n** — light / dark / system theme, RU / EN localization, unified toast layer
  for errors.
- 🪟 **Graceful Windows degradation** — POSIX-only fields (uid/gid/chmod) are hidden, not
  broken, on Windows local filesystems.

### ⌨️ Keyboard shortcuts (Total Commander style)

| Key         | Action                     |
| ----------- | -------------------------- |
| `F3`        | View file                  |
| `F5`        | Copy                       |
| `F6`        | Move                       |
| `F7`        | Make directory             |
| `F8` / `Del`| Delete                     |
| `F2`        | Refresh panel              |
| `Backspace` | Go up                      |
| `Alt+Enter` | Properties / permissions   |
| `Alt+F7`    | Recursive search           |
| `Alt+F5`    | Create archive             |
| `Alt+F9`    | Extract archive            |
| `Ctrl+M`    | Multi-Rename Tool          |

### 🧱 Tech Stack

| Layer      | Technology                          |
| ---------- | ------------------------------------ |
| Shell      | [Tauri 2.0](https://tauri.app)       |
| Backend    | Rust                                 |
| Frontend   | React 19 + TypeScript 5              |
| Transport  | `russh` + `russh-sftp` (native SSH/SFTP) |
| Archives   | `zip` · `tar` · `flate2`             |
| Storage    | JSON files (bookmarks, host metadata) + OS keychain |
| Platforms  | Linux · macOS · Windows              |

> **Note:** bookmarks and host metadata are stored as small JSON files under the user config
> directory (e.g. `~/.config/duoleaf/`), deliberately avoiding an SQLite dependency for such
> small datasets. SSH passwords live in the OS keychain, never on disk.

### 📂 Repository Layout

```
src-tauri/           Rust backend (Cargo, tauri.conf.json)
src-tauri/src/core/  Transport, SFTP, file ops, search, archives
src-tauri/src/security/  Keychain, SSH credentials
src-tauri/src/storage/   Host metadata, bookmarks (JSON)
src/                 React frontend (app shell, panes, dialogs, types)
src/i18n, src/settings, src/toast   Localization, settings, toast layer
```

### 🚀 Build & Run

Prerequisites: Rust (see `rust-version` in `src-tauri/Cargo.toml`), Node.js, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm install            # frontend deps
npm run tauri dev      # run the app in development
npm run tauri build    # produce a signed installer for the current OS
```

Quality gates (run before committing):

```bash
npm run typecheck && npm run lint && npm run test:coverage   # frontend
cargo clippy --all-targets -- -D warnings && cargo test      # backend (in src-tauri/)
```

Cross-OS installers (`.deb`/`.AppImage`, `.dmg`, `.msi`/NSIS) are produced by
`npm run tauri build` on each respective platform; code signing is configured per-OS via
`src-tauri/tauri.conf.json` and platform signing credentials.

### ⚠️ Limitations

- **SFTP only, no remote exec.** Search walks the tree over SFTP and archiving of remote trees
  transits through the local machine — both can be slow on very large remote trees. Operations
  are streamed and cancellable, with depth/result limits.
- **`chown` on remote usually needs root** — a `Permission denied` result is expected and shown
  as a warning (toast), not a crash.
- **Windows local filesystem** does not have POSIX uid/gid/mode — those fields are hidden and
  such operations are no-ops; timestamps still apply. See below.
- **F4 editor** and a system tray are post-MVP.

### 🪟 Windows permission degradation

On a **local Windows** filesystem, POSIX ownership and mode bits do not exist. Duoleaf degrades
cleanly rather than failing:

- The permissions (mode) and owner (uid/gid) sections of the properties dialog are hidden.
- `chmod` / `chown` are no-ops (they simply do nothing).
- `utimes` (atime/mtime) still works.

Remote hosts are addressed over SFTP regardless of the client OS, so full POSIX
permissions/ownership are available for remote files even from a Windows client (subject to the
remote server's own permission rules).

### 🗺️ Roadmap

The **MVP is feature-complete**: dual panes over local & SFTP, full file operations with
progress and cancellation, permissions/metadata, recursive search, archives, bookmarks, the F3
viewer, RU/EN localization and light/dark themes. Post-MVP: F4 editor, system tray, richer
transfer-progress UI.

---

## 🇷🇺 Русский

### Что такое Duoleaf?

Duoleaf — кроссплатформенное standalone-приложение, двухпанельный файловый менеджер в стиле
**Total Commander** / **Midnight Commander**. Каждая панель может показывать локальную файловую
систему или удалённый сервер по SSH — одновременно и рядом.

### ✨ Особенности

- 🪟 **Двухпанельный интерфейс** — классический orthodox-менеджер с шорткатами Total Commander.
- 🔐 **Нативный SSH в процессе** — на базе `russh` + `russh-sftp`. Без спавна системных
  `ssh`/`sftp`, без выполнения shell-команд на сервере — **только SFTP**.
- 🔁 **Пул сессий** — SSH-сессии переиспользуются по alias хоста, с idle-timeout и
  авто-переподключением, вместо процесса на каждую операцию.
- 🔑 **Умная аутентификация** — agent → key-file → password (системный keychain), с
  подтверждением host-key по модели Trust On First Use.
- 🔧 **Права и метаданные** — chmod / chown / utimes по SFTP (`setstat`) и локально на Unix;
  цели симлинков; диалог свойств с rwx-матрицей.
- 🌉 **Копирование remote↔remote** — прозрачно идёт транзитом через локальную машину, без
  прямого SFTP relay.
- 🔍 **Рекурсивный поиск по SFTP** — стриминг результатов батчами, отмена, ограничения глубины
  и числа результатов; glob (`*`/`?`) или подстрока.
- 🗜️ **Архивы** — zip / tar / tar.gz: создаются и распаковываются локально; remote-источники
  идут транзитом через локальную машину (download → архив → upload). Защита от Zip-Slip.
- 🔖 **Закладки** — быстрый доступ к частым local- и remote-путям.
- ✏️ **Групповое переименование** — Multi-Rename Tool: поиск/замена (литерал или regex), шаблон
  имени со счётчиком `[N]`/`[C]`, изменение регистра; живое превью «было → станет» с подсветкой
  конфликтов (`Ctrl+M` или контекстное меню). Перестановки и цепочки имён (напр. `a→b`, `b→a`)
  выполняются в безопасном для данных порядке — инструмент не допускает, чтобы переименование
  тихо перезаписало файл, который сам ещё не был переименован; при сбое любого шага выполнение
  останавливается, а не продолжает рискованную цепочку.
- 🌗 **Темы и локализация** — светлая / тёмная / системная тема, RU / EN, единый toast-слой
  для ошибок.
- 🪟 **Корректная деградация на Windows** — POSIX-поля (uid/gid/chmod) скрываются, а не ломают
  работу, на локальной Windows-ФС.

### ⌨️ Клавиши (стиль Total Commander)

`F3` просмотр · `F5` копирование · `F6` перемещение · `F7` новая папка · `F8`/`Del` удаление ·
`F2` обновить · `Backspace` вверх · `Alt+Enter` свойства/права · `Alt+F7` поиск ·
`Alt+F5` упаковка · `Alt+F9` распаковка · `Ctrl+M` групповое переименование.

### 🧱 Технологический стек

| Слой         | Технология                           |
| ------------ | ------------------------------------- |
| Оболочка     | [Tauri 2.0](https://tauri.app)        |
| Backend      | Rust                                  |
| Frontend     | React 19 + TypeScript 5               |
| Транспорт    | `russh` + `russh-sftp` (нативный SSH/SFTP) |
| Архивы       | `zip` · `tar` · `flate2`              |
| Хранилище    | JSON-файлы (закладки, метаданные) + OS keychain |
| Платформы    | Linux · macOS · Windows               |

> **Замечание:** закладки и метаданные хостов хранятся в небольших JSON-файлах в
> пользовательской директории конфигурации (напр. `~/.config/duoleaf/`) — SQLite для таких
> малых данных избыточен. Пароли SSH — в системном keychain, не на диске.

### 📂 Структура репозитория

```
src-tauri/           Rust backend (Cargo, tauri.conf.json)
src-tauri/src/core/  Транспорт, SFTP, файловые операции, поиск, архивы
src-tauri/src/security/  Keychain, SSH-учётные данные
src-tauri/src/storage/   Метаданные хостов, закладки (JSON)
src/                 React frontend (app-shell, панели, диалоги, типы)
src/i18n, src/settings, src/toast   Локализация, настройки, toast-слой
```

### 🚀 Сборка и запуск

Требования: Rust (см. `rust-version` в `src-tauri/Cargo.toml`), Node.js и
[зависимости Tauri](https://tauri.app/start/prerequisites/) для вашей ОС.

```bash
npm install            # зависимости фронтенда
npm run tauri dev      # запуск в режиме разработки
npm run tauri build    # сборка подписанного установщика под текущую ОС
```

Проверки качества (перед коммитом):

```bash
npm run typecheck && npm run lint && npm run test:coverage   # frontend
cargo clippy --all-targets -- -D warnings && cargo test      # backend (в src-tauri/)
```

Установщики под 3 ОС (`.deb`/`.AppImage`, `.dmg`, `.msi`/NSIS) собираются командой
`npm run tauri build` на каждой платформе; подпись настраивается per-OS через
`src-tauri/tauri.conf.json` и платформенные ключи подписи.

### ⚠️ Ограничения

- **Только SFTP, без remote exec.** Поиск обходит дерево по SFTP, а архивация remote-дерева
  идёт транзитом через локальную машину — оба варианта медленны на очень больших деревьях.
  Операции стримятся и отменяемы, с лимитами глубины/результатов.
- **`chown` на remote обычно требует root** — `Permission denied` ожидаем и показывается как
  предупреждение (toast), а не как сбой.
- **Локальная Windows-ФС** не имеет POSIX uid/gid/mode — эти поля скрываются, соответствующие
  операции — no-op; времена (atime/mtime) применяются. См. ниже.
- **Редактор F4** и системный трей — пост-MVP.

### 🪟 Деградация прав на Windows

На **локальной Windows**-ФС нет POSIX-владельца и mode-битов. Duoleaf деградирует чисто, а не
падает:

- Секции прав (mode) и владельца (uid/gid) в диалоге свойств скрываются.
- `chmod` / `chown` — no-op (ничего не делают).
- `utimes` (atime/mtime) продолжает работать.

Remote-хосты адресуются по SFTP независимо от ОС клиента, поэтому для удалённых файлов полные
POSIX-права/владелец доступны даже с Windows-клиента (в рамках правил самого сервера).

### 🗺️ Дорожная карта

**MVP завершён**: две панели поверх local и SFTP, полные файловые операции с прогрессом и
отменой, права/метаданные, рекурсивный поиск, архивы, закладки, просмотрщик F3, RU/EN
локализация и светлая/тёмная темы. Пост-MVP: редактор F4, системный трей, расширенный UI
прогресса передачи.

---

## 📜 License · Лицензия

Duoleaf is released under the **MIT License** (see [`LICENSE`](LICENSE)). Its dependency tree is
license-clean: all crates are permissive (MIT / Apache-2.0 / BSD / ISC / Zlib / Unicode /
MPL-2.0). `russh` and `russh-sftp` are Apache-2.0.

Duoleaf распространяется под **лицензией MIT** (см. [`LICENSE`](LICENSE)). Дерево зависимостей
лицензионно чистое: все крейты пермиссивные (MIT / Apache-2.0 / BSD / ISC / Zlib / Unicode /
MPL-2.0). `russh` и `russh-sftp` — Apache-2.0.

---

<div align="center">

Made with 🍃 · Duo = two panes, Leaf = a node in the file tree

</div>
