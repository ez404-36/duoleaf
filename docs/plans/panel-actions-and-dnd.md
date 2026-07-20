# План: функциональные кнопки панели + drag-and-drop

Пост-MVP доработка `DualPanelManager` / `FilePanel`: панель функциональных кнопок
(новая папка, копировать, переместить, удалить) и drag-and-drop выделенных
записей в соседнюю панель.

> **Статус: реализовано полностью (задачи A–E).** Все проверки зелёные:
> `npm run typecheck`, `npm run lint`, `npm run test` (481 тест, покрытие ≥95%),
> `cargo clippy`/`cargo test` (backend не затрагивался). Сверх плана добавлено
> **переименование** (кнопка тулбара + Shift+F6 + кастомный `PromptDialog` с
> предзаполнением имени) — закрыло последний критерий готовности MVP.

## Принятые решения

1. **Тулбар — в каждой панели свой** (не общий). Каждая панель знает своё направление:
   «копировать/переместить» действует из **этой** панели в **другую**; mkdir/delete — над самой
   панелью. Общего тулбара нет.
2. **DnD — как в ProcMix:** приватный MIME, copy-only, drop на директории/теле, drag-image =
   строка, guard «в себя», подсветка drop-таргета.
3. **Иконки — геометрия из ProcMix, но оформленные как `.svg`-файлы** в `src/assets/icons/`
   (конвенция duoleaf запрещает inline-SVG в TS; ProcMix держит их как inline-TSX — берём только
   пути/`viewBox`, сохраняем в отдельные `.svg`, красим через `currentColor`).

## Контекст (что уже есть)

- **Операции реализованы.** В `DualPanelManager` уже есть `runMkdir`, `runCopyOrMove(move)`,
  `runDelete`, привязанные к шорткатам F7/F5/F6/F8. Кнопки — лишь новые триггеры для этих
  же callback'ов, backend-логику писать не нужно.
- **`copyEntries(from, to, fromDir, toDir, entries, move)`** уже покрывает все 4 направления
  (local↔remote) в `defaultPanelDeps.ts` через `fs.copyEntry`/`fs.makeDir`.
- **Активная/соседняя панель.** `activePanel`/`otherPanel` в менеджере; «копировать в соседнее
  окно» = `copyEntries(active → other)` (ровно то, что делает `runCopyOrMove`).
- **Выделение/курсор.** `PanelController.selected`/`cursor`/`selectedEntries()`; `targetsOf()`
  в менеджере уже возвращает «выделенные, иначе запись под курсором».

## Технический долг, который чиним по пути (обязательно) — ✅ устранён

1. **Нативные `window.prompt`/`confirm`.** ✅ Заменены на кастомные `PromptDialog` /
   `ConfirmDialog`; `defaultPanelDeps` больше не использует `globalThis.prompt/confirm` (prompt/
   confirm стали необязательными в `DualPanelDeps`, по умолчанию — встроенные диалоги менеджера).
2. **Нет директории иконок.** ✅ Заведена `src/assets/icons/` с SVG-файлами (copy/move/rename/
   trash/new-folder), рендер через `vite-plugin-svgr` (`?react`, `currentColor`).

## Объём

- [x] **Задача A** — Кастомные `PromptDialog` / `ConfirmDialog` + перевод mkdir/delete на них.
- [x] **Задача B** — SVG-иконки действий в `src/assets/icons/` (через `vite-plugin-svgr`).
- [x] **Задача C** — Тулбар `PanelActionsBar` с кнопками mkdir/copy/move/rename/delete.
- [x] **Задача D** — Drag-and-drop выделения между панелями (копирование в drop-таргет).
- [x] **Задача E** — Документация + прогон проверок.
- [x] **Сверх плана** — переименование (rename): кнопка тулбара + Shift+F6 + `PromptDialog`.

---

## ✅ Задача A. Кастомные prompt/confirm (снятие нативных модалок)

**Файлы:** `src/components/PromptDialog.tsx` (+`.module.css`), `src/components/ConfirmDialog.tsx`
(+`.module.css`); правки `defaultPanelDeps.ts`, `DualPanelManager.tsx`.

**Проблема-первопричина.** `deps.promptName`/`deps.confirm` возвращают Promise — но дефолтная
реализация синхронно дёргает нативный `window.*`. Нативную модалку нельзя стилизовать/темизировать,
она блокирует поток и не проходит по конвенции.

**Решение.** Диалоги — часть React-дерева (как `PropertiesDialog`/`ArchiveDialog`): кастомный
overlay, Escape/клик по оверлею закрывают, клик по диалогу — нет; фокус на поле/кнопке
подтверждения. Промис-мост: `DualPanelManager` держит state ожидающего запроса и резолвит
Promise при подтверждении/отмене.

- `PromptDialog`: `title`, `initialValue?`, `onSubmit(value)`, `onCancel`. Enter = submit,
  Escape = cancel. Пустое значение → submit заблокирован.
- `ConfirmDialog`: `message`, `onConfirm`, `onCancel`. Кнопка подтверждения — акцентная
  (для удаления — `danger`-вариант).
- В `DualPanelManager`: заменить `deps.promptName`/`deps.confirm` на **внутренние**
  `promptName`/`confirm`, реализованные через state + Promise (deps-версии оставить в интерфейсе
  для DI-тестов, но дефолт больше не трогает `window.*`). `defaultPanelDeps`: убрать
  `globalThis.prompt/confirm`.

**Тесты:** PromptDialog/ConfirmDialog (submit/cancel/Escape/overlay/пустое значение);
DualPanelManager — mkdir и delete идут через кастомные диалоги (проверить, что `window.prompt`
не вызывается — можно шпионить `vi.spyOn(window,'prompt')` и убедиться, что не был вызван).

**Обновить model-knowledge:** запись про замену нативных prompt/confirm (в failures.md отмечено
как «временное нарушение» — снять).

---

## ✅ Задача B. SVG-иконки действий

**Файлы:** `src/assets/icons/new-folder.svg`, `copy.svg`, `move.svg`, `trash.svg`; настройка
рендера SVG как React-компонента (см. ниже); типовая декларация модуля `*.svg`.

**Источник геометрии.** ProcMix (`app/src/components/icons/*.tsx`) держит иконки как inline-TSX
(`CopyIcon`/`CutIcon`/`TrashIcon`/`PlusIcon`, `viewBox="0 0 16 16"`, `stroke="currentColor"`,
`strokeWidth="1.3"`). Это **противоречит** конвенции duoleaf (запрет inline-SVG в TS). Поэтому:
берём пути/`viewBox` из ProcMix, но сохраняем каждую иконку в отдельный `.svg`-файл. Маппинг:
`copy.svg` ← CopyIcon, `move.svg` ← CutIcon (ножницы = перенос) **или** ArrowRightIcon (уточнить
визуально — «переместить в другую панель» логичнее стрелкой, а не ножницами), `trash.svg` ←
TrashIcon, `new-folder.svg` ← FolderIcon+PlusIcon (совместить) или PlusIcon.

**Рендер `.svg` (решение по инфраструктуре).** Сейчас в duoleaf **нет** ни `vite-plugin-svgr`,
ни SVG-декларации, ни директории иконок. Два варианта:
- **(предпочтительно) `vite-plugin-svgr`** — импорт `import CopyIcon from "@/assets/icons/copy.svg?react"`
  даёт React-компонент, `currentColor` красится из CSS кнопки (наследует тему). Добавить пакет в
  `package.json`, плагин в `vite.config.ts`, декларацию `*.svg?react` в `vite-env.d.ts`. Это
  минимальная зависимость, соответствует правилу «SVG-файл, а не inline в TS».
- **(fallback без зависимостей) URL-импорт** `import url from "...svg"` в `<img src alt>` — но
  тогда `currentColor` не работает (img не наследует цвет), темизация иконки ломается. Для
  монохромных иконок под тему это плохо → выбираем svgr.

  **→ Выбор: `vite-plugin-svgr`.** (Подтвердить, что добавление dev-зависимости приемлемо — иначе
  fallback с фиксированными цветами через `mask`/CSS, что сложнее.)

**Общий компонент-обёртка `Icon`** не обязателен: импортируем именованные SVG-компоненты напрямую
в `PanelActionsBar`. `aria-hidden="true"` на SVG (кнопка несёт `aria-label`).

**Тесты:** отдельных тестов на SVG нет; покрытие — через рендер кнопок в Задаче C (проверяем
`aria-label`, не геометрию SVG). В `src/test/setup.ts` при необходимости мок `*.svg?react` →
простой stub-компонент (svgr в jsdom/vitest требует трансформа — проверить, что vitest
подхватывает плагин; иначе добавить мок в конфиг vitest).

---

## ✅ Задача C. Тулбар функциональных кнопок (`PanelActionsBar`) — по одному на панель

**Файлы:** `src/components/PanelActionsBar.tsx` (+`.module.css`); правки `FilePanel.tsx`
(рендерит свой тулбар), `DualPanelManager.tsx` (прокидывает направленные callback'и), i18n.

**Размещение.** **Свой тулбар в каждой панели** (решение №1) — строка в шапке `FilePanel` (рядом
со строкой пути / под ней, до колонок). Кнопки левой панели работают «из левой», правой — «из
правой». Общего тулбара нет.

**Проблема направления (важно).** Текущие `runCopyOrMove`/`runMkdir`/`runDelete` привязаны к
`activePanel`/`otherPanel` (глобально «активная»). Для тулбара-на-панель нужны операции,
**параметризованные стороной** (`"left"|"right"`), а не «активной». Рефакторинг:

- Ввести направленные версии в менеджере, напр. `copyFrom(sideFrom)`, `moveFrom(sideFrom)`,
  `mkdirIn(side)`, `deleteIn(side)` — где `from`/`side` определяют источник, а приёмник для
  copy/move — противоположная панель. Существующие «активная→соседняя» шорткаты выражаются через
  них (`activeId` → сторона). Так шорткаты и кнопки идут через **один** путь, без дублирования
  логики.
- `FilePanel` получает проп `actions: { onMkdir, onCopy, onMove, onDelete, hasTarget }`, уже
  привязанный к его стороне (замыкание в менеджере), и рендерит `PanelActionsBar`.

**Кнопки → направленные callback'и (для стороны панели S, противоположная O):**

| Кнопка      | Действие                        | i18n-ключ        | disabled когда              |
| ----------- | ------------------------------- | ---------------- | --------------------------- |
| Новая папка | `mkdirIn(S)`                    | `actions.mkdir`  | никогда                     |
| Копировать  | `copyFrom(S)` → в O, reload O   | `actions.copy`   | нет цели в S                |
| Переместить | `moveFrom(S)` → в O, reload S+O | `actions.move`   | нет цели в S                |
| Удалить     | `deleteIn(S)`                   | `actions.delete` | нет цели в S                |

**Семантика «копировать сразу в соседнее окно».** Кнопка «Копировать» панели S берёт её цель
(выделение или запись под курсором в **этой** панели) и копирует в путь панели O, затем
`O.reload()` — без промежуточного диалога. Backend — существующий `copyEntries`.

**«Есть ли цель» — per panel.** Вынести хелпер `targetsOfPanel(panel)` (выделенные, иначе под
курсором) — сейчас `targetsOf()` завязан на `activePanel`; параметризуем панелью. `hasTarget`
для каждой стороны вычисляется отдельно (кнопки левой/правой независимы).

**a11y/UI.** Кнопка — `type="button"`, `aria-label` (i18n) + SVG-иконка (Задача B),
фокус-состояние, `disabled`. Ошибки → существующий `reportError`→toast. Клик по кнопке не должен
менять активную панель неожиданно (или наоборот — фокусировать свою панель; уточнить UX — логично
активировать панель, чей тулбар нажали).

**Тесты:** PanelActionsBar (клик по кнопке зовёт соответствующий callback; disabled без цели);
FilePanel (тулбар отрендерен, кнопки проброшены); DualPanelManager (клик «Копировать» в левой →
`deps.copyEntries(left→right,...,false)`+`right.reload`; «Переместить» → `...true`+reload обеих;
«Удалить» → confirm→`deletePath`; «Новая папка» → prompt→`makeDir`; направление правой панели —
зеркально).

> **Реализовано (+rename):** тулбар получил пятую кнопку — **переименовать** (`onRename`),
> направленная операция `renameIn(side)` через `renamePath` в `DualPanelDeps`. Активация панели по
> клику подтверждена (кнопка делает свою панель активной). Иконка «Переместить» — стрелка.

## ✅ Задача D. Drag-and-drop выделения между панелями

**Файлы:** `src/lib/dragPayload.ts` (чистые сериализация/валидация payload + тесты),
`src/hooks/usePanelDnd.ts` (обработчики drag/drop), правки `FilePanel.tsx` (drag на строках,
drop на списке/директориях), i18n; опционально `types/dnd.ts`.

**Модель (по образцу ProcMix, адаптирована).**

- **Payload.** `{ sourceKind: "local"|"remote", alias?: string, paths: string[] }` — сериализуется
  в `dataTransfer` под приватным MIME `application/x-duoleaf-entries`. Приватный MIME =
  реагируем только на свои перетаскивания (внешние файлы ОС игнорируем в MVP-объёме).
  Чистые `encodeDragPayload`/`decodeDragPayload` (валидируют форму, ошибка парса → `null`).
- **DnD = всегда копирование** (источник не удаляется). Move остаётся на кнопке/шорткате F6.
  `effectAllowed='copy'`, `dropEffect='copy'`.

**Поведение.**

- **Drag start** (на строке, `draggable`): если перетаскиваемая строка входит в выделение —
  тащим всё выделение; иначе тащим только её (и делаем её выделением). Payload с абсолютными
  путями (`joinPath(panel.path, name)`). `setDragImage` на саму строку (чистый «чип», без
  ghost-артефактов — зафиксировано в ProcMix).
- **Drop-таргеты:**
  - на **директории** (строка-папка) → копировать в `joinPath(panelPath, dirName)`;
  - на **теле списка** соседней панели → копировать в её `panel.path`.
  - `dragover` вызывает `preventDefault()` только если MIME наш (иначе drop невозможен).
- **Источник = приёмник guard.** Если целевая директория совпадает с исходной (тот же source и
  тот же dir) — no-op (не копировать в себя). Первопричинная проверка на границе, не глушение.
- **Визуальная подсветка drop-таргета** (`data-drop-active`) на директории/теле под курсором;
  сбрасывается на `dragleave`/`drop`/`dragend`.

**Мост к операции.** DnD переиспользует **тот же** путь, что кнопка «копировать»: вызывает
`deps.copyEntries(fromSource, toSource, fromDir, toDir, entries, false)`. Значит нужно уметь
достроить `entries` из имён payload — либо тащить в payload сами `FileEntry` (проще и без
доп. листинга; payload сериализуем — `FileEntry` уже плоский), либо только имена + kind. Решение:
**класть в payload `{name, kind}[]`** (минимум для copyEntries: имя + признак директории), чтобы
не гнать полный `FileEntry` и не зависеть от полей прав/времени.

**Прокидывание в FilePanel.** Сейчас `FilePanel` не знает про copyEntries. Добавить проп-callback
`onDropEntries(targetDir, payload)` (или `onCopyInto`), который `DualPanelManager` реализует через
`deps.copyEntries` + reload приёмника. Drag-start FilePanel формирует payload сам (у него есть
`panel.source`/`panel.path`/выделение).

**Тесты:**

- `dragPayload.ts` — encode/decode round-trip, отбраковка мусора/чужого MIME.
- `usePanelDnd` — dragstart формирует payload (выделение vs одиночная строка), dragover ставит
  copy только для своего MIME, drop зовёт onDrop с корректным targetDir; guard «в себя».
- `FilePanel` — на строке есть `draggable`; drop на папке → `onDropEntries(dir, payload)`;
  drop на теле → `onDropEntries(panel.path, payload)`.
- `DualPanelManager` — drop из левой в правую зовёт `deps.copyEntries(left→right, ..., false)`
  + `right.reload()`; drop в ту же директорию — no-op.
- **Специфика окружения:** jsdom не реализует полноценный DnD/`DataTransfer` — использовать
  фейковый `DataTransfer` (объект с `types`/`getData`/`setData`/`setDragImage`), как это принято
  в тестах DnD; проверять именно наши обработчики, а не браузерный DnD-движок.

---

## ✅ Задача E. Документация и проверки

- `docs/ui-conventions.md`: добавить `PanelActionsBar`, `PromptDialog`, `ConfirmDialog`; отметить
  DnD-паттерн (приватный MIME, copy-only, drop-таргеты) в правилах FilePanel; снять из «ожидаемых
  кандидатов» пункт про кастомные prompt/confirm.
- `docs/glossary.md`: термины «Функциональная панель/тулбар», «Drag-and-drop (copy-only)»,
  «DragPayload», «drop-таргет».
- `.closecode/models/.../failures.md`: при обнаружении ловушек (jsdom DataTransfer, drag image).
- **Прогон:** `npm run typecheck`, `npm run lint`, `npm run test -- --run --coverage` (≥95% по
  всем метрикам), при затрагивании Rust — `cargo clippy`/`cargo test` (в этой задаче backend не
  трогаем — только frontend).

---

## Порядок выполнения (зависимости)

1. **A** (кастомные prompt/confirm) — фундамент: без него кнопки mkdir/delete тянут нативные модалки.
2. **B** (иконки) — нужны для C.
3. **C** (тулбар) — переиспользует A + B, зависит от существующих callback'ов.
4. **D** (DnD) — независим от C по коду, но переиспользует `copyEntries`; можно параллельно с C
   после A. Требует проп-моста в FilePanel.
5. **E** — по завершении.

## Решённые вопросы

1. **Размещение тулбара — по одному на панель** (в шапке каждой `FilePanel`), общего нет. Требует
   рефакторинга операций из «активная/соседняя» в направленные (`side`). См. Задачу C.
2. **DnD — строго copy-only** (как ProcMix); move остаётся на кнопке «Переместить»/F6.
3. **Иконки — геометрия из ProcMix, оформленная как `.svg`-файлы** в `src/assets/icons/` (не
   inline-TSX, как в ProcMix — конвенция duoleaf этого не допускает).

## Решения по инфраструктуре (закрыты при реализации)

- **`vite-plugin-svgr`** — добавлен как dev-зависимость; подключён в `vite.config.ts` и
  `vitest.config.ts`, декларация `*.svg?react` в `vite-env.d.ts`. Иконки красятся `currentColor`.
- **Иконка «Переместить»** — **стрелка-в-панель** (не ножницы).
- **Активация панели по клику на её тулбар** — **да**: клик по кнопке делает её панель активной
  перед выполнением операции (консистентность с курсором/выделением).
