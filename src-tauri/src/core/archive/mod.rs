//! Упаковка и распаковка архивов zip/tar/tar.gz (Фаза 5, задача 13).
//!
//! Локально — крейтами `zip`/`tar`/`flate2`. Remote-источник: download во temp →
//! архив → (опц.) upload; распаковка симметрично (download → extract). Эта
//! оркестрация — в командном слое; здесь чистая локальная логика архивации,
//! синхронная (вызывается из блокирующего контекста).
//!
//! Безопасность распаковки: пути записей нормализуются, `..`/абсолютные пути
//! отвергаются (защита от Zip-Slip). Каждая запись проверяется на выход за
//! пределы целевой директории.

pub mod format;

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;

pub use format::ArchiveFormat;

use crate::core::fs_error::{one_param, ErrorParams, FsErrorCode, FsErrorKind};

/// Ошибка операции с архивом.
#[derive(Debug)]
pub enum ArchiveError {
    /// Ошибка ввода-вывода.
    Io(io::Error),
    /// Ошибка zip-библиотеки.
    Zip(String),
    /// Небезопасный путь записи в архиве (Zip-Slip / абсолютный / `..`).
    UnsafeEntry(String),
    /// Формат архива не распознан по имени.
    UnknownFormat(String),
    /// Источник для упаковки не существует.
    SourceMissing(String),
}

impl std::fmt::Display for ArchiveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ArchiveError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            ArchiveError::Zip(e) => write!(f, "ошибка zip: {e}"),
            ArchiveError::UnsafeEntry(p) => write!(f, "небезопасный путь в архиве: {p}"),
            ArchiveError::UnknownFormat(n) => write!(f, "нераспознанный формат архива: {n}"),
            ArchiveError::SourceMissing(p) => write!(f, "источник не найден: {p}"),
        }
    }
}

impl std::error::Error for ArchiveError {}

impl FsErrorKind for ArchiveError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            // Файловые ошибки архивации — обычные ошибки ФС: переиспользуем
            // коды («Нет доступа» / «Путь не найден»), а не дублируем их.
            ArchiveError::Io(e) => FsErrorCode::from_io(e),
            ArchiveError::UnsafeEntry(_) => FsErrorCode::ArchiveUnsafeEntry,
            ArchiveError::UnknownFormat(_) => FsErrorCode::ArchiveUnknownFormat,
            ArchiveError::SourceMissing(_) => FsErrorCode::ArchiveSourceMissing,
            // Обёртка над текстом чужой библиотеки (`zip::result::ZipError`):
            // повреждённый архив, неподдерживаемый метод сжатия и т.п. в одной
            // строке — переводить нечего, показываем технический текст.
            ArchiveError::Zip(_) => FsErrorCode::Other,
        }
    }

    fn fs_error_params(&self) -> ErrorParams {
        match self {
            ArchiveError::UnknownFormat(name) => one_param("name", name.clone()),
            ArchiveError::UnsafeEntry(path) | ArchiveError::SourceMissing(path) => {
                one_param("path", path.clone())
            }
            ArchiveError::Io(_) | ArchiveError::Zip(_) => ErrorParams::new(),
        }
    }
}

impl From<io::Error> for ArchiveError {
    fn from(e: io::Error) -> Self {
        ArchiveError::Io(e)
    }
}

impl From<zip::result::ZipError> for ArchiveError {
    fn from(e: zip::result::ZipError) -> Self {
        ArchiveError::Zip(e.to_string())
    }
}

/// Один источник упаковки: имя записи в архиве + путь на диске.
#[derive(Debug, Clone)]
pub struct ArchiveEntry {
    /// Имя внутри архива (обычно basename источника).
    pub name: String,
    /// Абсолютный путь к файлу/директории на диске.
    pub path: PathBuf,
}

/// Создаёт локальный архив `dest` из списка источников `entries`.
///
/// Директории добавляются рекурсивно. Формат берётся из имени `dest`.
///
/// # Errors
/// [`ArchiveError`] при неизвестном формате, отсутствии источника или сбое I/O.
pub fn create_local(dest: &Path, entries: &[ArchiveEntry]) -> Result<(), ArchiveError> {
    let dest_name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let format = ArchiveFormat::from_filename(dest_name)
        .ok_or_else(|| ArchiveError::UnknownFormat(dest_name.to_string()))?;

    for entry in entries {
        if !entry.path.exists() {
            return Err(ArchiveError::SourceMissing(
                entry.path.display().to_string(),
            ));
        }
    }

    match format {
        ArchiveFormat::Zip => create_zip(dest, entries),
        ArchiveFormat::Tar => create_tar(dest, entries, false),
        ArchiveFormat::TarGz => create_tar(dest, entries, true),
    }
}

/// Распаковывает локальный архив `src` в директорию `dest_dir`.
///
/// Формат берётся из имени `src`. Пути записей проверяются на безопасность.
///
/// # Errors
/// [`ArchiveError`] при неизвестном формате, небезопасной записи или сбое I/O.
pub fn extract_local(src: &Path, dest_dir: &Path) -> Result<(), ArchiveError> {
    let src_name = src.file_name().and_then(|n| n.to_str()).unwrap_or_default();
    let format = ArchiveFormat::from_filename(src_name)
        .ok_or_else(|| ArchiveError::UnknownFormat(src_name.to_string()))?;

    fs::create_dir_all(dest_dir)?;

    match format {
        ArchiveFormat::Zip => extract_zip(src, dest_dir),
        ArchiveFormat::Tar => extract_tar(src, dest_dir, false),
        ArchiveFormat::TarGz => extract_tar(src, dest_dir, true),
    }
}

// ── ZIP ──────────────────────────────────────────────────────────────────────

fn create_zip(dest: &Path, entries: &[ArchiveEntry]) -> Result<(), ArchiveError> {
    let file = fs::File::create(dest)?;
    let mut zip = zip::ZipWriter::new(file);
    let options: zip::write::FileOptions<'_, ()> =
        zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    for entry in entries {
        add_to_zip(&mut zip, &entry.path, &entry.name, options)?;
    }
    zip.finish()?;
    Ok(())
}

fn add_to_zip<W: Write + io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    path: &Path,
    archive_name: &str,
    options: zip::write::FileOptions<'_, ()>,
) -> Result<(), ArchiveError> {
    let meta = fs::symlink_metadata(path)?;
    if meta.is_dir() {
        // Пустую директорию тоже фиксируем как запись.
        zip.add_directory(format!("{archive_name}/"), options)?;
        for child in fs::read_dir(path)? {
            let child = child?;
            let child_name = child.file_name().to_string_lossy().into_owned();
            add_to_zip(
                zip,
                &child.path(),
                &format!("{archive_name}/{child_name}"),
                options,
            )?;
        }
    } else {
        zip.start_file(archive_name.to_string(), options)?;
        let mut f = fs::File::open(path)?;
        io::copy(&mut f, zip)?;
    }
    Ok(())
}

fn extract_zip(src: &Path, dest_dir: &Path) -> Result<(), ArchiveError> {
    let file = fs::File::open(src)?;
    let mut zip = zip::ZipArchive::new(file)?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let raw_name = entry.name().to_string();
        let safe = sanitize_entry_path(dest_dir, &raw_name)?;
        if entry.is_dir() || raw_name.ends_with('/') {
            fs::create_dir_all(&safe)?;
        } else {
            if let Some(parent) = safe.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out = fs::File::create(&safe)?;
            io::copy(&mut entry, &mut out)?;
        }
    }
    Ok(())
}

// ── TAR / TAR.GZ ─────────────────────────────────────────────────────────────

fn create_tar(dest: &Path, entries: &[ArchiveEntry], gzip: bool) -> Result<(), ArchiveError> {
    let file = fs::File::create(dest)?;
    if gzip {
        let enc = GzEncoder::new(file, Compression::default());
        let mut builder = tar::Builder::new(enc);
        append_entries(&mut builder, entries)?;
        builder.into_inner()?.finish()?;
    } else {
        let mut builder = tar::Builder::new(file);
        append_entries(&mut builder, entries)?;
        builder.into_inner()?;
    }
    Ok(())
}

fn append_entries<W: Write>(
    builder: &mut tar::Builder<W>,
    entries: &[ArchiveEntry],
) -> Result<(), ArchiveError> {
    for entry in entries {
        let meta = fs::symlink_metadata(&entry.path)?;
        if meta.is_dir() {
            builder.append_dir_all(&entry.name, &entry.path)?;
        } else {
            let mut f = fs::File::open(&entry.path)?;
            builder.append_file(&entry.name, &mut f)?;
        }
    }
    Ok(())
}

fn extract_tar(src: &Path, dest_dir: &Path, gzip: bool) -> Result<(), ArchiveError> {
    let file = fs::File::open(src)?;
    if gzip {
        let dec = GzDecoder::new(file);
        unpack_tar(dec, dest_dir)
    } else {
        unpack_tar(file, dest_dir)
    }
}

fn unpack_tar<R: Read>(reader: R, dest_dir: &Path) -> Result<(), ArchiveError> {
    let mut archive = tar::Archive::new(reader);
    for entry in archive.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let name = path.to_string_lossy();
        let safe = sanitize_entry_path(dest_dir, &name)?;
        if let Some(parent) = safe.parent() {
            fs::create_dir_all(parent)?;
        }
        entry.unpack(&safe)?;
    }
    Ok(())
}

// ── Безопасность путей (Zip-Slip) ────────────────────────────────────────────

/// Приводит путь записи архива к безопасному абсолютному пути внутри `base`.
///
/// Отвергает абсолютные пути и любые `..`-компоненты (защита от записи вне
/// целевой директории).
fn sanitize_entry_path(base: &Path, entry_name: &str) -> Result<PathBuf, ArchiveError> {
    let candidate = Path::new(entry_name);
    let mut safe = base.to_path_buf();
    for component in candidate.components() {
        match component {
            Component::Normal(part) => safe.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(ArchiveError::UnsafeEntry(entry_name.to_string()));
            }
        }
    }
    Ok(safe)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir {
        path: PathBuf,
    }
    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "duoleaf-archive-{tag}-{}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
            fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.path).ok();
        }
    }
    fn write_file(path: &Path, data: &[u8]) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let mut f = fs::File::create(path).unwrap();
        f.write_all(data).unwrap();
    }

    fn tree(base: &Path) -> Vec<ArchiveEntry> {
        // base/{a.txt, sub/b.txt}
        write_file(&base.join("src").join("a.txt"), b"alpha");
        write_file(&base.join("src").join("sub").join("b.txt"), b"beta");
        vec![ArchiveEntry {
            name: "src".into(),
            path: base.join("src"),
        }]
    }

    fn roundtrip(tag: &str, archive_name: &str) {
        let td = TempDir::new(tag);
        let entries = tree(&td.path);
        let archive = td.path.join(archive_name);
        create_local(&archive, &entries).unwrap();
        assert!(archive.exists());
        assert!(archive.metadata().unwrap().len() > 0);

        let out = td.path.join("out");
        extract_local(&archive, &out).unwrap();
        assert_eq!(fs::read(out.join("src").join("a.txt")).unwrap(), b"alpha");
        assert_eq!(
            fs::read(out.join("src").join("sub").join("b.txt")).unwrap(),
            b"beta"
        );
    }

    #[test]
    fn zip_roundtrip() {
        roundtrip("zip", "bundle.zip");
    }

    #[test]
    fn tar_roundtrip() {
        roundtrip("tar", "bundle.tar");
    }

    #[test]
    fn tar_gz_roundtrip() {
        roundtrip("targz", "bundle.tar.gz");
    }

    #[test]
    fn tgz_roundtrip() {
        roundtrip("tgz", "bundle.tgz");
    }

    #[test]
    fn create_single_file_zip() {
        let td = TempDir::new("single");
        write_file(&td.path.join("only.txt"), b"solo");
        let archive = td.path.join("one.zip");
        create_local(
            &archive,
            &[ArchiveEntry {
                name: "only.txt".into(),
                path: td.path.join("only.txt"),
            }],
        )
        .unwrap();
        let out = td.path.join("out");
        extract_local(&archive, &out).unwrap();
        assert_eq!(fs::read(out.join("only.txt")).unwrap(), b"solo");
    }

    #[test]
    fn create_unknown_format_errors() {
        let td = TempDir::new("badfmt");
        let err = create_local(
            &td.path.join("archive.rar"),
            &[ArchiveEntry {
                name: "x".into(),
                path: td.path.clone(),
            }],
        )
        .unwrap_err();
        assert!(matches!(err, ArchiveError::UnknownFormat(_)));
    }

    #[test]
    fn create_missing_source_errors() {
        let td = TempDir::new("nosrc");
        let err = create_local(
            &td.path.join("a.zip"),
            &[ArchiveEntry {
                name: "ghost".into(),
                path: td.path.join("ghost"),
            }],
        )
        .unwrap_err();
        assert!(matches!(err, ArchiveError::SourceMissing(_)));
    }

    #[test]
    fn extract_unknown_format_errors() {
        let td = TempDir::new("badext");
        write_file(&td.path.join("x.bin"), b"data");
        let err = extract_local(&td.path.join("x.bin"), &td.path.join("out")).unwrap_err();
        assert!(matches!(err, ArchiveError::UnknownFormat(_)));
    }

    #[test]
    fn sanitize_rejects_parent_traversal() {
        let base = Path::new("/tmp/base");
        assert!(matches!(
            sanitize_entry_path(base, "../evil.txt"),
            Err(ArchiveError::UnsafeEntry(_))
        ));
        assert!(matches!(
            sanitize_entry_path(base, "a/../../evil"),
            Err(ArchiveError::UnsafeEntry(_))
        ));
    }

    #[test]
    fn sanitize_rejects_absolute() {
        let base = Path::new("/tmp/base");
        assert!(matches!(
            sanitize_entry_path(base, "/etc/passwd"),
            Err(ArchiveError::UnsafeEntry(_))
        ));
    }

    #[test]
    fn sanitize_allows_normal_nested() {
        let base = Path::new("/tmp/base");
        let safe = sanitize_entry_path(base, "a/b/c.txt").unwrap();
        assert_eq!(safe, PathBuf::from("/tmp/base/a/b/c.txt"));
    }

    #[test]
    fn sanitize_ignores_current_dir() {
        let base = Path::new("/tmp/base");
        let safe = sanitize_entry_path(base, "./a/./b").unwrap();
        assert_eq!(safe, PathBuf::from("/tmp/base/a/b"));
    }

    #[test]
    fn extract_zip_slip_is_blocked() {
        // Формируем zip с записью, пытающейся выйти за пределы (../escape.txt).
        let td = TempDir::new("slip");
        let archive = td.path.join("evil.zip");
        {
            let file = fs::File::create(&archive).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let opts: zip::write::FileOptions<'_, ()> = zip::write::FileOptions::default();
            zip.start_file("../escape.txt", opts).unwrap();
            zip.write_all(b"pwned").unwrap();
            zip.finish().unwrap();
        }
        let out = td.path.join("out");
        let err = extract_local(&archive, &out).unwrap_err();
        assert!(matches!(err, ArchiveError::UnsafeEntry(_)));
        // Файл не должен появиться за пределами out.
        assert!(!td.path.join("escape.txt").exists());
    }

    #[test]
    fn error_display_covers_variants() {
        assert!(ArchiveError::Io(io::Error::other("x"))
            .to_string()
            .contains("ввода-вывода"));
        assert!(ArchiveError::Zip("z".into()).to_string().contains("zip"));
        assert!(ArchiveError::UnsafeEntry("p".into())
            .to_string()
            .contains("небезопасный"));
        assert!(ArchiveError::UnknownFormat("f".into())
            .to_string()
            .contains("формат"));
        assert!(ArchiveError::SourceMissing("s".into())
            .to_string()
            .contains("источник"));
        let _: &dyn std::error::Error = &ArchiveError::UnsafeEntry("p".into());
    }

    #[test]
    fn error_codes_map_per_variant() {
        assert_eq!(
            ArchiveError::UnsafeEntry("../etc/passwd".into()).fs_error_code(),
            FsErrorCode::ArchiveUnsafeEntry
        );
        assert_eq!(
            ArchiveError::UnknownFormat("bad.rar".into()).fs_error_code(),
            FsErrorCode::ArchiveUnknownFormat
        );
        assert_eq!(
            ArchiveError::SourceMissing("/gone".into()).fs_error_code(),
            FsErrorCode::ArchiveSourceMissing
        );
        // Обёртка чужой библиотеки — переводить нечего.
        assert_eq!(
            ArchiveError::Zip("invalid Zip archive".into()).fs_error_code(),
            FsErrorCode::Other
        );
    }

    // Io переиспользует коды ФС, а не заводит архивные дубликаты.
    #[test]
    fn io_variant_reuses_fs_codes() {
        assert_eq!(
            ArchiveError::Io(io::Error::new(io::ErrorKind::PermissionDenied, "x")).fs_error_code(),
            FsErrorCode::PermissionDenied
        );
        assert_eq!(
            ArchiveError::Io(io::Error::new(io::ErrorKind::NotFound, "x")).fs_error_code(),
            FsErrorCode::NotFound
        );
        assert_eq!(
            ArchiveError::Io(io::Error::new(io::ErrorKind::AlreadyExists, "x")).fs_error_code(),
            FsErrorCode::AlreadyExists
        );
    }

    #[test]
    fn params_carry_name_or_path() {
        assert_eq!(
            ArchiveError::UnknownFormat("bad.rar".into())
                .fs_error_params()
                .get("name")
                .map(String::as_str),
            Some("bad.rar")
        );
        assert_eq!(
            ArchiveError::SourceMissing("/srv/gone".into())
                .fs_error_params()
                .get("path")
                .map(String::as_str),
            Some("/srv/gone")
        );
        assert_eq!(
            ArchiveError::UnsafeEntry("../../etc/passwd".into())
                .fs_error_params()
                .get("path")
                .map(String::as_str),
            Some("../../etc/passwd")
        );
        assert!(ArchiveError::Zip("z".into()).fs_error_params().is_empty());
        assert!(ArchiveError::Io(io::Error::other("x"))
            .fs_error_params()
            .is_empty());
    }

    // Zip-Slip: путь атаки — главная диагностическая ценность сообщения,
    // он обязан дойти и в params (для перевода), и в message (для лога).
    #[test]
    fn unsafe_entry_keeps_attack_path_everywhere() {
        let err = crate::core::fs_error::CommandError::from_err(ArchiveError::UnsafeEntry(
            "../../../etc/shadow".into(),
        ));
        assert_eq!(err.code, FsErrorCode::ArchiveUnsafeEntry);
        assert_eq!(
            err.params.get("path").map(String::as_str),
            Some("../../../etc/shadow")
        );
        assert!(err.message.contains("../../../etc/shadow"));
    }

    #[test]
    fn zip_error_conversion() {
        let ze = zip::result::ZipError::FileNotFound;
        let ae: ArchiveError = ze.into();
        assert!(matches!(ae, ArchiveError::Zip(_)));
    }
}
