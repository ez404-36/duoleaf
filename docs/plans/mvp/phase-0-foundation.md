---
id: ""
title: "Фаза 0 — Каркас"
tags: [mvp, phase-0, foundation, tauri]
status: done
priority: high
linkedDialogIds: []
createdBy: null
createdAt: "2026-07-16T00:00:00.000Z"
updatedAt: "2026-07-17T00:00:00.000Z"
---

# Фаза 0 — Каркас

Базовый каркас standalone-приложения. Разблокирует все последующие фазы.
См. [обзор](./00-overview.md).

---

## Задача 1 — Инициализация standalone Tauri 2.0 проекта

**Зависит от:** —

### Context

- **Общая цель:** кроссплатформенный двухпанельный файловый менеджер на Tauri 2.0 + Rust +
  React 19 + TS 5.
- **Архитектурные решения:** standalone-проект (`src-tauri/` — Rust backend, `src/` — React
  frontend). Строгий TS, единый тулинг качества.
- **Связанная работа:** это фундамент; фазы 1 и 2 стартуют сразу после и могут идти параллельно.

### Objective

- Рабочий скелет приложения: окно открывается, весь тулинг качества настроен и зелёный.

### Deliverables

- Инициализация Tauri 2.0 проекта: `src-tauri/` (Rust) + `src/` (React 19 + TS 5).
- Конфигурация strict TypeScript (`tsconfig.json` со strict-режимом).
- ESLint + правила проекта; Vitest для frontend-тестов.
- `cargo clippy` в конфигурации `-D warnings`.
- `theme.css` — базовые токены темы.
- App-shell: корневой layout приложения (каркас двухпанельной раскладки без логики).

### File References

- `src-tauri/` — Rust backend (Cargo.toml, tauri.conf.json, `src/main.rs`).
- `src/` — React frontend (app-shell, точка входа).
- `tsconfig.json`, `.eslintrc*`, `vitest.config.ts`.
- `src/theme.css`.

### Success Criteria

- `npm run tauri dev` открывает окно.
- typecheck + lint + `cargo clippy -D warnings` — зелёные.

### Notes

- Заложить структуру каталогов под будущие модули: `src-tauri/src/core/`, `src-tauri/src/security/`,
  `src-tauri/src/storage/`, `src/types/`, `src/components/`.
- Проверить лицензионную чистоту базовых зависимостей на старте (см. риск «Лицензии»).
