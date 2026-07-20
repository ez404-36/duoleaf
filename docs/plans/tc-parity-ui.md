# План: приближение UI к Total Commander (TC parity)

Пост-MVP доработка `AppShell` / `DualPanelManager` / `FilePanel`: набор UI-улучшений,
которых не хватает Duoleaf по сравнению с Total Commander. Основано на сравнении
скриншотов Duoleaf и TC 9.21a + аудите текущего кода UI.

> **Статус: план (не реализовано).** Разбит на независимые задачи A–F, отсортированные
> по соотношению «польза / объём». Задачи A–B не требуют backend и дают наибольший
> визуальный сдвиг в сторону TC. F4-редактор в объём **не входит** (осознанно отложен).

## Что уже есть (в чём Duoleaf не уступает или сильнее TC)

- Двухпанельная раскладка, колонки Имя/Размер/Права/Дата с resize и вкл/выкл (per source).
- Сортировка по клику на заголовок; редактируемая строка пути с автодополнением.
- Закладки (local+remote), SSH/SFTP как источник панели (нативный `russh`, TOFU, keychain).
- Права rwx (chmod/chown) в `PropertiesDialog`; тёмная тема; i18n RU/EN; toast-слой ошибок.
- DnD между панелями (copy-only); поиск (Alt+F7), архивы (Alt+F5/F9), просмотр F3.

По SSH-интеграции и современному UI Duoleaf сильнее TC.

## Чего не хватает относительно TC (объём этого плана)

| # | Задача | Объём | Backend | Приоритет |
| - | ------ | ----- | ------- | --------- |
| A ✅ | Строка функциональных клавиш (F3–F8) внизу | S | нет | критично |
| B ✅ | Живой статус-бар (выделение/итоги/размер) | S–M | нет | критично |
| C ✅ | Свободное место источника в шапке панели | M | да | важно |
| D ✅ | Иконки типов файлов | M | нет | важно |
| D2 ✅ | Цветные иконки по расширению (Material Icon Theme) | M | нет | важно |
| E ✅ | Быстрый inline-фильтр списка | M | нет | полезно |
| F1 ✅ | Вкладки директорий (path/source/sort) | L | нет | крупная фича |
| F2 ✅ | Вкладки: полное сохранение истории/выделения | L | нет | пост-MVP |

**Вне объёма:** F4-редактор файлов; меню-бар приложения; командная строка; кнопки
дисков (drive bar как отдельный ряд — частично закрывается задачей C).

---

## Задача A. Строка функциональных клавиш (F-bar) — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test`. Что сделано:
> - Новый компонент `src/components/FunctionKeyBar.tsx` (+`.module.css`): 5 кнопок
>   F3 view / F5 copy / F6 move / F7 mkdir / F8 delete (слот F4 отсутствует). Каждая
>   кнопка = badge клавиши (непереводимый, моноширинный) + локализованная подпись
>   действия; `aria-label` = «`<клавиша> — <подпись>`». Без `Tooltip` (есть видимый
>   текст). Гейт `hasTarget` отключает view/copy/move/delete; mkdir всегда доступен.
> - i18n-ключи `fkeys.view/copy/move/mkdir/delete` в `ru` (эталон) и `en`.
> - Интеграция в `DualPanelManager`: F-bar — нижняя строка грида (`.functionKeys`,
>   `grid-template-rows: auto 1fr auto`), действия переиспользуют существующие
>   `runView`/`runCopyOrMove`/`runMkdir`/`runDelete` активной панели (без дублирования
>   логики); `hasTarget = targetsOf().length > 0`.
> - Тесты: `FunctionKeyBar.test.tsx` (8) + блок F-bar в `DualPanelManager.test.tsx` (7).
> - Реестр `docs/ui-conventions.md` дополнен записью «Строка функциональных клавиш».
>
> Размещение: **внутри `DualPanelManager`** (не в `AppShell`), т.к. там доступны
> `run*` и `activePanel`; статичный `AppShell.statusBar` не менялся.

**Файлы:** `src/components/FunctionKeyBar.tsx` (+`.module.css`); правки `AppShell.tsx`
(рендер над/вместо статичного `statusBar` или отдельной строкой), i18n; реестр
`docs/ui-conventions.md`.

**Проблема-первопричина.** Шорткаты TC уже реализованы (`lib/panelShortcuts`), но
пользователь их не видит — статус-бар показывает только «Готово». F-bar TC
(`F3 Просмотр | F4 Правка | F5 Копирование | F6 Перемещение | F7 Каталог | F8 Удаление`)
— самый узнаваемый и обучающий элемент; без него доступные действия неочевидны.

**Решение.** Горизонтальная строка кнопок внизу окна. Каждая кнопка = ярлык клавиши +
подпись, кликабельна (диспатчит то же действие, что шорткат активной панели). Источник
маппинга — `lib/panelShortcuts` (единый источник, без дублирования). F4 в строке **нет**
(редактор вне объёма) — слот пропускается или занят другим действием (напр. F3 Просмотр
остаётся, F4 отсутствует).

- Кнопки: F3 view, F5 copy, F6 move, F7 mkdir, F8 delete. Опционально Alt+F7 search.
- Действия направлены «из активной панели» — переиспользуют `run*` callback'и
  `DualPanelManager`. Значит либо `AppShell` получает эти callback'и, либо F-bar
  рендерится внутри `DualPanelManager` (предпочтительно — там уже есть все `run*`).
- `disabled`, когда действие невозможно (нет цели у активной панели) — как в тулбаре.

**Решение по размещению.** Рендерить F-bar **внутри `DualPanelManager`** (нижней
строкой его грида), т.к. там доступны `runView/runCopyOrMove/runMkdir/runDelete` и
`activePanel`. `AppShell.statusBar` остаётся отдельно (или объединяется — уточнить,
см. Задачу B).

**a11y/UI.** Каждая кнопка — `type="button"` + `aria-label` (i18n, включает клавишу),
фокус-состояние. Локализация меток (RU «Просмотр/Копирование/…», EN «View/Copy/…»).
Токены темы, без хардкода цветов.

**Тесты:** FunctionKeyBar (клик по «F5» зовёт onCopy; disabled без цели); интеграция в
DualPanelManager (клик F5 → `deps.copyEntries(active→other,...,false)`); локализация меток.

---

## Задача B. Живой статус-бар (выделение/итоги/размер) — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test`. Что сделано:
> - Чистая логика `src/lib/panelStats.ts` — `computePanelStats(entries, selected)` →
>   `PanelStats { selFiles, totalFiles, selDirs, totalDirs, selSize, totalSize }`.
>   «Файл» = `kind !== "directory"` (симлинки/`other` — файлы, как в TC); директории
>   в размер не входят; `size === null` → `0` **на границе вычисления** (не `NaN`).
> - Новый компонент `src/components/StatusBar.tsx` (+`.module.css`): рендер одной
>   локализованной строки (`status.summary`, RU/EN), размеры через `formatSize`.
> - i18n-ключи `status.summary` в `ru` (эталон) и `en`.
> - Интеграция в `DualPanelManager`: статус-бар — **последняя** строка грида
>   (`.statusBar`, `grid-template-rows: auto 1fr auto auto`), данные =
>   `computePanelStats(activePanel.sortedEntries, activePanel.selected)` — чистое
>   вычисление из существующего состояния, без новой операционной логики.
> - Статичный футер «Готово» убран из `AppShell` (вместе с CSS `.statusBar` и
>   лишней grid-строкой `.shell` → `auto 1fr`); ключ `app.status.ready` оставлен в
>   словаре (используется другими тестами). `AppShell.test.tsx` адаптирован.
> - Тесты: `panelStats.test.ts` (11 граничных случаев), `StatusBar.test.tsx` (4),
>   блок статус-бара в `DualPanelManager.test.tsx` (4), правка `AppShell.test.tsx`.
>
> Размещение: **внутри `DualPanelManager`** (там доступен `activePanel`), под F-bar.

**Файлы:** правки `AppShell.tsx` / `DualPanelManager.tsx`, новый `StatusBar.tsx`
(+`.module.css`); чистый форматтер в `lib/panelStats.ts` (+тесты); i18n; реестр.

**Проблема-первопричина.** `AppShell.statusBar` статичен («Готово»). TC показывает
`0 Кб из 9 540 Кб, файлов: 0 из 43, папок: 0 из 81` — размер и счётчики выделенного и
общего для активной панели. Это ключевая обратная связь при выделении.

**Решение.** Статус-бар отражает активную панель:
- суммарный размер выделенных файлов / общий размер файлов панели;
- число выделенных файлов из общего числа файлов;
- число выделенных папок из общего числа папок.

Данные берутся из `PanelController` активной панели (`selected`, `sortedEntries`,
`size`/`kind` записей). Чистая функция `computePanelStats(entries, selected)` → структура
`{ selFiles, totalFiles, selDirs, totalDirs, selSize, totalSize }`; форматирование через
существующий `formatSize` (`lib/fileSort`) и i18n-шаблоны.

**Граничные случаи (обязательно в тестах):** пустая директория; `size===null` (SFTP без
размера / Windows-деградация) — не ломать сумму (считать как 0 и пометить, а не NaN);
все выделены / ничего не выделено; только папки; смешанные записи.

**Тесты:** `lib/panelStats` (все граничные случаи); StatusBar (рендер строки по данным);
переключение активной панели меняет статистику; локализация.

---

## Задача C. Свободное место источника в шапке панели — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test` (покрытие новых файлов ≥95%), `cargo clippy --all-targets -- -D
> warnings`, `cargo test` (363 backend-теста). Что сделано:
> - **Backend, общий тип:** `src-tauri/src/core/disk_usage.rs` — сериализуемый
>   `DiskUsage { free_bytes, total_bytes }` (`camelCase`) + чистая
>   `DiskUsage::from_statvfs_parts(frag, blocks, blocks_avail)` с
>   `saturating_mul` (переполнение → `u64::MAX`, не паника). Юнит-тесты на
>   расчёт/переполнение/сериализацию.
> - **Backend, local:** `local_fs::disk_usage(path)` → `Result<Option<DiskUsage>>`.
>   Unix: `nix::sys::statvfs` (методы `fragment_size()`/`blocks()`/
>   `blocks_available()`, расширение до `u64` через обобщённый `widen_u64`,
>   без `as`-каста — портируемо между u32/u64-платформами). Не-Unix (Windows):
>   `Ok(None)` (деградация, без winapi-зависимости). Различение
>   «`None` = не поддерживается» и «`Err` = реальный сбой» (путь не существует
>   → `Err`).
> - **Backend, remote:** `SftpClient::disk_usage(path)` через `SftpSession::
>   fs_info` (`russh-sftp` сам проверяет `statvfs@openssh.com` и возвращает
>   `None`, если сервер не поддерживает — встроенная деградация).
> - **Команды:** `fs_local_disk_usage` / `fs_remote_disk_usage` в `commands/fs.rs`
>   (по образцу `*_count_entries`, remote требует активной сессии), обе
>   зарегистрированы в `lib.rs`. Backend-тесты на local (Some на Unix, `Err` на
>   несуществующем пути).
> - **Frontend:** `services/fs.ts` — тип `DiskUsage`, `isDiskUsage` (валидация на
>   границе), `diskUsage(source, path): Promise<DiskUsage | null>` (`null`
>   легитимен = деградация; неожиданная форма → бросает). Хук
>   `hooks/useDiskUsage.ts` — ленивая загрузка при смене пути/источника,
>   «последний запрос побеждает» (монотонный `requestId` против гонки), ошибка
>   → `null` (без toast). `DualPanelDeps.diskUsage` (необязательный),
>   `defaultPanelDeps` подключает `fs.diskUsage`, `diskUsageFor(panel)` в
>   менеджере (аналог `countDirFor`) прокидывает в обе панели. `FilePanel`
>   показывает «свободно X из Y» в `sourceBar` (`formatSize`, `disk.usage`,
>   `data-testid="disk-usage"`); при `null` индикатор скрыт.
> - **i18n:** `disk.usage` в `ru`/`en`.
> - **Тесты:** `panelStats`/`disk_usage` backend (9), `services/fs` diskUsage (6),
>   `useDiskUsage.test.ts` (6, вкл. last-request-wins и деградацию), блок
>   индикатора в `FilePanel.test.tsx` (4, RU/EN/null/без пропа).
> - Реестр `docs/ui-conventions.md` дополнен абзацем про показатель в записи
>   FilePanel.
>
> **Ответ на открытый вопрос №4:** remote без `statvfs@openssh.com` — **скрывать
> молча** (индикатор просто не рендерится, не «н/д»).

**Файлы:** backend — команда `fs_disk_usage`/`sftp_statvfs` (`src-tauri/src/core/...`);
frontend — `services/fs.ts` (обёртка), правки `FilePanel.tsx` (показ рядом с
`HostSelector`/`PathInput`), i18n, реестр.

**Проблема-первопричина.** TC показывает `25 775 540 Кб из 116 589 564 Кб свободно` и
кнопки дисков. Duoleaf показывает только имя источника (HostSelector), без ёмкости —
пользователь не видит, поместится ли копируемое.

**Решение.** Читать свободное/общее место текущей директории:
- **local:** `statvfs`/`GetDiskFreeSpaceEx` (кроссплатформенно; на Windows — по тому пути).
- **remote:** SFTP `statvfs@openssh.com` extension (если сервер поддерживает); если нет —
  деградировать (скрыть показатель, не краш), как принято в проекте.
Показывать компактно в шапке панели: `свободно X из Y`. Ленивая загрузка при смене
директории/источника; ошибка/неподдержка → показатель скрыт (не toast-спам).

**Специфика ОС/деградация:** Windows — по букве диска пути; remote без `statvfs@openssh` —
скрыть. Согласуется с правилом «Windows-деградация прав / ожидаемые ошибки ≠ сбой».

**Тесты:** backend — `cargo test` на парсинг statvfs (local); frontend — форматтер
«свободно из», деградация при отсутствии данных (показатель отсутствует, панель работает).

---

## Задача D. Иконки типов файлов — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test` (покрытие новых файлов ≥95%). Backend не затрагивался. Что сделано:
> - **SVG-иконки** `src/assets/icons/{folder,file,symlink,other}.svg` — по одному
>   на `FileKind`, в стиле существующих иконок (16×16, `viewBox`, `currentColor`,
>   `stroke-width 1.3`). Никаких inline-SVG/эмодзи в TS.
> - **`src/components/fileIcon.tsx`** (+ `.module.css`) — `FileTypeIcon({ kind })`:
>   маппинг `Record<FileKind, IconComponent>` → svgr-компонент (`?react`,
>   типизация `ComponentType<SVGProps<SVGSVGElement>>`, без `as any`). Обёртка
>   `<span data-testid="file-icon-<kind>" aria-hidden="true">` — иконка
>   декоративна, тестируется без завязки на SVG-геометрию.
> - **`FilePanel.tsx`:** текстовый префикс `/` у директории удалён из `cellValue`
>   (`name` → чистое имя); ячейка `name` теперь = иконка + текст во flex-обёртке
>   `.nameCell` (`min-width:0` для ellipsis, иконка `flex-shrink:0`). `grid-template`
>   колонки не затронут (иконка внутри ячейки). `.dirName` (bold) сохранён на тексте.
> - **Тесты:** `fileIcon.test.tsx` (каждый `FileKind` → иконка, `aria-hidden`,
>   различимость); `FilePanel.test.tsx` — иконки всех четырёх типов в списке, имя
>   директории без префикса `/`.
> - **Открытый вопрос №3 закрыт:** реализован базовый набор по `kind`
>   (folder/file/symlink/other); иконки по расширению файла — вне объёма, отдельной
>   итерацией (чтобы не плодить десятки SVG).

**Файлы:** `src/assets/icons/file.svg`, `folder.svg` (при необходимости `symlink.svg`,
типовые расширения — минимально); правки `FilePanel.tsx` (ячейка `name`), `lib/columns`
при необходимости; реестр.

**Проблема-первопричина.** TC рисует иконки папок/файлов. Duoleaf различает директорию
лишь префиксом `/` (`dirName`) — визуально бедно, тип файла не читается с одного взгляда.

**Решение.** Слева от имени — SVG-иконка по `entry.kind` (папка/файл/симлинк). Иконки —
только `.svg`-файлы в `src/assets/icons/` через `vite-plugin-svgr` (`?react`,
`currentColor`), **никаких эмодзи и inline-SVG в TS** (конвенция проекта). Минимальный
набор: `folder`, `file`, `symlink`. Расширение до иконок по типу файла — опционально,
за пределами минимума (можно отдельной итерацией, чтобы не плодить десятки SVG).

**a11y/UI:** иконка `aria-hidden="true"` (имя записи несёт смысл текстом). Не ломать
`grid-template` колонки `name` — иконка внутри ячейки имени, ширина колонки прежняя.

**Тесты:** FilePanel — у строки-директории рендерится folder-иконка, у файла — file,
у симлинка — symlink; имя по-прежнему доступно как текст.

---

## Задача D2. Цветные иконки по расширению файла (Material Icon Theme) — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test` (718 тестов; покрытие `fileIcon.tsx`/`fileIconMap.ts` — 100%).
> Backend не затрагивался. Что сделано:
> - **Зависимость** `material-icon-theme` (MIT) в `devDependencies` (ассеты
>   инлайнятся Vite на сборке — как прочие build-time ресурсы).
> - **Резолвер** `src/lib/fileIconMap.ts` — чистый `iconNameForEntry(entry)`:
>   директория → `null`; спец-имя целиком (регистронезависимо); расширение
>   (последний сегмент, `extensionOf`, регистр игнорируется); иначе `null`.
>   Таблицы `NAME_ICON`/`EXT_ICON` (~15 имён + ~130 расширений → 82 уникальные
>   иконки) сверены с `generateManifest()` пакета — каждое значение резолвится в
>   существующий `icons/*.svg`; расширения без иконки в теме не включены.
>   `USED_ICON_NAMES` — источник истины набора.
> - **`src/components/fileIcon.tsx`** — `FileTypeIcon({ entry })`: цветная иконка
>   по имени/расширению рендерится `<img>`-ассетом (`?url`, многоцветная, **не**
>   `currentColor`), `data-testid="file-icon-ext-<iconName>"`; при `null` —
>   монохромный `kind`-фолбэк (svgr, прежний `data-testid="file-icon-<kind>"`).
>   `COLOR_ICON_URL` импортирует только 82 используемые иконки (tree-shaking).
>   `alt=""` + `aria-hidden` (декоративность). `.img`-стиль в `fileIcon.module.css`.
> - **`FilePanel.tsx`** — вызов `FileTypeIcon` переведён с `kind={}` на `entry={}`.
> - **Инфраструктура:** `?url`-импорты SVG из `node_modules` резолвятся Vite и
>   Vitest «из коробки» (типы — `vite/client`), доп. мок в `vitest.config` не
>   потребовался.
> - **Атрибуция:** файл `NOTICE` в корне (Material Icon Theme, MIT). Правило
>   «цветные файловые иконки — осознанное исключение из `currentColor`»
>   зафиксировано в `docs/ui-conventions.md`; термин добавлен в `docs/glossary.md`.
> - **Тесты:** `fileIconMap.test.ts` (15: расширение/спец-имя/регистр/двойное
>   расширение/dot-файл/директория/неизвестное/симлинк/`USED_ICON_NAMES`),
>   `fileIcon.test.tsx` (11: цветная `<img>` vs `kind`-фолбэк, `alt`/`aria-hidden`),
>   `FilePanel.test.tsx` (+2: `main.ts` → цветная, без расширения → фолбэк).

**Файлы:** `package.json` (+dep `material-icon-theme`), новый `src/lib/fileIconMap.ts`
(чистый резолвер имя/расширение → имя иконки, + тесты), правки `src/components/fileIcon.tsx`
(рендер цветной иконки как `<img>`-ассета с фолбэком на `kind`-иконку), `vite.config.ts`
при необходимости, i18n не требуется; реестр `docs/ui-conventions.md`, `docs/glossary.md`.

**Проблема-первопричина.** Задача D дала монохромные иконки по `kind` (4 типа). Пользователь
не различает JS/TS/JSON/HTML/PDF/картинки/видео с одного взгляда, как в VS Code / PyCharm.
Нужны узнаваемые **цветные** иконки по расширению/имени файла.

**Решение (использовать готовый пакет, не рисовать сотни SVG вручную).**
Пакет **`material-icon-theme`** (npm, лицензия **MIT**, Material Extensions) поставляет **все**
иконки VS Code Material Icon Theme как отдельные `.svg`-файлы в
`node_modules/material-icon-theme/icons/*.svg` (1387 файлов) и функцию `generateManifest()`
с маппингом «имя/расширение → иконка». Это root-cause-решение: одна поддерживаемая
зависимость вместо ручного набора, который устареет.

**Отступление от конвенции `currentColor` — осознанное.** Эти иконки **многоцветные** и
намеренно НЕ следуют теме (жёлтый JS, синий TS, оранжевый HTML — их узнаваемость в цвете).
Поэтому они рендерятся как **статические SVG-ассеты через `<img src=…>`** (URL-импорт),
а НЕ через `?react`+`currentColor`. Монохромные `kind`-иконки (Задача D) остаются
**фолбэком** для типов без сопоставления (директория, симлинк, неизвестное расширение).
Конвенцию `docs/ui-conventions.md` обновить: «файловые иконки по расширению — цветные
ассеты Material Icon Theme (MIT), исключение из правила `currentColor`».

**Резолвер (чистый, тестируемый).** `src/lib/fileIconMap.ts`:
- `iconNameForEntry(entry: FileEntry): string | null` — по приоритету:
  1. если `kind === "directory"` → `null` (папку рисует `kind`-фолбэк, folder-иконка);
  2. спец-имена целиком (`package.json`, `tsconfig.json`, `Cargo.toml`, `Dockerfile`,
     `.gitignore`, `README.md`, `LICENSE`, `Makefile`, `.env`, …) → конкретная иконка;
  3. по расширению (последний сегмент после точки, регистронезависимо) → иконка;
  4. иначе `null` (фолбэк на `kind`-иконку file/symlink/other).
- Маппинг — **явная таблица** `Record<string, string>` для поддерживаемого набора (см. ниже),
  а не полный `generateManifest` в рантайме (иначе тянем весь манифест и все 1387 SVG в бандл).
  Только выбранные иконки импортируются как ассеты.

**Объём набора (максимально широкий из основных категорий):**
- **Код:** js, jsx, mjs, cjs, ts, tsx, json, jsonc, html, htm, css, scss, sass, less, vue,
  svelte, astro, py, rs, go, rb, php, java, kt, kts, c, h, cpp, hpp, cc, cs, swift, dart,
  scala, clj, ex, exs, erl, hs, lua, r, sql, sh, bash, zsh, fish, ps1, bat, cmd, pl.
- **Данные/конфиг:** yml, yaml, toml, ini, cfg, conf, env, xml, csv, tsv, lock, properties,
  gradle, dockerfile, makefile, editorconfig, gitignore, gitattributes.
- **Документы:** md, mdx, txt, rtf, doc, docx, odt, pdf, tex, epub.
- **Таблицы/презентации:** xls, xlsx, ods, ppt, pptx, odp.
- **Картинки:** png, jpg, jpeg, gif, bmp, webp, svg, ico, tiff, avif, heic.
- **Видео:** mp4, mkv, mov, avi, webm, flv, wmv, m4v.
- **Аудио:** mp3, wav, flac, ogg, m4a, aac, opus.
- **Архивы:** zip, tar, gz, tgz, bz2, xz, 7z, rar, zst.
- **Прочее популярное:** exe, dll, so, dylib, bin, iso, ttf, otf, woff, woff2, log, key, pem,
  crt, wasm, deb, rpm, apk.
Итог — ~120+ расширений + ~15 спец-имён. Каждому сопоставить существующую иконку Material
Icon Theme (свериться с реальными именами файлов в `node_modules/material-icon-theme/icons/`
и/или `generateManifest`, НЕ угадывать имена; если для расширения нет своей иконки —
не добавлять в таблицу, сработает `kind`-фолбэк).

**Рендер (`fileIcon.tsx`).**
- `FileTypeIcon` сначала зовёт `iconNameForEntry(entry)`. Если вернулось имя → рендерить
  `<img src={assetUrl} alt="" aria-hidden="true" className={styles.icon}/>` с URL цветного
  ассета. Если `null` → прежняя монохромная `kind`-иконка (svgr, `currentColor`).
- **Загрузка URL цветного ассета.** Явный статический импорт-map:
  `import jsUrl from "material-icon-theme/icons/javascript.svg?url"` (Vite `?url` → строcovый
  URL ассета) и `Record<string, string>` иконка-имя → url. Импорты — только для набора выше
  (tree-shakeable, в бандл попадут лишь используемые SVG). Проверить, что Vite резолвит
  `?url` для файлов из `node_modules` (если нет — импортировать без `?url`, дефолтный экспорт
  ассета SVG в Vite и так строка-URL).
- Пропс `FileTypeIcon` меняется с `{ kind }` на `{ entry }` (нужны и `kind`, и `name` для
  резолвера) — обновить вызов в `FilePanel`. `data-testid` сохранить/расширить:
  `file-icon-<kind>` оставить для фолбэка; для цветной — `file-icon-ext-<iconName>` (для тестов).

**Тесты (Vitest, покрытие ≥95%):**
- `fileIconMap.test.ts`: спец-имя (`package.json`→иконка), расширение (`app.ts`→ts-иконка,
  регистр `IMG.PNG`→png), директория → `null`, неизвестное расширение (`x.zzz`)→`null`,
  файл без расширения (`Makefile` спец-имя vs `noext`→`null`), двойное расширение
  (`archive.tar.gz` → gz), точка-файл (`.gitignore`→иконка).
- `fileIcon.test.tsx`: файл с известным расширением рендерит `<img>` (data-testid цветной);
  директория/неизвестное → монохромный `kind`-фолбэк (прежний data-testid); `alt=""`+
  `aria-hidden` на цветной иконке.
- `FilePanel.test.tsx`: строка `main.ts` → цветная иконка; строка без расширения → фолбэк.
- **Мок ассетов в vitest:** `?url`/SVG-URL импорты из `node_modules` в jsdom — проверить,
  что vitest их резолвит (svgr уже настроен); если `?url` не резолвится в тестовой среде —
  добавить мок (alias/stub) в `vitest`-конфиг, чтобы `import ...svg?url` давал строку.

**Лицензия/атрибуция.** `material-icon-theme` — MIT. Добавить атрибуцию (файл `NOTICE`
или секция в `docs/ui-conventions.md`/README): «Файловые иконки — Material Icon Theme
(github.com/material-extensions/vscode-material-icon-theme), MIT». Не удалять лицензию пакета.

**Порядок:** после Задачи D (переиспользует её `kind`-фолбэк). Независима от E/F.

---

## Задача E. Быстрый inline-фильтр списка — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test`. Что сделано:
> - **Чистая логика** `lib/fileSort.ts` — `filterEntries(entries, query)`:
>   регистронезависимое вхождение подстроки в имя (как литерал, не regex);
>   пустой/пробельный `query` → исходный список без изменений. Юнит-тесты
>   (подстрока в начале/середине/конце, регистр, спецсимволы-литералы,
>   нет совпадений, не мутирует вход).
> - **Состояние — в `usePanel`** (root cause: фильтр = вид директории). Добавлены
>   `filter`, `setFilter`, `clearFilter`; `sortedEntries` = `sort(filter(entries))`,
>   поэтому все производные (статус-бар, счётчики объектов, `selectAll`/`selectRange`,
>   рендер, DnD) честно отражают отфильтрованный вид. `selectAll` при активном
>   фильтре выделяет только видимое.
> - **Сброс — на границе смены директории** (в `navigateExplicit`/`navigateBack`/
>   `navigateForward` и в эффекте смены источника), НЕ в общем `loadPath` —
>   поэтому `reload` (F2) **сохраняет** фильтр, а любой переход в другую
>   директорию его сбрасывает.
> - **Активация — Ctrl+F** (не Ctrl+S: тот перехватывается как «сохранить»).
>   Новое действие `"filter"` в `lib/panelShortcuts` (`requiresTarget` = false,
>   не конфликтует с Ctrl+A). Мост фокуса — счётчик-сигнал `filterFocusRequest` +
>   `requestFilterFocus()` в `PanelController`; `FilePanel` в `useEffect` на рост
>   счётчика фокусирует input (без императивного ref через границу компонентов).
> - **UI** — поле `<input>` в `.filterBar` (отдельная строка под шапкой `FilePanel`),
>   `value={panel.filter}` → `setFilter`; Escape очищает фильтр (если непустой) и
>   снимает фокус (локальный `onKeyDown`); фокус в поле подавляет шорткаты панели
>   через уже существующий `isEditableTarget`. `data-testid="panel-filter-<idSuffix>"`.
> - **i18n:** `filter.placeholder`/`filter.label` в `ru`/`en`.
> - **Тесты:** `fileSort.test.ts` (+6 `filterEntries`), `panelShortcuts.test.ts`
>   (Ctrl+F, `requiresTarget`), `usePanel.test.tsx` (+8: сужение, clear, сброс при
>   всех видах навигации, сохранение при reload, selectAll с фильтром,
>   `requestFilterFocus`), `FilePanel.test.tsx` (+6: поле, setFilter, сужение строк,
>   Escape, фокус по сигналу), `DualPanelManager.test.tsx` (+2: Ctrl+F фокусирует
>   поле активной панели — левой и правой).
>
> **Открытый вопрос №2 закрыт:** клавиша фильтра — **Ctrl+F** (Ctrl+S отклонён как
> перехватываемый ОС/браузером «сохранить»).

**Файлы:** правки `usePanel.ts` (состояние фильтра + производный список),
`FilePanel.tsx` (поле фильтра / реакция на набор), `lib/panelShortcuts` (клавиша
активации, напр. Ctrl+S как в TC), i18n, реестр.

**Проблема-первопричина.** Есть полноценный `SearchDialog` (Alt+F7, рекурсивный), но нет
мгновенного фильтра видимого списка по подстроке (в TC — быстрый набор/Ctrl+S).

**Решение.** Живой фильтр текущей директории по подстроке имени (без рекурсии, без IO).
Чистая фильтрация поверх `sortedEntries`; активация клавишей, Escape сбрасывает. Фокус в
поле фильтра подавляет шорткаты панели (`isEditableTarget` уже есть). Не путать с
`PathInput` — это фильтр списка, не навигация.

**Тесты:** `usePanel` — фильтр сужает `sortedEntries` по подстроке (регистронезависимо?
уточнить), пустой фильтр = полный список; сброс по Escape; фильтр не переживает смену
директории.

---

## Задача F. Вкладки директорий (folder tabs)

**Проблема-первопричина.** TC держит несколько открытых директорий на панель
(`Program Files | !GSM`). Duoleaf — одна директория на панель, вкладок нет.

**Ограничение (Rules of Hooks).** Вкладка ≈ объём состояния одного `usePanel`. React
запрещает вызывать хук на вкладку (`tabs.map(() => usePanel())`). Значит «живой» может
быть только **одна вкладка на панель**, остальные — **снимки состояния**. Полное
сохранение внутренних `useState` (`back/forward`-история, выделение, курсор, фильтр)
per-tab потребовало бы переписать `usePanel` (API регидратации) — высокий риск. Поэтому
фича разбита на F1 (текущая итерация) и F2 (позже).

### F1 — вкладки с сохранением path/source/sort — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test` (770 тестов; покрытие новых файлов ≥95%: `usePanelTabs` 95.3%,
> `PanelTabsBar` 100%, `usePanel` 99%). Backend не затрагивался. Что сделано:
> - **`src/hooks/usePanelTabs.ts`** — контроллер вкладок над живым `usePanel`:
>   `tabs` (снимки `{ id, source, path, sort }`), `activeTabId`, `newTab`/`closeTab`/
>   `selectTab`/`nextTab`. Монотонные id (счётчик-ref, детерминированно для тестов).
>   При переключении снимок уходящей вкладки сохраняется, входящая восстанавливается:
>   тот же источник → `navigateTo(path)`; другой → `changeSourceToPath(source, path)`;
>   сортировка — `applySort` (прямая установка, не toggle). `tabLabel(path)` = basename.
> - **`usePanel.applySort(state)`** — новый метод `PanelController` для восстановления
>   произвольного `SortState` вкладки (`setSort`/toggle для этого не годится).
> - **`src/components/PanelTabsBar.tsx`** (+ `.module.css`) — чипы вкладок: метка-basename,
>   `title`=полный путь, активный подсвечен, «×» (скрыт при одной вкладке), «+».
> - **`lib/panelShortcuts`** — действия `newTab`/`closeTab`/`nextTab` на Ctrl+T/Ctrl+W/
>   Ctrl+Tab (`requiresTarget`=false; не конфликтуют с Ctrl+A/Ctrl+F).
> - **`DualPanelManager`** — по одной панели вкладок на сторону (`usePanelTabs`); каждая
>   `FilePanel` обёрнута в `.panelColumn` (`grid-template-rows: auto 1fr`) с `PanelTabsBar`
>   сверху. `pendingPathRef` (per-side) + `resolveInitialPathFor(side)` обеспечивают
>   переход на путь вкладки после смены источника. Клавиши диспатчатся в вкладки активной
>   панели; Ctrl+W — `preventDefault` (webview не закрывает окно). i18n `tabs.new`/
>   `tabs.close` (RU/EN).
> - **Тесты:** `usePanelTabs.test.ts` (15), `PanelTabsBar.test.tsx` (8),
>   `panelShortcuts.test.ts` (+Ctrl+T/W/Tab, `requiresTarget`), `usePanel.test.tsx`
>   (+`applySort`), `DualPanelManager.test.tsx` (+6 интеграционных).
>
> **F1-ограничение (осознанное):** выделение/курсор/фильтр/история back-forward при
> переключении вкладки **не сохраняются** — только путь/источник/сортировка. Полное
> сохранение — задача F2 (не делалась).

**Решение.** Каждая панель хранит массив вкладок; вкладка = снимок `{ id, source, path,
sort }`. «Живой» `usePanel` на панель — один (как сейчас); он отражает **активную**
вкладку. Переключение вкладки: (1) сохраняет текущие `source`/`path`/`sort` живой панели
в снимок уходящей вкладки; (2) приводит живую панель к `source`/`path`/`sort` входящей
вкладки. Выделение/курсор/фильтр/история back-forward при переключении **сбрасываются**
(свежий вид) — осознанное ограничение F1; полное сохранение — в F2.

**Файлы:** новый хук `src/hooks/usePanelTabs.ts` (обёртка над `usePanel`), новый компонент
`src/components/PanelTabsBar.tsx` (+`.module.css`), правки `DualPanelManager.tsx` (панель
вкладок на сторону), `lib/panelShortcuts.ts` (`newTab`/`closeTab`/`nextTab`), i18n, реестр,
`docs/glossary.md`.

- **UI:** строка чипов над шапкой `FilePanel`; метка = basename пути (полный путь в
  `title`). «+» = новая вкладка (дублирует текущий путь); «×» на чипе = закрыть; активный
  чип подсвечен; клик = переключить.
- **Клавиши:** Ctrl+T (новая), Ctrl+W (закрыть активную; не закрывает последнюю), Ctrl+Tab
  (следующая по кругу). Ctrl+W в webview `preventDefault` (не закрывать окно).
- **Область:** вкладки на **обеих** панелях, независимо.
- **BookmarksBar / SearchHit:** навигация — в текущей активной вкладке (открытие в новой
  вкладке отложено на F2).

**Тесты:** старт с одной вкладки; newTab добавляет+активирует; closeTab активирует
соседнюю; последняя не закрывается; переключение сохраняет/восстанавливает path/source/sort;
nextTab циклично; Ctrl+T/W/Tab в `panelShortcuts` (не конфликтуют с Ctrl+A/Ctrl+F,
`requiresTarget`=false); `PanelTabsBar` (подсветка, клик, «+»/«×», «×» скрыт при одной
вкладке); в `DualPanelManager` Ctrl+T добавляет вкладку активной панели, другая не задета.

### F2 — полное сохранение per-tab истории/выделения — ✅ реализовано

> **Статус: реализовано.** Проверки зелёные: `npm run typecheck`, `npm run lint`,
> `npm run test` (781 тест). Покрытие изменённых файлов ≥95% (`usePanel` 99%,
> `usePanelTabs` 97%, `PanelTabsBar` 100%). Что сделано:
> - **API регидратации `usePanel`** (root cause): тип `PanelSnapshot` (source, path,
>   entries, sort, selected, cursor, filter, backStack, forwardStack, anchor) +
>   методы `snapshot()` и `restore(snap)`. `restore` регидратирует ВСЁ состояние
>   разом **без вызова `loadDir`** (entries уже в снимке — мгновенно, без мигания),
>   приводит `loading=false`/`error=null`. `snapshot().selected` — копия множества
>   (вкладки не разделяют выделение ссылкой). `error`/`loading`/`filterFocusRequest`
>   в снимок не входят (эфемерны).
> - **`usePanelTabs` (F2)**: вкладка теперь = `{ id, snapshot: PanelSnapshot }`
>   (вместо F1-`{id,source,path,sort}`). Переключение сохраняет полный снимок
>   уходящей вкладки и восстанавливает входящую через `panel.restore` — выделение,
>   курсор, фильтр, история back/forward сохраняются. `newTab` даёт **чистый вид**
>   текущего пути (тот же листинг/сортировка, но без наследования выделения/фильтра/
>   истории — как новая вкладка в браузере).
> - **Кросс-source — осознанная деградация до F1.** Полный `restore` применяется,
>   когда источник вкладки совпадает с текущим источником живой панели (частый кейс:
>   несколько директорий одного local/remote). Для вкладки с ДРУГИМ источником —
>   смена источника через `changeSourceToPath` с перезагрузкой листинга (выделение/
>   история сбрасываются): полная координация снимка со сменой `source` порождала бы
>   гонку с эффектом смены source в `usePanel`; корректность важнее полноты
>   кросс-source кейса.
> - **BookmarksBar / SearchHit** по-прежнему навигируют в текущей активной вкладке
>   (открытие «в новой вкладке» не входило в объём F2).
> - **Тесты:** `usePanel.test.tsx` (+6: snapshot полный/копия-selected/история,
>   restore без loadDir, round-trip, navigateBack после restore); `usePanelTabs.test.ts`
>   (+3: сохранение выделения/курсора/фильтра при переключении, чистый newTab, без
>   повторной загрузки для того же источника); `DualPanelManager.test.tsx` (+1:
>   выделение сохраняется при переключении вкладок активной панели). `PanelTabsBar` и
>   существующие тест-моки `PanelController` обновлены под новый `PanelTab`/API.

Отложено (вне объёма F2): «открыть закладку/хит поиска в новой вкладке»; полное
сохранение состояния при переключении вкладок с РАЗНЫМ источником.

---

## Порядок выполнения (зависимости)

1. **A** (F-bar) — независима, наибольшая польза при S-объёме. Первой.
2. **B** (статус-бар) — независима от A; вместе A+B закрывают низ окна «как в TC».
   Уточнить: объединять ли F-bar и статус-бар в одну нижнюю зону или две строки.
3. **D** (иконки) — независима, только frontend + SVG.
4. **E** (фильтр) — независима, только frontend.
5. **C** (свободное место) — требует backend (statvfs local + SFTP statvfs remote);
   можно параллельно с D/E.
6. **F** (вкладки) — крупный рефактор состояния панели; **после** A–E, отдельной итерацией.

## Открытые вопросы (уточнить перед реализацией)

1. **F-bar vs статус-бар:** одна нижняя зона (две строки) или объединить? (см. A/B)
2. ✅ **Клавиша быстрого фильтра:** решено — **Ctrl+F** (Ctrl+S отклонён: перехватывается
   ОС/браузером как «сохранить»). Фокус в поле фильтра подавляет шорткаты панели через
   `isEditableTarget`.
3. ✅ **Иконки по расширению:** решено — базовый набор по `kind` (Задача D) + цветные
   иконки по расширению из Material Icon Theme (Задача D2).
4. ✅ **remote свободное место:** решено — скрывать молча при отсутствии
   `statvfs@openssh.com` (индикатор не рендерится, не «н/д»).

## Проверки перед завершением каждой задачи

`npm run typecheck`, `npm run lint`, `npm run test` (Vitest, покрытие ≥95%); при
затрагивании Rust (Задача C) — `cargo clippy -- -D warnings`, `cargo test`. Новый UI —
в реестр `docs/ui-conventions.md`; новые термины — в `docs/glossary.md`.
