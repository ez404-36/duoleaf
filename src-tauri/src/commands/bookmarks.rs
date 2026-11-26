//! Tauri-команды закладок путей (Фаза 5, задача 11).
//!
//! Тонкий слой: разрешает путь файла закладок, загружает/сохраняет
//! [`BookmarkStore`] на каждую операцию (как SSH-инвентарь работает с конфигом)
//! и генерирует стабильные id. Вся логика хранилища и её тесты — в
//! [`crate::storage::bookmarks`].

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::storage::bookmarks::{Bookmark, BookmarkEntryKind, BookmarkStore, BookmarkTarget};

/// Монотонный счётчик для уникальности id в пределах процесса (на случай
/// нескольких добавлений в одну секунду).
static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Возвращает путь к файлу закладок (`~/.config/duoleaf/bookmarks.json`).
fn bookmarks_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .ok_or_else(|| "не удалось определить директорию конфигурации".to_string())?;
    Ok(base.join("duoleaf").join("bookmarks.json"))
}

/// Генерирует стабильный уникальный id закладки.
fn make_id() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let n = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("bm-{secs}-{n}")
}

/// Возвращает все закладки в порядке добавления.
#[tauri::command]
pub fn bookmarks_list() -> Result<Vec<Bookmark>, String> {
    let path = bookmarks_path()?;
    let store = BookmarkStore::load(&path).map_err(|e| e.to_string())?;
    Ok(store.list().to_vec())
}

/// Добавляет закладку. Возвращает id (существующий при дубликате цели).
#[tauri::command]
pub fn bookmarks_add(
    target: BookmarkTarget,
    entry_kind: Option<BookmarkEntryKind>,
    name: Option<String>,
) -> Result<String, String> {
    let path = bookmarks_path()?;
    let mut store = BookmarkStore::load(&path).map_err(|e| e.to_string())?;
    let id = store.add(target, entry_kind.unwrap_or_default(), name, make_id());
    store.save(&path).map_err(|e| e.to_string())?;
    Ok(id)
}

/// Удаляет закладку по id. Возвращает `true`, если запись была.
#[tauri::command]
pub fn bookmarks_remove(id: String) -> Result<bool, String> {
    let path = bookmarks_path()?;
    let mut store = BookmarkStore::load(&path).map_err(|e| e.to_string())?;
    let removed = store.remove(&id);
    if removed {
        store.save(&path).map_err(|e| e.to_string())?;
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn make_id_is_unique_and_prefixed() {
        let a = make_id();
        let b = make_id();
        assert!(a.starts_with("bm-"));
        assert_ne!(a, b, "последовательные id должны различаться");
    }

    #[test]
    fn bookmarks_path_ends_with_expected() {
        // В обычном окружении config_dir доступен; иначе — корректная ошибка.
        match bookmarks_path() {
            Ok(p) => {
                assert!(p.ends_with("bookmarks.json"));
                assert!(p.to_string_lossy().contains("duoleaf"));
            }
            Err(msg) => assert!(msg.contains("конфигурации")),
        }
    }

    #[test]
    fn add_list_remove_round_trip_via_store() {
        // Команды используют пользовательский путь; здесь проверяем ту же логику
        // на изолированном store, чтобы не трогать реальный конфиг пользователя.
        let mut store = BookmarkStore::new();
        let id = store.add(
            BookmarkTarget::Local {
                path: "/tmp".into(),
            },
            BookmarkEntryKind::Directory,
            None,
            make_id(),
        );
        assert_eq!(store.list().len(), 1);
        assert!(store.remove(&id));
        assert!(store.is_empty());
    }
}
