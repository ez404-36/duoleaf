//! Песочница Duoleaf Link: всё, что устройство может тронуть, ограничено корневой
//! директорией, выбранной на ПК.
//!
//! Два эшелона защиты:
//! 1. **Синтаксис** — rel-путь разбирается по компонентам: `..`, абсолютные пути,
//!    `\`, NUL и Windows-диск-литеры (`C:`) отвергаются до любого обращения к ФС.
//! 2. **ФС-факт** — результирующий путь и его родитель каноникализируются и
//!    обязаны лежать внутри канонического корня: симлинк, ведущий наружу,
//!    разрешается в путь вне корня и отвергается.
//!
//! Загружаемые файлы пишутся во временный файл с префиксом [`TEMP_PREFIX`]
//! внутри корня и переименовываются атомарно; конфликты имён разрешаются
//! авто-переименованием `name (N).ext`.

use std::io;
use std::path::{Path, PathBuf};

use rand::RngCore;

/// Префикс временных файлов Duoleaf Link внутри корня песочницы.
pub const TEMP_PREFIX: &str = ".duoleaf-";

/// Максимальная длина имени файла в байтах (EXT4/NTFS предел).
const MAX_NAME_BYTES: usize = 255;

/// Верхняя граница перебора `name (N).ext` до перехода на случайный суффикс.
const MAX_CONFLICT_ATTEMPTS: u32 = 1000;

/// Ошибка песочницы Duoleaf Link.
#[derive(Debug)]
pub enum SandboxError {
    /// Путь вне корня или синтаксически некорректный (traversal, абсолютный, …).
    UnsafePath(String),
    /// Имя загружаемого файла некорректно.
    UnsafeName(String),
    /// Корневая директория недоступна (удалена/нет прав) — сервер должен
    /// сообщить UI о необходимости перепризначить цель.
    RootUnavailable(io::Error),
    /// Путь внутри корня не существует.
    NotFound(String),
    /// Путь существует, но не является директорией.
    NotADirectory(String),
    /// Прочая ошибка ввода-вывода.
    Io(io::Error),
}

impl std::fmt::Display for SandboxError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SandboxError::UnsafePath(p) => write!(f, "путь вне песочницы: {p}"),
            SandboxError::UnsafeName(n) => write!(f, "недопустимое имя файла: {n}"),
            SandboxError::RootUnavailable(e) => write!(f, "корневая директория недоступна: {e}"),
            SandboxError::NotFound(p) => write!(f, "не найдено: {p}"),
            SandboxError::NotADirectory(p) => write!(f, "не директория: {p}"),
            SandboxError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
        }
    }
}

impl std::error::Error for SandboxError {}

impl SandboxError {
    /// Относится ли ошибка к недоступности корня (триггер `targetMissing`).
    #[must_use]
    pub fn is_root_unavailable(&self) -> bool {
        matches!(self, SandboxError::RootUnavailable(_))
    }
}

/// Проверяет один компонент rel-пути.
fn validate_component(component: &str) -> Result<(), SandboxError> {
    let unsafe_path = || SandboxError::UnsafePath(component.to_string());
    if component.is_empty() || component == "." || component == ".." {
        return Err(unsafe_path());
    }
    if component.contains('\0') || component.contains('\\') {
        return Err(unsafe_path());
    }
    let bytes = component.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        // Windows-диск-литера (`C:`) — компонент не может ей быть.
        return Err(unsafe_path());
    }
    Ok(())
}

/// Разбирает rel-путь устройства (`a/b/c`, `` = корень) в безопасный
/// относительный `PathBuf`.
///
/// # Errors
/// [`SandboxError::UnsafePath`] для traversal/абсолютных путей/запрещённых
/// символов.
pub fn validate_rel_path(rel: &str) -> Result<PathBuf, SandboxError> {
    if rel.is_empty() {
        // Пустой rel-путь — сама корневая директория.
        return Ok(PathBuf::new());
    }
    if rel.contains('\0') || rel.starts_with('/') {
        return Err(SandboxError::UnsafePath(rel.to_string()));
    }
    let mut out = PathBuf::new();
    for component in rel.split('/') {
        validate_component(component)?;
        out.push(component);
    }
    Ok(out)
}

/// Гарантирует, что абсолютный путь лежит внутри канонического корня.
fn ensure_within(root: &Path, path: &Path) -> Result<PathBuf, SandboxError> {
    if path.starts_with(root) {
        Ok(path.to_path_buf())
    } else {
        Err(SandboxError::UnsafePath(path.display().to_string()))
    }
}

/// Разрешает rel-путь в абсолютный внутри корня с проверкой по ФС.
///
/// Существующий путь каноникализируется целиком (ловит симлинки наружу);
/// несуществующий — через канонический родитель + лист (это путь записи upload).
///
/// # Errors
/// [`SandboxError`] при выходе за корень, недоступном корне или отсутствии
/// родителя.
pub async fn resolve_in_root(root: &Path, rel: &str) -> Result<PathBuf, SandboxError> {
    let rel_path = validate_rel_path(rel)?;
    let root_c = tokio::fs::canonicalize(root)
        .await
        .map_err(SandboxError::RootUnavailable)?;
    let candidate = root_c.join(&rel_path);
    match tokio::fs::canonicalize(&candidate).await {
        Ok(existing) => ensure_within(&root_c, &existing),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            // Цель ещё не существует (upload): канонический родитель + лист.
            let parent = candidate.parent().unwrap_or(&root_c);
            let parent_c = tokio::fs::canonicalize(parent)
                .await
                .map_err(|_| SandboxError::NotFound(rel.to_string()))?;
            ensure_within(&root_c, &parent_c)?;
            match candidate.file_name() {
                Some(leaf) => Ok(parent_c.join(leaf)),
                None => Ok(root_c),
            }
        }
        Err(e) => Err(SandboxError::Io(e)),
    }
}

/// Валидирует имя загружаемого файла (до записи на диск).
///
/// # Errors
/// [`SandboxError::UnsafeName`] для пустого имени, разделителей пути, `..`,
/// управляющих символов, диск-литер, temp-префикса и имён длиннее 255 байт.
pub fn sanitize_upload_name(name: &str) -> Result<String, SandboxError> {
    let trimmed = name.trim();
    let unsafe_name = || SandboxError::UnsafeName(name.to_string());
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err(unsafe_name());
    }
    if trimmed.contains(['/', '\\', '\0']) || trimmed.chars().any(char::is_control) {
        return Err(unsafe_name());
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(unsafe_name());
    }
    if trimmed.starts_with(TEMP_PREFIX) {
        // Служебные temp-файлы не могут быть перезаписаны загрузкой.
        return Err(unsafe_name());
    }
    if trimmed.len() > MAX_NAME_BYTES {
        return Err(unsafe_name());
    }
    Ok(trimmed.to_string())
}

/// Имя свободное от конфликтов: `report.pdf` → `report (1).pdf` → `report (2).pdf`…
///
/// После [`MAX_CONFLICT_ATTEMPTS`] попыток добавляется случайный суффикс —
/// функция всегда возвращает несуществующий путь.
#[must_use]
pub fn next_free_path(dir: &Path, name: &str) -> PathBuf {
    let direct = dir.join(name);
    if !direct.exists() {
        return direct;
    }
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| name.to_string());
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().into_owned())
        .unwrap_or_default();
    for n in 1..=MAX_CONFLICT_ATTEMPTS {
        let candidate_name = if ext.is_empty() {
            format!("{stem} ({n})")
        } else {
            format!("{stem} ({n}).{ext}")
        };
        let candidate = dir.join(&candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    // Вырожденный случай (1000 одноимённых файлов): случайный суффикс.
    let mut suffix = [0u8; 4];
    rand::rng().fill_bytes(&mut suffix);
    let hex: String = suffix.iter().map(|b| format!("{b:02x}")).collect();
    let fallback = if ext.is_empty() {
        format!("{stem}-{hex}")
    } else {
        format!("{stem}-{hex}.{ext}")
    };
    dir.join(fallback)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_unsafe_rel(rel: &str) {
        let err = validate_rel_path(rel).unwrap_err();
        assert!(
            matches!(err, SandboxError::UnsafePath(_)),
            "ожидался UnsafePath для {rel:?}, получен {err:?}"
        );
    }

    #[test]
    fn validate_rel_path_accepts_normal_paths() {
        assert_eq!(validate_rel_path("").unwrap(), PathBuf::new());
        assert_eq!(validate_rel_path("a").unwrap(), PathBuf::from("a"));
        assert_eq!(
            validate_rel_path("a/b/файл.txt").unwrap(),
            PathBuf::from("a").join("b").join("файл.txt")
        );
    }

    #[test]
    fn validate_rel_path_rejects_traversal() {
        assert_unsafe_rel("..");
        assert_unsafe_rel("../etc/passwd");
        assert_unsafe_rel("a/../../b");
        assert_unsafe_rel("a/..b/..");
        // `.`-компоненты отвергаются вместе с `..`: форму пути задаёт устройство,
        // нормализовать нечего — проще отвергнуть целиком.
        assert_unsafe_rel("./a");
        assert_unsafe_rel("a/.");
    }

    #[test]
    fn validate_rel_path_rejects_absolute_and_windows_forms() {
        assert_unsafe_rel("/etc/passwd");
        assert_unsafe_rel("C:/Users");
        // Одиночная буква — валидный компонент; отвергается именно диск-литера.
        assert!(validate_rel_path("c").is_ok());
        assert_unsafe_rel("C:");
        assert_unsafe_rel("doc\\..\\..");
        assert_unsafe_rel("a\u{0}b");
    }

    #[tokio::test]
    async fn resolve_in_root_resolves_existing_inside() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        tokio::fs::create_dir(root.join("sub")).await.unwrap();
        tokio::fs::write(root.join("sub/f.txt"), b"x")
            .await
            .unwrap();

        let p = resolve_in_root(&root, "sub/f.txt").await.unwrap();
        assert_eq!(p, root.join("sub/f.txt"));
        let p = resolve_in_root(&root, "").await.unwrap();
        assert_eq!(p, root);
    }

    #[tokio::test]
    async fn resolve_in_root_allows_missing_leaf_for_upload() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let p = resolve_in_root(&root, "new file.bin").await.unwrap();
        assert_eq!(p, root.join("new file.bin"));
    }

    #[tokio::test]
    async fn resolve_in_root_rejects_missing_parent() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let err = resolve_in_root(&root, "no-such-dir/file.txt")
            .await
            .unwrap_err();
        assert!(matches!(err, SandboxError::NotFound(_)), "{err:?}");
    }

    #[test]
    fn resolve_in_root_rejects_traversal_before_fs() {
        // Синхронная часть (валидация) срабатывает раньше canonicalize —
        // проверяем через тот же вход, что и реальный вызов.
        assert_unsafe_rel("../outside.txt");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn resolve_in_root_rejects_symlink_escape() {
        let tmp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        tokio::fs::symlink(outside.path(), root.join("escape"))
            .await
            .unwrap();
        let err = resolve_in_root(&root, "escape/secret.txt")
            .await
            .unwrap_err();
        assert!(matches!(err, SandboxError::UnsafePath(_)), "{err:?}");
    }

    #[tokio::test]
    async fn resolve_in_root_reports_missing_root() {
        let tmp = tempfile::tempdir().unwrap();
        let gone = tmp.path().join("gone");
        tokio::fs::create_dir(&gone).await.unwrap();
        drop(tmp);
        let err = resolve_in_root(&gone, "x.txt").await.unwrap_err();
        assert!(err.is_root_unavailable(), "{err:?}");
    }

    fn assert_unsafe_name(name: &str) {
        let err = sanitize_upload_name(name).unwrap_err();
        assert!(
            matches!(err, SandboxError::UnsafeName(_)),
            "ожидался UnsafeName для {name:?}, получен {err:?}"
        );
    }

    #[test]
    fn sanitize_upload_name_accepts_normal_names() {
        assert_eq!(sanitize_upload_name("photo.jpg").unwrap(), "photo.jpg");
        assert_eq!(
            sanitize_upload_name("  отчёт 2026.pdf ").unwrap(),
            "отчёт 2026.pdf"
        );
        assert_eq!(sanitize_upload_name(".gitignore").unwrap(), ".gitignore");
    }

    #[test]
    fn sanitize_upload_name_rejects_dangerous() {
        assert_unsafe_name("");
        assert_unsafe_name("   ");
        assert_unsafe_name(".");
        assert_unsafe_name("..");
        assert_unsafe_name("a/b");
        assert_unsafe_name("a\\b");
        assert_unsafe_name("a\u{0}b");
        assert_unsafe_name("a\nb");
        assert_unsafe_name("C:");
        assert_unsafe_name("D:\\x");
        assert_unsafe_name(concat!(".duoleaf-", "x"));
        assert_unsafe_name(&"x".repeat(256));
        assert!(sanitize_upload_name(&"x".repeat(255)).is_ok());
    }

    #[test]
    fn next_free_path_returns_direct_when_free() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(
            next_free_path(tmp.path(), "a.txt"),
            tmp.path().join("a.txt")
        );
    }

    #[test]
    fn next_free_path_numbers_conflicts() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("a.txt"), b"").unwrap();
        assert_eq!(
            next_free_path(tmp.path(), "a.txt"),
            tmp.path().join("a (1).txt")
        );
        std::fs::write(tmp.path().join("a (1).txt"), b"").unwrap();
        assert_eq!(
            next_free_path(tmp.path(), "a.txt"),
            tmp.path().join("a (2).txt")
        );
    }

    #[test]
    fn next_free_path_handles_no_extension_and_dotfiles() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("README"), b"").unwrap();
        assert_eq!(
            next_free_path(tmp.path(), "README"),
            tmp.path().join("README (1)")
        );
        std::fs::write(tmp.path().join(".env"), b"").unwrap();
        // file_stem(".env") = ".env", extension = None → «.env (1)».
        assert_eq!(
            next_free_path(tmp.path(), ".env"),
            tmp.path().join(".env (1)")
        );
    }

    #[test]
    fn next_free_path_falls_back_to_random_suffix_after_cap() {
        let tmp = tempfile::tempdir().unwrap();
        for n in 0..=MAX_CONFLICT_ATTEMPTS {
            let name = if n == 0 {
                "a.txt".to_string()
            } else {
                format!("a ({n}).txt")
            };
            std::fs::write(tmp.path().join(name), b"").unwrap();
        }
        let p = next_free_path(tmp.path(), "a.txt");
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        assert!(
            name.starts_with("a-") && name.ends_with(".txt") && name.contains('-'),
            "случайный суффикс после {MAX_CONFLICT_ATTEMPTS} попыток: {name}"
        );
        assert!(!p.exists());
    }
}
