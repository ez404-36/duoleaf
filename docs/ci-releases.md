# CI и релизы

## Пайплайны

- **CI** (`.github/workflows/ci.yml`) запускается на PR в `master`, на push в
  `master` и вручную. Проверяется согласованность версии во всех трёх
  манифестах, затем идут ESLint, строгий TypeScript, Vitest, сборка frontend,
  Clippy, Rust-тесты и сборка backend.
- **Auto-tag** (`.github/workflows/auto-tag-release.yml`) запускается на push в
  `master`, затрагивающий файлы версий, и создаёт `v<version>` только при
  фактическом изменении версии. Перед тегированием он генерирует секцию
  `CHANGELOG.md` из коммитов предыдущего тега, делает отдельный changelog-коммит
  в `master` и уже этот коммит тегирует. Для автоматического запуска Release нужен
  `RELEASE_TAG_PAT` с правом `Contents: read and write`; иначе тег создаётся,
  но release.yml надо запустить вручную.
- **Release** (`.github/workflows/release.yml`) запускается на тег `v*` и
  вручную. Перед сборкой tag-версия сверяется с `package.json`,
  `src-tauri/tauri.conf.json` и `src-tauri/Cargo.toml`.
- **CHANGELOG.md** генерируется по формату Keep a Changelog. Conventional
  commits раскладываются в секции `Added`, `Changed`, `Deprecated`, `Removed`,
  `Fixed` и `Security`. В body коммита можно принудительно задать секцию
  (`Changelog-Section: Security`) или исключить коммит (`Changelog: ignore`).
  Release workflow извлекает именно секцию релиза и использует её как body
  GitHub Release, поэтому содержимое файла и релиза совпадают.
- На тегах собираются параллельно Windows (NSIS), Linux (AppImage + DEB) и
  universal-сборка macOS (APP + DMG). Сначала создаётся один draft-release с
  body из `CHANGELOG.md`, затем платформенные задачи добавляют к нему пакеты и
  updater-манифест `latest.json`. Release публикуется только после успешной
  сборки всех трёх платформ.
- Ручной запуск Release собирает workflow-артефакты, но не создаёт и не
  публикует release.

## Секреты updater-а

Release подписывает пакеты ключом Tauri updater. В настройках репозитория
(`Settings → Secrets and variables → Actions → Repository secrets`) нужно
добавить:

| Секрет | Значение |
| ------ | -------- |
| `TAURI_SIGNING_PRIVATE_KEY` | приватный minisign-ключ (полное содержимое файла ключа) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | пароль ключа; для ключа без пароля не задавайте секрет — workflow подставит пустое значение |
| `RELEASE_TAG_PAT` (опционально) | GitHub PAT с `Contents: read and write` для автоматического старта release.yml после auto-tag |

Публичный ключ уже вшит в `src-tauri/tauri.conf.json`. Приватный ключ нельзя
коммитить и нельзя логировать. Потеря ключа означает, что новые обновления
не смогут быть подписаны той же цепочкой доверия.

## Автообновление

Приложение проверяет
`https://github.com/ez404-36/duoleaf/releases/latest/download/latest.json`.
Проверка выполняется ненавязчиво через 5 секунд после старта shell. Если
найден новый релиз, в шапке появляется кнопка «Доступно обновление»; ручная
проверка также доступна в «Настройки → Общие → Обновления». Установка скачивает
подписанный пакет, показывает прогресс и перезапускает приложение через
Tauri process plugin.

Windows обновляется в passive-режиме NSIS-установщика. Linux AppImage
обновляется через updater; DEB-пользователи при необходимости могут скачать
новый пакет вручную. Обновление macOS требует, чтобы установленная копия не
была заблокирована Gatekeeper; для публичной нотаризованной сборки дополнительно
нужно настроить подпись Apple (сейчас release собирается без сертификата Apple).

## Как выпустить

Текущий проект зафиксирован на версии `v0.1.0`. Чтобы выпустить первый релиз
после внедрения CI:

1. Смержить изменения и убедиться, что CI зелёный.
2. Добавить `TAURI_SIGNING_PRIVATE_KEY` в GitHub Secrets. Для ключа без пароля
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` можно не задавать.
3. Создать тег вручную (версия в манифестах уже поднята заранее):
   ```sh
   git tag -a v0.1.0 -m "Duoleaf v0.1.0"
   git push origin v0.1.0
   ```
4. Дождаться публикации release; перед публикацией он остаётся draft и должен
   получить пакеты всех платформ и `latest.json`.

Для следующей версии достаточно синхронно поднять версию во всех трёх
манифестах, обновить `src-tauri/Cargo.lock`, закоммитить и смержить в `master`.
Auto-tag сгенерирует секцию `CHANGELOG.md`, сделает changelog-коммит, создаст
`v<version>` и запустит Release, если задан `RELEASE_TAG_PAT`. Без PAT тег
будет создан, но Release нужно запустить вручную через `workflow_dispatch`
или пушнуть тег из локальной копии.

Если нужно изменить сгенерированную формулировку, можно отредактировать секцию
`CHANGELOG.md` до мержа bump-коммита и пометить коммит `Changelog: ignore`;
auto-tag перезапишет секцию этой версии по коммитам диапазона. Для ручной
генерации используйте:
```sh
node --experimental-strip-types scripts/generate-changelog.ts update \
  --version 0.2.0 --from v0.1.0 --write
```
