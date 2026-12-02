# CI и релизы

> **Текущий режим:** релизы собирает GitHub Actions при пуше тега `v*`
> (workflow `.github/workflows/release.yml`). Все платформенные сборки
> попадают в один draft-release, который публикуется автоматически после
> успешного завершения всех платформ. Ручной запуск (`workflow_dispatch`)
> собирает артефакты workflow, но публичный релиз не создаёт.

## Локальная сборка DEB

1. Подготовить окружение по `scripts/setup-env.sh` (нужны системные
   зависимости WebKitGTK/GTK).
2. Собрать только DEB:
   ```sh
   npm run build:deb
   ```
   Скрипт через inline `--config` отключает updater-артефакты, поэтому локальная
   сборка не требует `TAURI_SIGNING_PRIVATE_KEY` и не подписывает DEB.
3. Найти артефакт:
   ```sh
   ls src-tauri/target/release/bundle/deb/*.deb
   ```
4. Прикрепить DEB к release через GitHub UI или `gh release upload`.

## Релиз

Релиз собирается пушем тега, версия в теге должна совпадать с `package.json`:

```sh
git tag -a v0.3.3 -m "Duoleaf v0.3.3"
git push origin v0.3.3
```

Actions соберут Windows NSIS, Linux AppImage + DEB и macOS universal
DMG/APP, подпишут updater-артефакты ключом из Secrets и опубликуют release
с `latest.json`. Отдельно докреплять DEB не нужно.

## Формат changelog

`CHANGELOG.md` остаётся ручным changelog в формате Keep a Changelog.
Для release body можно взять только секцию нужной версии без заголовка:

```sh
node --experimental-strip-types scripts/generate-changelog.ts extract \
  --version v0.1.0 --body-only > /tmp/duoleaf-v0.1.0-notes.md
```

Конвенции conventional commits и маркеры остаются прежними:

- `feat:` попадает в `Added`;
- `fix:` — в `Fixed`;
- `Changelog-Section: Security` в теле коммита задаёт секцию явно;
- `Changelog: ignore` исключает коммит.

Текст секций релиза в `CHANGELOG.md` и release notes на GitHub — только на
английском (в стиле секции 0.1.0). Коммиты могут быть на любом языке, но
сгенерированную секцию перед релизом нужно перевести на английский.

## Автообновление при DEB-релизах

> DEB-автообновление работает из коробки: когда сборка создаёт `.deb.sig`,
> tauri-action включает в `latest.json` блок `linux-x86_64-deb`.

Tauri updater поддерживает и DEB: установленный из DEB бинарь выбирает target
`linux-x86_64-deb`, скачивает подписанный `.deb`, проверяет подпись и вызывает
`dpkg -i` через `pkexec`/graphical sudo. Для этого в `latest.json` должен быть
отдельный блок именно для этого target.

ProcMix работает не «из-за Actions» и не «из-за публичного репозитория» как
таковых: Actions только автоматизируют сборку и загрузку артефактов, а публичный
репозиторий даёт неавторизованную HTTPS-ссылку. Ключевое условие — опубликованный
`latest.json` с блоком `linux-x86_64-deb`, корректным URL и валидной minisign-
подписью DEB. Такой релиз можно собрать и опубликовать вручную.

Автообновление активно для установленных через AppImage и DEB (Linux), NSIS
(Windows) и DMG/APP (macOS): релиз содержит подписанные артефакты и
`latest.json`, updater проверяет его при запуске приложения.

## Инфраструктура

- `.github/workflows/ci.yml` — CI на пуш/PR.
- `.github/workflows/release.yml` — multi-platform релизы по тегу `v*`.
- `.github/workflows/auto-tag-release.yml` — авто-тег по bump версии в манифесте.
- Тег, созданный `GITHUB_TOKEN`-ом бота, не триггерит release.yml: для
  автоматического старта релиза нужен секрет `RELEASE_TAG_PAT`. Без него тег
  приходится удалить и запушить заново вручную.
- `TAURI_SIGNING_PRIVATE_KEY` настроен в GitHub Secrets и используется для
  подписи updater-артефактов при релизе.
