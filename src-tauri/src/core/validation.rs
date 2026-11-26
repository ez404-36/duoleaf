//! Валидаторы путей (эталон из ProcMix), используемые файловыми операциями
//! в Фазах 4–5. Здесь — только чистые функции без ввода-вывода.

/// Проверяет, что удалённый путь безопасен для операций.
///
/// Путь считается безопасным, если он:
/// - непустой;
/// - абсолютный (начинается с `/`);
/// - не содержит сегментов `..` (защита от выхода за пределы);
/// - не содержит NUL-байта или управляющих символов.
#[must_use]
pub fn is_safe_remote_path(path: &str) -> bool {
    if path.is_empty() || !path.starts_with('/') {
        return false;
    }
    if path.contains('\0') || path.chars().any(|c| c.is_control()) {
        return false;
    }
    // Сегмент ровно `..` запрещён; `...` или имена с точками — допустимы.
    !path.split('/').any(|seg| seg == "..")
}

/// Проверяет, является ли путь корневым/критичным целевым для удаления.
///
/// Возвращает `true` для путей, удаление которых почти наверняка ошибка:
/// корень `/`, домашняя директория пользователя, и корни Windows-дисков
/// (`C:\`, `C:/`). Такие цели должны требовать дополнительного подтверждения
/// или блокироваться.
#[must_use]
pub fn is_root_delete_target(path: &str) -> bool {
    let trimmed = path.trim_end_matches(['/', '\\']);

    // Unix-корень: пустая строка после срезания слэшей.
    if trimmed.is_empty() {
        return true;
    }

    // Windows-корень диска: `C:` после срезания слэшей.
    let bytes = trimmed.as_bytes();
    if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return true;
    }

    false
}

/// Как [`is_root_delete_target`], но дополнительно считает критичной домашнюю
/// директорию `home`.
#[must_use]
pub fn is_root_or_home_delete_target(path: &str, home: &str) -> bool {
    if is_root_delete_target(path) {
        return true;
    }
    let normalize = |p: &str| p.trim_end_matches(['/', '\\']).to_string();
    !home.is_empty() && normalize(path) == normalize(home)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_normal_absolute_paths() {
        assert!(is_safe_remote_path("/home/user/file.txt"));
        assert!(is_safe_remote_path("/"));
        assert!(is_safe_remote_path("/a/b/c"));
    }

    #[test]
    fn rejects_empty_path() {
        assert!(!is_safe_remote_path(""));
    }

    #[test]
    fn rejects_relative_path() {
        assert!(!is_safe_remote_path("home/user"));
        assert!(!is_safe_remote_path("./file"));
    }

    #[test]
    fn rejects_parent_traversal_segment() {
        assert!(!is_safe_remote_path("/home/../etc/passwd"));
        assert!(!is_safe_remote_path("/.."));
        assert!(!is_safe_remote_path("/a/b/.."));
    }

    #[test]
    fn allows_dotdotdot_and_dotfiles() {
        assert!(is_safe_remote_path("/home/.../weird"));
        assert!(is_safe_remote_path("/home/.config"));
        assert!(is_safe_remote_path("/home/..file"));
    }

    #[test]
    fn rejects_nul_and_control_chars() {
        assert!(!is_safe_remote_path("/home/\0/file"));
        assert!(!is_safe_remote_path("/home/\tfile"));
        assert!(!is_safe_remote_path("/home/\nfile"));
    }

    #[test]
    fn root_target_detected() {
        assert!(is_root_delete_target("/"));
        assert!(is_root_delete_target("//"));
        assert!(is_root_delete_target(""));
    }

    #[test]
    fn windows_drive_root_detected() {
        assert!(is_root_delete_target("C:\\"));
        assert!(is_root_delete_target("C:/"));
        assert!(is_root_delete_target("D:"));
        assert!(is_root_delete_target("z:\\\\"));
    }

    #[test]
    fn non_root_target_not_flagged() {
        assert!(!is_root_delete_target("/home/user"));
        assert!(!is_root_delete_target("C:\\Users\\me"));
        assert!(!is_root_delete_target("/a"));
    }

    #[test]
    fn not_a_drive_letter() {
        assert!(!is_root_delete_target("ab:"));
        assert!(!is_root_delete_target("1:"));
    }

    #[test]
    fn home_target_detected_with_helper() {
        assert!(is_root_or_home_delete_target("/home/user", "/home/user"));
        assert!(is_root_or_home_delete_target("/home/user/", "/home/user"));
        assert!(!is_root_or_home_delete_target(
            "/home/user/docs",
            "/home/user"
        ));
    }

    #[test]
    fn home_helper_still_flags_root() {
        assert!(is_root_or_home_delete_target("/", "/home/user"));
    }

    #[test]
    fn home_helper_empty_home_only_flags_root() {
        assert!(!is_root_or_home_delete_target("/home/user", ""));
        assert!(is_root_or_home_delete_target("/", ""));
    }
}
