---
id: 62a30273-c217-4f15-afc5-e06586791298
title: Regex-режим поиска файлов/папок
tags:
  - search
  - regex
  - backend
  - frontend
  - rust
status: active
priority: medium
linkedDialogIds: []
createdBy: dev-user
createdAt: "2026-07-19T22:43:04.876Z"
updatedAt: "2026-07-19T22:43:04.876Z"
linkedIdeaIds: []
linkedReviewIds: []
---

# План: поддержка regex-паттернов в поиске файлов/папок

## Контекст (то, что уже есть)

Поиск — сквозная фича: `SearchDialog.tsx` (UI) → `services/search.ts` (invoke/listen) → Tauri-команда `search_start` (`commands/search.rs`) → `core::search::search()` (BFS-обход, `core/search/mod.rs`) → `matcher::NameMatcher` (сопоставление имени, `core/search/matcher.rs`).

Сейчас `NameMatcher` поддерживает только glob (`*`/`?`) или substring-fallback. Задача — добавить третий режим: **regex**, с переключателем в UI, без ломки существующего API/тестов.

`regex` crate уже есть в `Cargo.lock` (транзитивная зависимость, версия 1.13.1) — не подключён напрямую в `Cargo.toml` пакета `duoleaf`. Нужно явно добавить как прямую зависимость.

## Goal

Пользователь может переключить режим поиска в `SearchDialog` на «Regex» и ввести регулярное выражение (Rust `regex` crate синтаксис) для сопоставления с именем файла/папки — рекурсивно, на всех уровнях вложенности (обход уже рекурсивный, менять не нужно).

## Шаги

### 1. Backend: расширить `SearchQuery` типом режима сопоставления
**Файл:** `src-tauri/src/core/search/mod.rs`

- Добавить enum `MatchMode { Glob, Regex }` (`#[serde(rename_all = "lowercase")]`, `Default` = `Glob` для обратной совместимости старых вызовов).
- Добавить поле `pub mode: MatchMode` в `SearchQuery` (`#[serde(default)]`).
- Прокинуть `query.mode` в `NameMatcher::new(...)`.

**Риск:** `SearchQuery` уже сериализуется/десериализуется в тестах (`query_and_hit_serialize_camel_case`) — с `#[serde(default)]` старые JSON без поля `mode` продолжат парситься.

### 2. Backend: `NameMatcher` — добавить regex-ветку
**Файл:** `src-tauri/src/core/search/matcher.rs`

- Добавить зависимость `regex = "1"` в `src-tauri/Cargo.toml` (`[dependencies]`).
- `NameMatcher::new(pattern: &str, case_sensitive: bool, mode: MatchMode) -> Result<Self, SearchError>` — компиляция regex может завершиться ошибкой (невалидный паттерн), поднимается до вызывающего кода, не паникует.
  - Для case-insensitive regex использовать inline-флаг `(?i)` перед паттерном, а не lowercase-нормализацию текста.
  - Хранить `regex::Regex` в enum-варианте (`NameMatcher::Glob{..} | Substring{..} | Regex(Regex)` либо через `enum MatcherKind`).
- `matches()` для regex-режима — `regex.is_match(name)` (частичное совпадение, не полное — пользователь всегда может добавить `^`/`$` сам).
- Ошибку компиляции regex транслировать в новый вариант `SearchError::InvalidPattern(String)`.

### 3. Backend: прокинуть ошибку невалидного regex через `search()` и Tauri-команду
**Файлы:** `core/search/mod.rs`, `commands/search.rs`

- `search()` должен рано вернуть `Err(SearchError::InvalidPattern(..))`, если компиляция `NameMatcher` не удалась (до входа в BFS-цикл).
- `SearchError::Display` — добавить ветку для `InvalidPattern`.
- В `commands/search.rs`: при ошибке невалидного паттерна вернуть `Err` сразу из `search_start` (переиспользует существующий error-catch в `SearchDialog.tsx`, без изменения контракта событий).

### 4. Backend: юнит-тесты
**Файлы:** `matcher.rs`, `core/search/mod.rs`

- `matcher.rs`: тесты на regex-режим (case sensitive/insensitive, невалидный паттерн → `Err`, юникод-имена, частичное совпадение).
- `core/search/mod.rs`: тест `search()` с `mode: Regex` находит файлы по паттерну (напр. `^lib.*\.rs$`), и тест на `SearchError::InvalidPattern` при заведомо битом regex (напр. `"("`).
- `commands/search.rs`: тест сериализации нового поля `mode` (camelCase) в `SearchQuery`.

### 5. Frontend: типы
**Файл:** `src/types/search.ts`

- Добавить `export type SearchMatchMode = "glob" | "regex";`
- Добавить `readonly mode: SearchMatchMode;` в `SearchQuery`.

### 6. Frontend: UI переключателя в `SearchDialog.tsx`
**Файл:** `src/components/SearchDialog.tsx`

- Добавить `useState<SearchMatchMode>("glob")` рядом с `caseSensitive`/`maxDepth`.
- UI: radio-группа/toggle "Glob / Regex" рядом с полем `pattern` (`data-testid="search-mode-glob"` / `"search-mode-regex"`).
- Динамический placeholder поля pattern в зависимости от режима.
- Прокинуть `mode` в `SearchQuery` при вызове `deps.startSearch`.
- Ошибка компиляции regex приходит через существующий `catch` в `run()`.

### 7. Frontend: i18n
**Файл:** `src/i18n/messages.ts`

- Добавить ключи `search.mode.glob`, `search.mode.regex` (RU/EN), обновить подсказки паттерна под оба режима при необходимости.

### 8. Frontend: тесты
**Файлы:** `src/components/SearchDialog.test.tsx`, `src/services/search.test.ts`

- Тест: переключение на Regex меняет `query.mode` на `"regex"`.
- Тест: дефолтный режим — `"glob"`.
- Обновить существующие литералы `SearchQuery` (добавить `mode: "glob"`).

### 9. Проверка типобезопасности и сборки
- `npm run typecheck` (фронт).
- `cargo test` в `src-tauri` (unit + integration `search_integration.rs`).
- `cargo clippy` (`[lints.clippy] all = deny` — обрабатывать ошибки через `?`/`map_err`, не unwrap).

## Зависимости между шагами
1 → 2 → 3 (backend цепочка, строго последовательно)
4 может идти параллельно с 5-8 после фиксации backend API
5 → 6 → 7 → 8 (frontend цепочка)
9 — финальный шаг

## Риски
- **Невалидный regex от пользователя** — recoverable-ошибка, показывается в UI, не роняет поиск/приложение.
- **ReDoS** — Rust `regex` crate защищён от catastrophic backtracking по дизайну (linear-time NFA), доп. ограничения не нужны.
- **Совместимость `search_integration.rs`** — интеграционный тест строит `SearchQuery` напрямую, нужно добавить `mode: MatchMode::Glob` во все литералы.
- **case-insensitive regex + юникод** — использовать `(?i)` префикс, не ручной `to_lowercase()`.

## Критерии готовности
- Пользователь может переключиться на Regex, ввести `^test_.*\.rs$`, получить корректные рекурсивные результаты по всем вложенным директориям.
- Невалидный regex показывает читаемую ошибку в диалоге, не роняя приложение.
- Существующие glob/substring тесты и функциональность не сломаны (дефолт — glob).
- `cargo test`, `cargo clippy`, `npm run typecheck`, `vitest` проходят.

