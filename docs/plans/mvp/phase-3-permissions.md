---
id: ""
title: "Фаза 3 — Права и метаданные"
tags: [mvp, phase-3, permissions, chmod, chown, metadata]
status: done
priority: medium
linkedDialogIds: []
createdBy: null
createdAt: "2026-07-16T00:00:00.000Z"
updatedAt: "2026-07-17T00:00:00.000Z"
---

# Фаза 3 — Права и метаданные

Управление правами и метаданными (chmod/chown/utimes, симлинки) для remote и local.
См. [обзор](./00-overview.md). Внутренняя цепочка: **7 → 8**.

---

## Задача 7 — Нативные chmod/chown/utimes (remote + local)

**Зависит от:** 5

### Context

- **Общая цель:** менять права/владельца/времена файлов на remote (SFTP setstat/fsetstat) и
  локально.
- **Архитектурные решения:** remote — нативные SFTP-атрибуты; local — `PermissionsExt`,
  `chown`, `filetime`. Windows — только доступные атрибуты + чистая деградация.
- **Связанная работа:** результат отображается в листинге (Фаза 4); UI прав — задача 8.

### Objective

- chmod/chown/utimes применяются и отражаются в листинге; Windows-деградация задокументирована.

### Deliverables

- Remote: нативные `chmod` / `chown` / `utimes` через SFTP setstat/fsetstat.
- Local (Unix): `PermissionsExt`, `chown`, `filetime`.
- Windows: доступные атрибуты + чистая деградация недоступных полей.

### File References

- `src-tauri/src/core/sftp_native/attrs.rs` — remote setstat/fsetstat.
- `src-tauri/src/core/local_fs/**` — локальные аналоги (Unix + Windows-ветки).

### Success Criteria

- Изменения прав/владельца/времён отражаются в листинге.
- Windows-деградация задокументирована.

### Notes

- Риск: `chown` требует root на remote — частый `Permission denied` показывать как
  ожидаемую ошибку, не как сбой.
- Риск Windows-паритета: uid/gid/chmod неприменимы к локальной Windows-ФС — скрывать/
  деградировать поля.

---

## Задача 8 — UI свойств / прав

**Зависит от:** 7

### Context

- **Общая цель:** диалог редактирования прав и метаданных файла.
- **Архитектурные решения:** rwx-матрица + числовой ввод mode; uid/gid; времена; цель симлинка.
- **Связанная работа:** вызывает операции задачи 7; интегрируется в панели Фазы 4.

### Objective

- Функциональный диалог свойств, применяющий изменения прав/метаданных.

### Deliverables

- Диалог свойств/прав:
  - mode-биты: rwx-матрица + числовой ввод.
  - uid / gid.
  - времена (atime/mtime).
  - цель симлинка.
- Деградация недоступных полей на Windows (скрытие/disabled).

### File References

- `src/components/**` — диалог свойств.
- `src/types/**` — типы атрибутов.

### Success Criteria

- Диалог показывает текущие права/метаданные и применяет изменения.
- На Windows недоступные поля деградируют чисто.

### Notes

- Числовой mode и rwx-матрица синхронизированы (двусторонняя привязка).
