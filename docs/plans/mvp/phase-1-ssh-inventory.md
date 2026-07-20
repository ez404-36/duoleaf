---
id: ""
title: "Фаза 1 — SSH-инвентарь (перенос)"
tags: [mvp, phase-1, ssh, inventory, procmix]
status: done
priority: high
linkedDialogIds: []
createdBy: null
createdAt: "2026-07-16T00:00:00.000Z"
updatedAt: "2026-07-17T00:00:00.000Z"
---

# Фаза 1 — SSH-инвентарь (перенос)

Перенос управления SSH-хостами из ProcMix. Независима от нативного транспорта — идёт
параллельно с [Фазой 2](./phase-2-native-transport.md). См. [обзор](./00-overview.md).

---

## Задача 2 — Перенос SSH-инвентаря из ProcMix

**Зависит от:** 1

### Context

- **Общая цель:** управлять SSH-хостами так же, как в ProcMix (парсинг `~/.ssh/config` +
  метаданные + keychain).
- **Архитектурные решения:** переносится существующий, проверенный код инвентаря; сам
  транспорт при этом заменяется на нативный (Фаза 2) — инвентарь от транспорта не зависит.
- **Связанная работа:** результат (список хостов, alias) — вход для Фазы 2 (подключение) и
  Фазы 4 (выбор источника панели).

### Objective

- Функциональный список SSH-хостов: чтение из `~/.ssh/config`, CRUD, reachability-check.

### Deliverables

- Перенос Rust-модулей:
  - `core/ssh/*` — парсер `~/.ssh/config`, provider-registry, inventory, watch,
    reachability-check, history.
  - `storage/ssh_host_meta.rs` — метаданные хостов.
  - `security/ssh_password.rs` — keychain.
- Перенос TS: `types/sshHost.ts`.
- Сервис + UI списка хостов (create/edit/delete/rename).
- Валидаторы (эталон из ProcMix): `is_safe_remote_path`, `is_root_delete_target` — перенести
  для последующих фаз.

### File References

- `src-tauri/src/core/ssh/*`
- `src-tauri/src/storage/ssh_host_meta.rs`
- `src-tauri/src/security/ssh_password.rs`
- `src/types/sshHost.ts`
- `src/components/**` — UI списка хостов.

### Success Criteria

- Список хостов подтягивается из `~/.ssh/config`.
- Работают create / edit / delete / rename.
- Reachability-check показывает доступность хоста.

### Notes

- `is_safe_alias` (option-injection в argv) **не нужен** — в нативной модели alias не попадает
  в argv (см. решение «Только SFTP, без remote exec»).
- Модули переносятся как код (эталон рабочий), но проверить совместимость с Tauri 2.0 API.
