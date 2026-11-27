# CI и релизы

> **Текущий режим:** GitHub Actions отключён на уровне репозитория
> (`Actions → enabled: false`). Файлы workflows сохранены как заготовка на
> будущее, но запусков не будет. Релиз собирается локально и прикрепляется к
> GitHub Release вручную.

## Локальная сборка DEB

1. Подготовить окружение по `scripts/setup-env.sh` (нужны системные
   зависимости WebKitGTK/GTK).
2. Собрать только DEB:
   ```sh
   npm run build:deb
   ```
3. Найти артефакт:
   ```sh
   ls src-tauri/target/release/bundle/deb/*.deb
   ```
4. Прикрепить DEB к release через GitHub UI или `gh release upload`.

## Ручной релиз

Тег создаётся/уже существует, Actions не запускаются:

```sh
git tag -a v0.1.0 -m "Duoleaf v0.1.0"
git push origin v0.1.0
```

Затем создайте release и загрузите собранный DEB:

```sh
gh release create v0.1.0 \
  --title "Duoleaf v0.1.0" \
  --notes-file /tmp/duoleaf-v0.1.0-notes.md \
  src-tauri/target/release/bundle/deb/duoleaf_0.1.0_amd64.deb
```

Если release уже существует, используйте:

```sh
gh release upload v0.1.0 src-tauri/target/release/bundle/deb/*.deb --clobber
```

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

> **TODO:** включим DEB-автообновление позже, после публикации репозитория.
> Тогда public release assets можно будет скачивать updater-ом без авторизации.

Tauri updater поддерживает и DEB: установленный из DEB бинарь выбирает target
`linux-x86_64-deb`, скачивает подписанный `.deb`, проверяет подпись и вызывает
`dpkg -i` через `pkexec`/graphical sudo. Для этого в `latest.json` должен быть
отдельный блок именно для этого target.

ProcMix работает не «из-за Actions» и не «из-за публичного репозитория» как
таковых: Actions только автоматизируют сборку и загрузку артефактов, а публичный
репозиторий даёт неавторизованную HTTPS-ссылку. Ключевое условие — опубликованный
`latest.json` с блоком `linux-x86_64-deb`, корректным URL и валидной minisign-
подписью DEB. Такой релиз можно собрать и опубликовать вручную.

В текущем режиме Duoleaf автообновление не активно, потому что публикуется
только неподписанный артефакт без `latest.json`. Чтобы включить DEB-updater
вручную, нужно собрать DEB с `bundle.createUpdaterArtifacts: true` и локальным
приватным ключом, загрузить `.deb` и `.deb.sig`, а затем опубликовать
`latest.json` с target `linux-x86_64-deb`. Для приватного репозитория
потребуется авторизованный endpoint или внешний хост артефактов.

## Отключённая инфраструктура

- `.github/workflows/ci.yml` — сохранён для будущего CI.
- `.github/workflows/release.yml` — сохранён для будущих multi-platform релизов.
- `.github/workflows/auto-tag-release.yml` — сохранён для будущего auto-tagging.
- GitHub API репозитория сейчас возвращает `"enabled": false`.
- `TAURI_SIGNING_PRIVATE_KEY` остаётся настроенным в GitHub Secrets.
- `bundle.createUpdaterArtifacts` временно выключен (`false`), поэтому локальный
  DEB не подписывается для updater и `latest.json` не генерируется.
