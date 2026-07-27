# План: Directory Hotlist — быстрый доступ к путям (Ctrl+D)

> **Статус: реализовано** (включая последующую доработку — переключаемые вкладки вместо
> одновременных секций, упрощение текстового фильтра закладок, каскадный мультиселект-фильтр
> «Хост → Диск»). Проверки зелёные: `npm run typecheck`, `npm run lint`, `npm run test`
> (1385 тестов), `cargo clippy -- -D warnings`, `cargo test` (459 unit + 17 интеграционных).
> Идея-источник:
> [`docs/ideas/directory-hotlist-быстрый-доступ-к-путям-ctrl-d.md`](../ideas/directory-hotlist-быстрый-доступ-к-путям-ctrl-d.md).

## Цель

Быстрый доступ к избранным и недавно посещённым путям (local + remote) через `Ctrl+D`:
модальный диалог со списком закладок (переиспользует существующий `services/bookmarks`) и
историей посещённых директорий.

Отдельная постоянная панель `BookmarksBar` **не нужна** — этот план её НЕ подключает в UI.
`BookmarksBar` (компонент уже реализован и покрыт тестами) остаётся неиспользуемым/осиротевшим,
как и сейчас; вопрос его подключения выходит за рамки Hotlist и должен решаться отдельной
задачей/идеей, если вообще потребуется. `HotlistDialog` — единственная точка доступа к закладкам
в этом плане, и только на чтение/переход (без управления списком закладок из UI).

## Решения (согласовано)

- **История** — одна глобальная лента последних N (20) уникальных директорий, local+remote
  вперемешку (как история браузера), персистентная (Rust JSON-хранилище, тот же паттерн, что
  `storage::bookmarks`). Не per-source, не per-панель.
- **Ctrl+1..9** — не входит в объём этого плана (отложено идеей как «опционально»).
- **BookmarksBar — не подключается.** Ранее рассматривалась интеграция панели закладок в
  `DualPanelManager` в рамках этой задачи; решение пересмотрено — постоянная панель закладок не
  нужна. `BookmarksBar` остаётся как есть (реализован, протестирован, не рендерится нигде).
  `HotlistDialog` читает те же данные (`services/bookmarks`) напрямую, не через компонент
  `BookmarksBar`.
  - **Известный побочный эффект:** без `BookmarksBar` в UI нет кнопки «добавить текущий путь в
    закладки» — добавление новых закладок остаётся недоступно из интерфейса в рамках этого плана
    (только `bookmarks_add` через backend, если понадобится вручную/дебагом). Это сознательно
    принятый гэп, а не забытая часть объёма; если понадобится добавление закладок из UI —
    отдельная задача (например, добавить компактную кнопку «В закладки» прямо в `HotlistDialog`
    или в тулбар панели).
- **UI-паттерн** — модальный overlay-диалог (`HotlistDialog`), как `SearchDialog`/`ArchiveDialog`,
  а не позиционированный popover у активной панели.
- **Cross-source открытие** — полная смена источника с TOFU-флоу (переиспользует `changeSource`,
  как `HostSelector`), а не «только тот же source».
- **Триггер** — новый `PanelAction` (`hotlist`), доступен через клавиатуру (Ctrl+D) и как кнопка
  F-bar (в каталоге действий, НЕ в `DEFAULT_FBAR_ACTIONS` — не показывается по умолчанию).

## Архитектура

### Backend (Rust) — новое хранилище истории

Зеркалит `src-tauri/src/storage/bookmarks.rs` (см. `docs/glossary.md` — «Закладки»):

- `src-tauri/src/storage/history.rs`:
  - `HistoryTarget` — тот же тип формы, что `BookmarkTarget` (`Local { path }` /
    `Remote { alias, path }`).
  - `HistoryEntry { target: HistoryTarget, visitedAt: <serde-friendly timestamp> }`.
  - `HistoryStore` — `Vec<HistoryEntry>`, **не более `MAX_HISTORY_ENTRIES = 20`** записей;
    `push(target)`:
    - если та же цель уже есть — удаляет старую запись и добавляет новую **в начало** (most
      recent first), не создавая дубликат (как `BookmarkStore::add`, но здесь — «поднять наверх»,
      а не «вернуть id»).
    - обрезает хвост сверх лимита.
  - `from_json`/`to_json`/`load`/`save` — один в один с `BookmarkStore` (тот же паттерн).
- `src-tauri/src/commands/history.rs`:
  - `history_list() -> Result<Vec<HistoryEntry>, String>`.
  - `history_push(target: HistoryTarget) -> Result<(), String>` — вызывается фронтендом при
    коммите навигации (см. ниже).
  - Путь файла: `~/.config/duoleaf/history.json` (та же `dirs::config_dir()` логика, что
    `bookmarks_path()`).
- `src-tauri/src/storage/mod.rs` — добавить `pub mod history;` + реэкспорт.
- `src-tauri/src/lib.rs` — зарегистрировать `commands::history::history_list`,
  `commands::history::history_push` в `invoke_handler!`.

### Frontend — сервис + типы

- `src/types/history.ts` (зеркалит `src/types/bookmarks.ts`):
  - `HistoryEntry { target: BookmarkTarget-подобная форма, visitedAt: number }` — **переиспользует
    существующий `BookmarkTarget`/`targetOf`/`sourceOfBookmark` из `@/types/bookmarks`** вместо
    дублирования (не дублировать логику, см. AGENTS.md). История хранит `{ id, name, kind, path,
    alias? , visitedAt }`, где `name`/`kind`/`path`/`alias` — та же форма, что `Bookmark` (без
    отдельного `HistoryTarget` на фронте, если бэкенд отдаёт совместимую форму — см. ниже
    уточнение сериализации).
  - `isHistoryEntry` type guard (аналог `isBookmark`).
- `src/services/history.ts` (зеркалит `src/services/bookmarks.ts`):
  - `listHistory(): Promise<HistoryEntry[]>` → `invoke("history_list")`.
  - `pushHistory(target: BookmarkTarget): Promise<void>` → `invoke("history_push", { target })`.

### Frontend — запись истории при навигации

- В `usePanel.ts`: история пишется на успешный коммит навигации (`loadPath` после успеха), а не
  на каждый ре-рендер. Т.к. `usePanel` не должен знать про Tauri/историю напрямую (тестируется
  без окружения) — добавить опциональный колбэк `onNavigate?: (source, path) => void`, вызываемый
  из `loadPath` при успехе (аналог `resolveInitialPath` — уже есть похожий паттерн опционального
  инжекта). `DualPanelManager` передаёт замыкание `(source, path) => void pushHistory(targetOf(source, path))`,
  с `catch` (не ронять навигацию, если запись истории не удалась — best-effort, ошибка в
  `console`/молча игнорируется, как toast избыточен для фоновой операции).
  - Не писать историю для начальной загрузки при смене источника (`resolveInitialPath`),
    только для явной навигации (`navigateExplicit`/`navigateFresh`/`navigateBack`/
    `navigateForward`) — иначе лента забивается технической стартовой директорией на каждое
    переключение хоста. Проще всего: колбэк вызывается из `navigateExplicit`/`navigateBack`/
    `navigateForward`/`navigateFresh`, не из первого `loadPath` в эффекте смены source.

### Frontend — `HotlistDialog` (новый компонент)

`src/components/HotlistDialog.tsx` (+ `.module.css`), по образцу `SearchDialog`:

- Пропсы: `onOpen(target: BookmarkTarget): void` (переход), `onClose: () => void`,
  `deps?: HotlistDialogDeps` (`{ listBookmarks, addBookmark, removeBookmark, listHistory }` —
  инъекция для тестов, дефолты из `services/bookmarks` + `services/history`).
- Состояние: `bookmarks: Bookmark[]`, `history: HistoryEntry[]`, `activeTab`, `filter: string`
  (текстовый фильтр — чистые функции `filterBookmarksForHotlist`/`filterHistoryForHotlist` в
  `src/lib/hotlist.ts`, т.к. типы разные от `FileEntry`). Логика фильтра различается: закладки —
  только по подстроке **имени** (у закладки всегда есть осмысленное имя — фильтр по пути был бы
  избыточным шумом); история — по подстроке имени (basename) **или** полного пути (у истории нет
  пользовательского имени).
- Layout: две вкладки («Закладки» — из `bookmarks`, «История» — из `history`, most-recent-first),
  переключаемые кликом (`role="tablist"`/`role="tab"`, тот же паттерн, что `SettingsDialog`).
  Закладки открыты по умолчанию. Общее текстовое поле фильтра вверху диалога сужает список
  активной вкладки, значение сохраняется при переключении между вкладками. Клик/Enter по
  строке — `onOpen(target)` + закрыть диалог. Высота диалога фиксирована (`height`, не
  `max-height`) — не «прыгает» при переключении вкладок с разным числом записей.
- Кастомный overlay (Escape/клик вне закрывают, клик по диалогу — нет), как остальные диалоги.
- Пункты закладок кликабельны для перехода; кнопка «удалить» (как в `BookmarksBar`) не
  обязательна здесь (управление закладками остаётся в `BookmarksBar`) — Hotlist только **читает**
  закладки для быстрого перехода, не редактирует. Явно не дублировать add/remove UI.

### Frontend — интеграция в `DualPanelManager`

- Новый `PanelAction = "hotlist"` в `src/lib/panelShortcuts.ts` (добавить в `PANEL_ACTIONS`,
  `ACTION_LABEL_KEY`); `DEFAULT_KEYMAP.hotlist = [combo("d", { ctrl: true })]` в
  `src/lib/keymap.ts`. **Проверить отсутствие конфликта** — `Ctrl+D` пока не занят.
- `DualPanelManager`: `const [hotlistOpen, setHotlistOpen] = useState(false)`, добавить case
  `"hotlist"` в свитч `actionForEvent` (открывает `setHotlistOpen(true)`), добавить в
  `functionKeyActions.hotlist`, добавить `hotlistOpen` в список модалов, блокирующих остальные
  шорткаты (тот же список, что `searchOpen`/`archiveMode` и т.д.).
- Открытие записи (`onOpen`) — переиспользует ту же cross-source логику, что `changeSource`:
  если `target.kind === "remote"` и `alias` ≠ текущего `alias` активной панели (или активная
  панель `local`, а цель `remote`) → `void changeSource(activeId, { kind: "remote", alias })`,
  затем (после успешного коннекта) — переход на `path` через `pendingPathRef`-подобный механизм
  (переиспользовать `changeSourceToPathFor(activeId)` вместо чистого `changeSource`, т.к. он уже
  умеет "сменить источник + перейти на путь после реконнекта" — см. `usePanelTabs.restoreTab`).
  Если источник совпадает — просто `activePanel.navigateTo(path)`.
  - Открытие всегда идёт в **активной** панели/вкладке (не «новая вкладка») — консистентно с
    `BookmarksBar`/`SearchHit` (см. `docs/plans/tc-parity-ui.md` — «навигация в текущей активной
    вкладке»).
- Рендер `<HotlistDialog>` в блоке модалов, аналогично `<SearchDialog>`.

### `BookmarksBar` — намеренно вне объёма

`BookmarksBar` не рендерится, не подключается и не меняется в рамках этого плана. Общая функция
`openBookmarkTarget(target)` (cross-source переход) в `DualPanelManager` создаётся только для
`HotlistDialog.onOpen` — без параллельного использования в `BookmarksBar.onOpen`, т.к. последний
нигде не рендерится. `docs/ui-conventions.md` (запись «Панель закладок (BookmarksBar)») не
меняется — компонент остаётся зафиксирован как есть.

## i18n

Новые ключи (`ru`/`en`) в `src/i18n/messages.ts`:
- `settings.shortcuts.action.hotlist` — «Быстрый доступ к путям» / «Directory hotlist».
- `hotlist.title` — «Быстрый доступ к путям» / «Directory hotlist».
- `hotlist.filter.placeholder` — «Фильтр по имени/пути» / «Filter by name/path».
- `hotlist.section.bookmarks` — «Закладки» / «Bookmarks».
- `hotlist.section.history` — «История» / «History».
- `hotlist.empty.bookmarks` — «Закладок нет» / «No bookmarks».
- `hotlist.empty.history` — «История пуста» / «History is empty».
- `hotlist.close` — «Закрыть» / «Close».

## Тесты

- **Rust** (`storage::history`, `commands::history`): те же кейсы, что `bookmarks.rs` —
  round-trip JSON, `load` отсутствующего файла, лимит `MAX_HISTORY_ENTRIES` (обрезка хвоста),
  «повторный визит поднимает запись наверх без дубликата», путь файла содержит `history.json`.
- **Frontend unit**:
  - `src/lib/hotlist.test.ts` — `filterHotlistItems` (пустой фильтр = без изменений, регистро-
    независимость, пустой результат).
  - `src/services/history.test.ts` — зеркалит `bookmarks.test.ts` (list/push, невалидный формат
    от backend → `throw`).
  - `src/types/history.test.ts` — `isHistoryEntry` guard edge cases.
- **Frontend component**:
  - `src/components/HotlistDialog.test.tsx` — рендер секций, фильтр сужает обе секции, клик по
    закладке/истории вызывает `onOpen` с ожидаемым `target` и закрывает диалог, Escape/клик по
    оверлею закрывают, клик по диалогу — нет.
  - `src/components/DualPanelManager.test.tsx` (+тесты): `Ctrl+D` открывает `HotlistDialog` для
    активной панели; открытие local-записи навигирует активную панель; открытие remote-записи с
    отличным alias запускает `changeSource`-флоу (переиспользовать существующие моки
    `deps.connect`/`HostKeyPrompt`/`PasswordPrompt` из блока «хост-селектор» тестов).
    `BookmarksBar` в этих тестах не затрагивается — он не рендерится в `DualPanelManager`.
  - `panelShortcuts.test.ts` — `hotlist` action резолвится по `Ctrl+D`, не конфликтует с
    остальными дефолтами (`findComboConflict`-подобная проверка на весь `DEFAULT_KEYMAP`).
  - `usePanel.test.tsx` — `onNavigate` вызывается на `navigateExplicit`/`navigateBack`/
    `navigateForward`/`navigateFresh`, НЕ вызывается на начальную загрузку/смену source.
- Регрессия: прогнать полный `npm run test` и `cargo test` — ничего не сломано.

## Файлы

**Backend (новые):** `src-tauri/src/storage/history.rs`, `src-tauri/src/commands/history.rs`.
**Backend (правки):** `src-tauri/src/storage/mod.rs`, `src-tauri/src/lib.rs`.

**Frontend (новые):** `src/types/history.ts` (+`.test.ts`), `src/services/history.ts`
(+`.test.ts`), `src/lib/hotlist.ts` (+`.test.ts`), `src/components/HotlistDialog.tsx`
(+`.module.css`, `.test.tsx`).

**Frontend (правки):** `src/lib/panelShortcuts.ts`, `src/lib/keymap.ts`, `src/lib/keymap.test.ts`,
`src/hooks/usePanel.ts` (+`.test.tsx`), `src/components/DualPanelManager.tsx`
(+`.test.tsx`), `src/i18n/messages.ts`, `docs/glossary.md` (новые термины: «История посещённых
путей», «Directory Hotlist»), `docs/ui-conventions.md` (реестр `HotlistDialog`; запись
`BookmarksBar` не трогается).

**Не изменяется:** `src/components/BookmarksBar.tsx`, `src/components/BookmarksBar.module.css`,
`src/components/BookmarksBar.test.tsx`, `src/components/DualPanelManager.module.css`.

## Порядок реализации

1. Backend: `storage::history` + `commands::history` + регистрация в `lib.rs` (независимо,
   можно параллельно с шагом 2).
2. Frontend типы/сервис: `types/history.ts`, `services/history.ts`.
3. `usePanel`: колбэк `onNavigate` + тесты.
4. `lib/hotlist.ts` (чистый фильтр) + тесты.
5. `PanelAction.hotlist` в `panelShortcuts.ts`/`keymap.ts` + тесты конфликтов.
6. `HotlistDialog` компонент + тесты.
7. Интеграция в `DualPanelManager`: рендер `HotlistDialog`, шорткат/F-bar action, функция
   `openBookmarkTarget` (cross-source переход). `BookmarksBar` не трогается.
8. i18n ключи (ru/en).
9. Обновить `docs/glossary.md`/`docs/ui-conventions.md`.
10. Полный прогон: `npm run typecheck`, `npm run lint`, `npm run test`, `cargo clippy -- -D
    warnings`, `cargo test`.
