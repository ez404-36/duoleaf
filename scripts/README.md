# scripts/

Вспомогательные скрипты для подготовки окружения разработки Duoleaf.

## setup-env.sh

Автоматическая установка всего необходимого для локальной разработки на
Linux (Ubuntu/Debian, apt-based):

- системные dev-зависимости Tauri 2.0 (`libwebkit2gtk-4.1-dev`,
  `libjavascriptcoregtk-4.1-dev`, `libssl-dev`,
  `libayatana-appindicator3-dev`, `librsvg2-dev`, `pkg-config`,
  `build-essential`) — через `apt-get`, требует `sudo`;
- Rust toolchain — через [rustup](https://rustup.rs), в `~/.cargo`, без
  `sudo`;
- Node.js LTS — через [nvm](https://github.com/nvm-sh/nvm), в `~/.nvm`, без
  `sudo`.

Скрипт идемпотентен: пропускает уже установленные компоненты.

```bash
chmod +x scripts/setup-env.sh
./scripts/setup-env.sh
```

Потребуется ввести пароль sudo для установки системных пакетов через apt.

## Ручная установка (без скрипта)

Если предпочитаете ставить компоненты вручную или используете не
Debian/Ubuntu систему — см. [ENVIRONMENT.md](./ENVIRONMENT.md).

## После установки окружения

```bash
npm install            # зависимости фронтенда
npm run tauri dev      # запуск приложения в режиме разработки
```

Quality gates перед коммитом:

```bash
npm run typecheck && npm run lint && npm run test:coverage   # frontend
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test   # backend
```
