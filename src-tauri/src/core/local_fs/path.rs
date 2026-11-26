//! Чистые операции над путями для навигации панелей.
//!
//! Remote-пути всегда POSIX (`/`). Local-пути обрабатываются нативно
//! (`std::path`). Функции чистые — полностью юнит-тестируются.

use std::path::{Path, PathBuf};

/// Соединяет remote (POSIX) путь с именем дочерней записи.
///
/// Нормализует двойные слэши на стыке. Не раскрывает `..`.
#[must_use]
pub fn posix_join(base: &str, name: &str) -> String {
    if base.is_empty() || base == "/" {
        return format!("/{}", name.trim_start_matches('/'));
    }
    format!(
        "{}/{}",
        base.trim_end_matches('/'),
        name.trim_start_matches('/')
    )
}

/// Родитель remote (POSIX) пути. Корень `/` остаётся `/`.
#[must_use]
pub fn posix_parent(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return "/".to_string();
    }
    match trimmed.rsplit_once('/') {
        Some(("", _)) => "/".to_string(),
        Some((parent, _)) => parent.to_string(),
        None => "/".to_string(),
    }
}

/// Соединяет локальный путь с именем дочерней записи (нативно).
#[must_use]
pub fn local_join(base: &Path, name: &str) -> PathBuf {
    base.join(name)
}

/// Родитель локального пути. Возвращает сам путь, если родителя нет (корень).
#[must_use]
pub fn local_parent(path: &Path) -> PathBuf {
    path.parent()
        .map_or_else(|| path.to_path_buf(), Path::to_path_buf)
}

/// Является ли remote-путь корнем.
#[must_use]
pub fn is_posix_root(path: &str) -> bool {
    let trimmed = path.trim_end_matches('/');
    trimmed.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn posix_join_normal() {
        assert_eq!(posix_join("/home/user", "file.txt"), "/home/user/file.txt");
    }

    #[test]
    fn posix_join_from_root() {
        assert_eq!(posix_join("/", "etc"), "/etc");
        assert_eq!(posix_join("", "etc"), "/etc");
    }

    #[test]
    fn posix_join_trims_extra_slashes() {
        assert_eq!(posix_join("/home/", "/file"), "/home/file");
        assert_eq!(posix_join("/home/", "file"), "/home/file");
    }

    #[test]
    fn posix_parent_of_nested() {
        assert_eq!(posix_parent("/home/user/file"), "/home/user");
        assert_eq!(posix_parent("/home/user"), "/home");
    }

    #[test]
    fn posix_parent_of_top_level_is_root() {
        assert_eq!(posix_parent("/home"), "/");
        assert_eq!(posix_parent("/home/"), "/");
    }

    #[test]
    fn posix_parent_of_root_is_root() {
        assert_eq!(posix_parent("/"), "/");
        assert_eq!(posix_parent(""), "/");
    }

    #[test]
    fn is_posix_root_detection() {
        assert!(is_posix_root("/"));
        assert!(is_posix_root("//"));
        assert!(is_posix_root(""));
        assert!(!is_posix_root("/home"));
    }

    #[test]
    fn local_join_appends() {
        let base = Path::new("/home/user");
        assert_eq!(
            local_join(base, "file.txt"),
            PathBuf::from("/home/user/file.txt")
        );
    }

    #[test]
    fn local_parent_of_nested() {
        assert_eq!(
            local_parent(Path::new("/home/user/file")),
            PathBuf::from("/home/user")
        );
    }

    #[test]
    fn local_parent_of_root_is_self() {
        assert_eq!(local_parent(Path::new("/")), PathBuf::from("/"));
    }
}
