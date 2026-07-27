---
id: 69fc40e4-a393-4840-b655-631cc7ceae42
title: Directory Hotlist — быстрый доступ к путям (Ctrl+D)
tags:
  - navigation
  - ux
  - total-commander
  - frontend
status: done
priority: high
linkedDialogIds: []
createdBy: dev-user
createdAt: "2026-07-20T09:13:59.987Z"
updatedAt: "2026-07-26T00:00:00.000Z"
---

> **Реализовано.** План: [`docs/plans/directory-hotlist.md`](../plans/directory-hotlist.md).
> Ctrl+1..9 и подключение `BookmarksBar` к UI сознательно оставлены вне объёма (см. план).

## Проблема

В Duoleaf уже есть `BookmarksBar` — статичный список избранных local/remote путей, всегда
видимый на экране. Но нет быстрого способа (a) прыгнуть в недавно посещённую директорию без
клика по бару и без набора пути руками, и (b) назначить горячую клавишу на конкретную закладку.

Total Commander решает это через `Ctrl+D` — dropdown-список избранных путей у курсора плюс
историю посещений, с возможностью цифровых горячих клавиш (`Ctrl+1`..`Ctrl+9`) на любимые пути.

## Предложение

- **История посещённых путей** — храним последние N (например, 20) уникальных директорий на
панель (или глобально), в порядке посещения. Источник данных — уже существующий
`PanelController.navigateTo`/back-forward стек в `usePanel.ts`, не нужен новый механизм
слежения, только персистентность (аналогично тому, как уже хранятся bookmarks — небольшой
JSON под user config dir, см. README: "bookmarks и host metadata... JSON-файлы").
- `**Ctrl+D**` — открывает компактный dropdown/popover у активной панели: сверху — закладки
(из существующего `BookmarksBar`-хранилища), снизу — история посещений. Fuzzy-фильтр по
вводу текста (аналогично уже существующему `pathSuggest.ts`/`usePathSuggestions.ts`).
- Опционально: `Ctrl+1`..`Ctrl+9` — мгновенный переход на N-ю закладку без открытия dropdown
(TC-подобное поведение).

## Оценка объёма

Малая-средняя фича, чисто фронтенд. Переиспользует существующие сервисы:
`services/bookmarks.ts`, `lib/pathSuggest.ts`, `hooks/usePathSuggestions.ts`, стек навигации
`usePanel.ts`. Нужен новый компонент диалога/попапа (по образцу `SearchDialog`/
`ArchiveDialog` — кастомный overlay, `Escape` закрывает, `data-testid` на элементах) и, если
нужна персистентность истории, — небольшое расширение `storage/`-слоя на Rust-стороне
(аналогично уже существующему хранению bookmarks/host metadata).

## Связанные файлы

`src/components/BookmarksBar.tsx`, `src/services/bookmarks.ts`, `src/lib/pathSuggest.ts`,
`src/hooks/usePanel.ts`, `src/lib/panelShortcuts.ts` (новый action `openHotlist`).
