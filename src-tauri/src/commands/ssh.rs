//! Tauri-команды управления SSH-инвентарём.
//!
//! Тонкий слой: разрешает путь `~/.ssh/config`, делегирует в
//! [`InventoryService`] и маппит ошибки в строки для frontend.
//! Вся логика и её тесты — в `core::ssh`.

use std::time::Duration;

use crate::core::ssh::{
    check_reachability, default_config_path, HostDraft, InventoryService, Reachability, SshHost,
};

/// Строит сервис инвентаря на пользовательском `~/.ssh/config`.
fn service() -> Result<InventoryService, String> {
    let path = default_config_path()
        .ok_or_else(|| "не удалось определить домашнюю директорию".to_string())?;
    Ok(InventoryService::new(path))
}

/// Возвращает список SSH-хостов из `~/.ssh/config`.
#[tauri::command]
pub fn ssh_list_hosts() -> Result<Vec<SshHost>, String> {
    service()?.list_hosts().map_err(|e| e.to_string())
}

/// Создаёт новый хост.
#[tauri::command]
pub fn ssh_create_host(alias: String, draft: HostDraft) -> Result<(), String> {
    service()?
        .create_host(&alias, &draft)
        .map_err(|e| e.to_string())
}

/// Редактирует существующий хост.
#[tauri::command]
pub fn ssh_edit_host(alias: String, draft: HostDraft) -> Result<(), String> {
    service()?
        .edit_host(&alias, &draft)
        .map_err(|e| e.to_string())
}

/// Удаляет хост.
#[tauri::command]
pub fn ssh_delete_host(alias: String) -> Result<(), String> {
    service()?.delete_host(&alias).map_err(|e| e.to_string())
}

/// Переименовывает хост.
#[tauri::command]
pub fn ssh_rename_host(old_alias: String, new_alias: String) -> Result<(), String> {
    service()?
        .rename_host(&old_alias, &new_alias)
        .map_err(|e| e.to_string())
}

/// Проверяет доступность хоста TCP-подключением на указанный порт.
#[tauri::command]
pub fn ssh_check_reachability(host: String, port: u16, timeout_ms: Option<u64>) -> Reachability {
    let timeout = timeout_ms.map_or(Duration::from_secs(3), Duration::from_millis);
    check_reachability(&host, port, timeout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn service_builds_when_home_resolvable() {
        // В тест-окружении home обычно доступен; если нет — команда вернёт Err,
        // что также корректно обрабатывается.
        match service() {
            Ok(svc) => assert!(svc.config_path().ends_with("config")),
            Err(msg) => assert!(msg.contains("домашнюю директорию")),
        }
    }

    #[test]
    fn reachability_command_unreachable_for_bad_host() {
        let result = ssh_check_reachability(
            "invalid.host.does.not.exist.duoleaf".into(),
            22,
            Some(300),
        );
        assert!(!result.is_reachable());
    }

    #[test]
    fn reachability_command_default_timeout_path() {
        // timeout_ms = None → используется дефолт; несуществующий хост.
        let result =
            ssh_check_reachability("invalid.host.does.not.exist.duoleaf".into(), 22, None);
        assert!(!result.is_reachable());
    }
}
