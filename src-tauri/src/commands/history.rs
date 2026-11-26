//! Tauri-команды истории посещённых директорий (Directory Hotlist, `Ctrl+D`).
//!
//! Тонкий слой: разрешает путь файла истории, загружает/сохраняет
//! [`HistoryStore`] на каждую операцию (как закладки и SSH-инвентарь). Вся
//! логика хранилища и её тесты — в [`crate::storage::history`].

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::storage::history::{HistoryEntry, HistoryStore, HistoryTarget};

/// Возвращает путь к файлу истории (`~/.config/duoleaf/history.json`).
fn history_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .ok_or_else(|| "не удалось определить директорию конфигурации".to_string())?;
    Ok(base.join("duoleaf").join("history.json"))
}

/// Текущее unix-время в секундах (`0`, если системные часы до `UNIX_EPOCH`).
fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/// Возвращает все записи истории most-recent-first.
#[tauri::command]
pub fn history_list() -> Result<Vec<HistoryEntry>, String> {
    let path = history_path()?;
    let store = HistoryStore::load(&path).map_err(|e| e.to_string())?;
    Ok(store.list().to_vec())
}

/// Регистрирует посещение `target` (текущий момент). Поднимает существующую
/// запись наверх без дубликата; обрезает хвост сверх лимита.
#[tauri::command]
pub fn history_push(target: HistoryTarget) -> Result<(), String> {
    let path = history_path()?;
    let mut store = HistoryStore::load(&path).map_err(|e| e.to_string())?;
    store.push(target, now_secs());
    store.save(&path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_path_ends_with_expected() {
        // В обычном окружении config_dir доступен; иначе — корректная ошибка.
        match history_path() {
            Ok(p) => {
                assert!(p.ends_with("history.json"));
                assert!(p.to_string_lossy().contains("duoleaf"));
            }
            Err(msg) => assert!(msg.contains("конфигурации")),
        }
    }

    #[test]
    fn now_secs_is_positive_recent_timestamp() {
        // Sanity-check: не паникует и возвращает разумное (не нулевое в 2020+) значение.
        assert!(now_secs() > 1_600_000_000);
    }

    #[test]
    fn push_list_round_trip_via_store() {
        // Команды используют пользовательский путь; здесь проверяем ту же логику
        // на изолированном store, чтобы не трогать реальный конфиг пользователя.
        let mut store = HistoryStore::new();
        store.push(
            HistoryTarget::Local {
                path: "/tmp".into(),
            },
            now_secs(),
        );
        assert_eq!(store.list().len(), 1);
    }
}
