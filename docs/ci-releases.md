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

## Автообновление при DEB-релизах

Встроенный Tauri updater на Linux предназначен для AppImage и не обновляет
DEB, установленный через системный пакетный менеджер. В режиме ручных DEB-релизов
`latest.json` не публикуется, поэтому обновление нужно проверять вручную
или скачивать новый DEB. При возврате к Actions-релизам нужно вернуть
AppImage/latest.json и включить Actions в настройках репозитория.

## Отключённая инфраструктура

- `.github/workflows/ci.yml` — сохранён для будущего CI.
- `.github/workflows/release.yml` — сохранён для будущих multi-platform релизов.
- `.github/workflows/auto-tag-release.yml` — сохранён для будущего auto-tagging.
- GitHub API репозитория сейчас возвращает `"enabled": false`.
- `TAURI_SIGNING_PRIVATE_KEY` остаётся настроенным в GitHub Secrets.
- `bundle.createUpdaterArtifacts` временно выключен (`false`), потому что локально собирается только DEB.
  При возврате к Actions-релизам с AppImage/latest.json включите его снова (`true`).
