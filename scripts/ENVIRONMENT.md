# Подготовка окружения для разработки Duoleaf

Duoleaf — Tauri 2.0 приложение: Rust-бэкенд + React 19/TypeScript фронтенд.
Для локальной разработки нужны: Node.js, Rust, и системные зависимости Tauri
для вашей ОС.

Автоматизация для Linux (apt-based) — см. [`setup-env.sh`](./setup-env.sh).
Ниже — инструкции для остальных случаев и справочная информация.

## 1. Node.js

Рекомендуется Node.js LTS (>= 20).

- **nvm** (Linux/macOS, без sudo): https://github.com/nvm-sh/nvm
  ```bash
  curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
  nvm install --lts
  ```
- **Windows**: установщик с https://nodejs.org (LTS) или `winget install OpenJS.NodeJS.LTS`.

Проверка: `node -v && npm -v`.

## 2. Rust

Требуется Rust >= 1.88 (см. `src-tauri/Cargo.toml`, поле `rust-version`).

- Все ОС: через [rustup](https://rustup.rs)
  ```bash
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  ```
- Windows: скачать `rustup-init.exe` с https://rustup.rs, также потребуется
  Visual Studio Build Tools (C++ workload).

Проверка: `rustc -V && cargo -V`. При устаревшей версии — `rustup update`.

## 3. Системные зависимости Tauri

Официальный список: https://tauri.app/start/prerequisites/

### Linux (Debian/Ubuntu)

```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential curl wget file pkg-config libssl-dev \
  libwebkit2gtk-4.1-dev libjavascriptcoregtk-4.1-dev \
  libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
```

### Linux (Fedora)

```bash
sudo dnf install -y \
  webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel \
  gcc gcc-c++ make pkgconf-pkg-config
```

### Linux (Arch)

```bash
sudo pacman -S --needed \
  webkit2gtk-4.1 base-devel curl wget file openssl \
  appmenu-gtk-module gtk3 libappindicator-gtk3 librsvg
```

### macOS

Требуется Xcode Command Line Tools:

```bash
xcode-select --install
```

### Windows

- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
  (workload "Desktop development with C++")
- [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)
  (обычно уже установлен в Windows 10/11)

## 4. Установка зависимостей проекта и запуск

```bash
npm install            # зависимости фронтенда
npm run tauri dev      # запуск приложения в режиме разработки
npm run tauri build    # production-сборка/инсталлятор
```

## 5. Quality gates (перед коммитом)

```bash
# Frontend
npm run typecheck
npm run lint
npm run test:coverage

# Backend (в src-tauri/)
cd src-tauri
cargo clippy --all-targets -- -D warnings
cargo test
```

## Диагностика

- `npm run tauri info` — сводка по окружению (версии Rust, Node, WebView и т.д.),
  полезно для отчётов об ошибках сборки.
- Если `pkg-config` не находит `webkit2gtk-4.1` — проверьте, что установлен
  именно `-dev`/`-devel` пакет, а не только runtime-библиотека.
- Если `apt-get update` падает с ошибкой вроде `NO_PUBKEY ...` по стороннему
  репозиторию (Docker, OpenVPN3, Yandex Browser и т.п.) — это не блокирует
  установку нужных пакетов, они берутся из основных репозиториев Ubuntu.
  `setup-env.sh` игнорирует такие ошибки и продолжает установку. Чтобы
  устранить предупреждение полностью, добавьте отсутствующий GPG-ключ
  проблемного репозитория или отключите его в `/etc/apt/sources.list.d/`.
