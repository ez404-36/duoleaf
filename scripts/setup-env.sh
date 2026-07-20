#!/usr/bin/env bash
# Duoleaf — подготовка окружения для локальной разработки (Linux/Ubuntu/Debian).
#
# Устанавливает:
#   - системные dev-зависимости Tauri 2.0 (apt, требует sudo)
#   - Rust toolchain (rustup, без sudo, в ~/.cargo)
#   - Node.js LTS (nvm, без sudo, в ~/.nvm)
#
# Использование:
#   chmod +x scripts/setup-env.sh
#   ./scripts/setup-env.sh
#
# Скрипт идемпотентен — можно запускать повторно.

set -euo pipefail

echo "==> Duoleaf: подготовка окружения разработки"

# 1. Системные зависимости Tauri (см. https://tauri.app/start/prerequisites/)
if command -v apt-get >/dev/null 2>&1; then
  echo "==> Установка системных зависимостей через apt (нужен sudo)"
  # Не прерываем выполнение, если сторонний репозиторий (не из apt.list проекта)
  # недоступен или не подписан — нужные пакеты идут из основных репозиториев Ubuntu.
  sudo apt-get update || echo "!! apt-get update завершился с ошибками (вероятно, сторонний репозиторий); продолжаем"
  sudo apt-get install -y \
    build-essential \
    curl \
    wget \
    file \
    pkg-config \
    libssl-dev \
    libwebkit2gtk-4.1-dev \
    libjavascriptcoregtk-4.1-dev \
    libgtk-3-dev \
    libayatana-appindicator3-dev \
    librsvg2-dev
else
  echo "!! apt-get не найден. Установите вручную зависимости из https://tauri.app/start/prerequisites/"
fi

# 2. Rust (rustup) — устанавливается в ~/.cargo, sudo не требуется
RUST_OK=1
if ! command -v rustc >/dev/null 2>&1; then
  echo "==> Установка Rust через rustup"
  if ! curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs -o /tmp/rustup-init.sh; then
    echo "!! ОШИБКА: не удалось скачать rustup-init (проверьте сеть/VPN). Rust НЕ установлен."
    RUST_OK=0
  elif ! sh /tmp/rustup-init.sh -y --default-toolchain stable; then
    echo "!! ОШИБКА: rustup-init завершился с ошибкой. Rust НЕ установлен."
    RUST_OK=0
  fi
  rm -f /tmp/rustup-init.sh
fi
# shellcheck disable=SC1090
[ -f "$HOME/.cargo/env" ] && source "$HOME/.cargo/env"

if command -v rustc >/dev/null 2>&1; then
  echo "==> Rust: $(rustc -V)"
  # Проверка версии Rust (требуется >= 1.88, см. src-tauri/Cargo.toml)
  REQUIRED_RUST="1.88"
  CURRENT_RUST="$(rustc -V | awk '{print $2}')"
  if [ "$(printf '%s\n' "$REQUIRED_RUST" "$CURRENT_RUST" | sort -V | head -n1)" != "$REQUIRED_RUST" ]; then
    echo "!! Внимание: требуется Rust >= $REQUIRED_RUST, установлена $CURRENT_RUST. Обновите: rustup update"
  fi
else
  echo "!! ОШИБКА: rustc не найден в PATH после установки. Rust НЕ установлен."
  RUST_OK=0
fi

# 3. Node.js (через nvm) — устанавливается в ~/.nvm, sudo не требуется
NODE_OK=1
export NVM_DIR="$HOME/.nvm"
if ! command -v node >/dev/null 2>&1; then
  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    echo "==> Установка nvm"
    if ! curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh -o /tmp/nvm-install.sh; then
      echo "!! ОШИБКА: не удалось скачать установщик nvm (проверьте сеть/VPN). Node.js НЕ установлен."
      NODE_OK=0
    else
      bash /tmp/nvm-install.sh
      rm -f /tmp/nvm-install.sh
    fi
  fi
  if [ "$NODE_OK" = "1" ]; then
    # shellcheck disable=SC1091
    [ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"
    if ! command -v nvm >/dev/null 2>&1; then
      echo "!! ОШИБКА: nvm не найден после установки. Node.js НЕ установлен."
      NODE_OK=0
    else
      echo "==> Установка Node.js LTS через nvm"
      nvm install --lts
      nvm use --lts
    fi
  fi
else
  echo "==> Node.js уже установлен: $(node -v)"
fi

if command -v node >/dev/null 2>&1; then
  echo "==> Node.js: $(node -v), npm: $(npm -v)"
else
  echo "!! ОШИБКА: node не найден в PATH после установки. Node.js НЕ установлен."
  NODE_OK=0
fi

echo ""
if [ "$RUST_OK" = "1" ] && [ "$NODE_OK" = "1" ]; then
  echo "==> Готово. Rust и Node.js установлены успешно."
  echo ""
  echo "==> Следующие шаги:"
  echo "    npm install"
  echo "    npm run tauri dev"
else
  echo "!! Установка завершена С ОШИБКАМИ (см. сообщения ОШИБКА выше)."
  [ "$RUST_OK" = "0" ] && echo "   - Rust: не установлен. Повторите вручную: см. scripts/ENVIRONMENT.md"
  [ "$NODE_OK" = "0" ] && echo "   - Node.js: не установлен. Повторите вручную: см. scripts/ENVIRONMENT.md"
  echo "   Затем перезапустите ./scripts/setup-env.sh — скрипт идемпотентен."
  exit 1
fi
