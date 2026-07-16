<div align="center">

# 🍃 Duoleaf

**A native dual-pane file manager for local & remote (SSH/SFTP) file systems**
**Нативный двухпанельный файловый менеджер для локальной и удалённой (SSH/SFTP) файловой системы**

[![Status](https://img.shields.io/badge/status-in%20development-yellow)](#-roadmap--дорожная-карта)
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

- 🪟 **Dual-pane UI** — classic orthodox file manager layout, with Total Commander-style
  shortcuts (`F3` view / `F5` copy / `F6` move / `F7` mkdir / `F8` delete).
- 🔐 **Native in-process SSH** — powered by `russh` + `russh-sftp`. No spawning of system
  `ssh`/`sftp` binaries, no remote shell execution — **SFTP only**.
- 🔁 **Session pooling** — SSH sessions are reused per host alias, with idle-timeout and
  auto-reconnect, instead of one process per operation.
- 🔑 **Smart authentication** — agent → key-file → password (system keychain), with
  Trust-On-First-Use host-key verification.
- 🌉 **Remote↔remote transfers** — routed transparently through the local machine, no direct
  SFTP relay required.
- 🔍 **Recursive SFTP search** — streamed results, cancellable, with depth limits.
- 🗜️ **Archives** — zip/tar, created locally and uploaded when working with remote hosts.
- 🪟 **Graceful Windows degradation** — POSIX-only fields (uid/gid/chmod) are hidden, not
  broken, on Windows local filesystems.

### 🧱 Tech Stack

| Layer      | Technology                          |
| ---------- | ------------------------------------ |
| Shell      | [Tauri 2.0](https://tauri.app)       |
| Backend    | Rust                                 |
| Frontend   | React 19 + TypeScript 5              |
| Transport  | `russh` + `russh-sftp` (native SSH/SFTP) |
| Storage    | SQLite (bookmarks, host metadata)    |
| Platforms  | Linux · macOS · Windows              |

### 📂 Repository Layout

```
src-tauri/           Rust backend (Cargo, tauri.conf.json)
src-tauri/src/core/  Transport, SFTP, file ops, search, archives
src-tauri/src/security/  Keychain, SSH credentials
src-tauri/src/storage/   Host metadata, bookmarks (SQLite)
src/                 React frontend (app shell, panes, dialogs, types)
```

### 🗺️ Roadmap

The project is currently in the **planning / MVP-design phase**.

---

## 🇷🇺 Русский

### Что такое Duoleaf?

Duoleaf — кроссплатформенное standalone-приложение, двухпанельный файловый менеджер в стиле
**Total Commander** / **Midnight Commander**. Каждая панель может показывать локальную файловую
систему или удалённый сервер по SSH — одновременно и рядом.

### ✨ Особенности

- 🪟 **Двухпанельный интерфейс** — классический orthodox-менеджер с шорткатами Total Commander
  (`F3` просмотр / `F5` копирование / `F6` перемещение / `F7` создание папки / `F8` удаление).
- 🔐 **Нативный SSH в процессе** — на базе `russh` + `russh-sftp`. Без спавна системных
  `ssh`/`sftp`, без выполнения shell-команд на сервере — **только SFTP**.
- 🔁 **Пул сессий** — SSH-сессии переиспользуются по alias хоста, с idle-timeout и
  авто-переподключением, вместо процесса на каждую операцию.
- 🔑 **Умная аутентификация** — agent → key-file → password (системный keychain), с
  подтверждением host-key по модели Trust On First Use.
- 🌉 **Копирование remote↔remote** — прозрачно идёт транзитом через локальную машину, без
  прямого SFTP relay.
- 🔍 **Рекурсивный поиск по SFTP** — стриминг результатов, отмена, ограничение глубины.
- 🗜️ **Архивы** — zip/tar: создаются локально и загружаются при работе с удалённым хостом.
- 🪟 **Корректная деградация на Windows** — POSIX-поля (uid/gid/chmod) скрываются, а не ломают
  работу, на локальной Windows-ФС.

### 🧱 Технологический стек

| Слой         | Технология                           |
| ------------ | ------------------------------------- |
| Оболочка     | [Tauri 2.0](https://tauri.app)        |
| Backend      | Rust                                  |
| Frontend     | React 19 + TypeScript 5               |
| Транспорт    | `russh` + `russh-sftp` (нативный SSH/SFTP) |
| Хранилище    | SQLite (закладки, метаданные хостов)  |
| Платформы    | Linux · macOS · Windows               |

### 📂 Структура репозитория

```
src-tauri/           Rust backend (Cargo, tauri.conf.json)
src-tauri/src/core/  Транспорт, SFTP, файловые операции, поиск, архивы
src-tauri/src/security/  Keychain, SSH-учётные данные
src-tauri/src/storage/   Метаданные хостов, закладки (SQLite)
src/                 React frontend (app-shell, панели, диалоги, типы)
```

### 🗺️ Дорожная карта

Проект сейчас находится на этапе **планирования и проектирования MVP**.

---

<div align="center">

Made with 🍃 · Duo = two panes, Leaf = a node in the file tree

</div>
