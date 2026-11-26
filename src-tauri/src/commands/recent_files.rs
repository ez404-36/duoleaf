//! Tauri-команды недавних файлов (вкладка «Недавние файлы» Directory Hotlist).
//!
//! Тонкий слой: разрешает путь файла хранилища, загружает/сохраняет
//! [`RecentFileStore`] на каждую операцию (как история и закладки). Вся
//! логика хранилища и её тесты — в [`crate::storage::recent_files`].

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::storage::recent_files::{
    RecentFileAction, RecentFileEntry, RecentFileStore, RecentFileTarget,
};

/// Возвращает путь к файлу недавних файлов (`~/.config/duoleaf/recent_files.json`).
fn recent_files_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .ok_or_else(|| "не удалось определить директорию конфигурации".to_string())?;
    Ok(base.join("duoleaf").join("recent_files.json"))
}

/// Текущее unix-время в секундах (`0`, если системные часы до `UNIX_EPOCH`).
fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/// Возвращает все записи недавних файлов most-recent-first.
#[tauri::command]
pub fn recent_files_list() -> Result<Vec<RecentFileEntry>, String> {
    let path = recent_files_path()?;
    let store = RecentFileStore::load(&path).map_err(|e| e.to_string())?;
    Ok(store.list().to_vec())
}

/// Регистрирует доступ к `target` с действием `action` (текущий момент).
/// Поднимает существующую запись наверх без дубликата; обрезает хвост сверх лимита.
#[tauri::command]
pub fn recent_files_push(target: RecentFileTarget, action: RecentFileAction) -> Result<(), String> {
    let path = recent_files_path()?;
    let mut store = RecentFileStore::load(&path).map_err(|e| e.to_string())?;
    store.push(target, action, now_secs());
    store.save(&path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recent_files_path_ends_with_expected() {
        // В обычном окружении config_dir доступен; иначе — корректная ошибка.
        match recent_files_path() {
            Ok(p) => {
                assert!(p.ends_with("recent_files.json"));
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
        let mut store = RecentFileStore::new();
        store.push(
            RecentFileTarget::Local {
                path: "/tmp/x.txt".into(),
            },
            RecentFileAction::Opened,
            now_secs(),
        );
        assert_eq!(store.list().len(), 1);
    }
}
