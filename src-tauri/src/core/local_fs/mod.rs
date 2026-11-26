//! Локальные файловые операции и листинг (Фаза 4).
//!
//! Возвращает те же [`FileEntry`], что и SFTP-листинг, чтобы UI не различал
//! источники. На Windows поля uid/gid деградируют в `None` (см. AGENTS.md —
//! Windows-деградация прав).

pub mod disks;
pub mod path;
pub mod write_access;

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::core::disk_usage::DiskUsage;
use crate::core::fs_error::{FsErrorCode, FsErrorKind};
use crate::core::sftp_native::entry::{is_dot_entry, FileEntry, FileKind};

/// Ошибка локальной файловой операции.
#[derive(Debug)]
pub enum LocalFsError {
    /// Ошибка ввода-вывода.
    Io(io::Error),
    /// Путь содержит недопустимое (не-UTF-8) имя.
    NonUtf8Name,
    /// Ошибка обращения к UDisks2 по D-Bus (перечисление/монтирование
    /// несмонтированных дисков, Linux). Строка — уже отформатированное
    /// сообщение `zbus`-ошибки: типы `zbus::Error` не реализуют `Clone`/не
    /// нужны вызывающему в структурированном виде — строка пересекает
    /// границу к UI как есть (см. `fs_mount_disk`, ожидаемые сбои вроде
    /// отклонённой PolicyKit-авторизации показываются как toast-предупреждение).
    Dbus(String),
}

impl std::fmt::Display for LocalFsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LocalFsError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            LocalFsError::NonUtf8Name => write!(f, "имя файла не в UTF-8"),
            LocalFsError::Dbus(e) => write!(f, "ошибка UDisks2: {e}"),
        }
    }
}

impl std::error::Error for LocalFsError {}

impl FsErrorKind for LocalFsError {
    /// Код для UI: I/O — по [`io::ErrorKind`]; остальные варианты своей
    /// категории не имеют — их технический текст и есть содержательное
    /// сообщение (`Other`).
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            LocalFsError::Io(e) => FsErrorCode::from_io(e),
            LocalFsError::NonUtf8Name | LocalFsError::Dbus(_) => FsErrorCode::Other,
        }
    }
}

impl From<io::Error> for LocalFsError {
    fn from(e: io::Error) -> Self {
        LocalFsError::Io(e)
    }
}

fn kind_from_file_type(ft: &fs::FileType) -> FileKind {
    if ft.is_dir() {
        FileKind::Directory
    } else if ft.is_symlink() {
        FileKind::Symlink
    } else if ft.is_file() {
        FileKind::File
    } else {
        FileKind::Other
    }
}

fn system_time_to_unix(t: io::Result<SystemTime>) -> Option<u32> {
    t.ok()
        .and_then(|st| st.duration_since(UNIX_EPOCH).ok())
        .and_then(|d| u32::try_from(d.as_secs()).ok())
}

/// Извлекает права (Unix) или `None` (Windows / недоступно).
#[cfg(unix)]
fn permissions_of(meta: &fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    Some(meta.permissions().mode() & 0o7777)
}

#[cfg(not(unix))]
fn permissions_of(_meta: &fs::Metadata) -> Option<u32> {
    None
}

/// Извлекает uid (Unix) или `None` (Windows — деградация).
#[cfg(unix)]
fn uid_of(meta: &fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::MetadataExt;
    Some(meta.uid())
}

#[cfg(not(unix))]
fn uid_of(_meta: &fs::Metadata) -> Option<u32> {
    None
}

/// Извлекает gid (Unix) или `None` (Windows — деградация).
#[cfg(unix)]
fn gid_of(meta: &fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::MetadataExt;
    Some(meta.gid())
}

#[cfg(not(unix))]
fn gid_of(_meta: &fs::Metadata) -> Option<u32> {
    None
}

/// Строит [`FileEntry`] из имени и метаданных (тип берётся из `symlink_metadata`,
/// чтобы симлинки не следовались при листинге).
fn entry_from_metadata(name: String, meta: &fs::Metadata, file_type: &fs::FileType) -> FileEntry {
    FileEntry {
        name,
        kind: kind_from_file_type(file_type),
        size: Some(meta.len()),
        uid: uid_of(meta),
        gid: gid_of(meta),
        permissions: permissions_of(meta),
        atime: system_time_to_unix(meta.accessed()),
        mtime: system_time_to_unix(meta.modified()),
        // `created()` недоступен на части файловых систем Linux (напр. ext4 без
        // поддержки inode-полей) — деградирует в `None`, как и на прочих ОС при
        // ошибке (см. AGENTS.md — ожидаемые ошибки не должны падать крашем).
        birthtime: system_time_to_unix(meta.created()),
    }
}

/// Листинг локальной директории. Записи `.`/`..` не включаются (их и не
/// возвращает `read_dir`, но проверяем для единообразия). Симлинки не
/// следуются (тип — самого симлинка).
///
/// # Errors
/// [`LocalFsError::Io`] при сбое чтения; [`LocalFsError::NonUtf8Name`] если имя
/// не в UTF-8.
pub fn list_dir(path: &Path) -> Result<Vec<FileEntry>, LocalFsError> {
    let mut entries = Vec::new();
    for dir_entry in fs::read_dir(path)? {
        let dir_entry = dir_entry?;
        let name = dir_entry
            .file_name()
            .into_string()
            .map_err(|_| LocalFsError::NonUtf8Name)?;
        if is_dot_entry(&name) {
            continue;
        }
        // symlink_metadata: не следуем по симлинку.
        let meta = dir_entry.path().symlink_metadata()?;
        let file_type = meta.file_type();
        entries.push(entry_from_metadata(name, &meta, &file_type));
    }
    Ok(entries)
}

/// Считает количество непосредственных дочерних записей директории
/// (`.`/`..` не считаются). Используется для колонки «Размер» директории в
/// UI — считается лениво по требованию для видимой строки, не при обычном
/// листинге (см. AGENTS.md — избегать N+1 при обходе дерева).
///
/// # Errors
/// [`LocalFsError::Io`] при сбое чтения.
pub fn count_entries(path: &Path) -> Result<u64, LocalFsError> {
    let mut count = 0u64;
    for dir_entry in fs::read_dir(path)? {
        let dir_entry = dir_entry?;
        let name = dir_entry.file_name();
        let name = name.to_string_lossy();
        if is_dot_entry(&name) {
            continue;
        }
        count += 1;
    }
    Ok(count)
}

/// Свободное/общее место на файловой системе, содержащей `path`.
///
/// - Unix: через `statvfs(2)` (крейт `nix`) → `Some(DiskUsage)`.
/// - Не-Unix (Windows): `None` — местная ФС не опрашивается (чистая
///   деградация, как uid/gid/mode; добавлять winapi-зависимость ради этого
///   показателя не оправдано). `None` означает «нет данных», НЕ ошибку.
///
/// Различие важно: реальный сбой обращения к пути (напр. путь не существует)
/// возвращается как `Err`, а не маскируется в `None` — вызывающий (UI)
/// трактует `None` как «показатель недоступен» и просто его скрывает.
///
/// # Errors
/// [`LocalFsError::Io`] при сбое `statvfs` (напр. путь не существует).
#[cfg(unix)]
pub fn disk_usage(path: &Path) -> Result<Option<DiskUsage>, LocalFsError> {
    let stat = nix::sys::statvfs::statvfs(path)
        .map_err(|e| LocalFsError::Io(std::io::Error::from_raw_os_error(e as i32)))?;
    // Размер фрагмента × число блоков. Типы `c_ulong`/`fsblkcnt_t` зависят от
    // платформы (на одних u64, на других u32) — расширяем до u64 обобщённо
    // (`Into<u64>`-совместимо через промежуточный u128-фолбэк не нужен, т.к.
    // все они беззнаковые ≤ u64). Насыщение недостижимо для реальных значений,
    // но try_from унифицирует ветки платформ без `as`-каста.
    let frag = widen_u64(stat.fragment_size());
    let blocks = widen_u64(stat.blocks());
    let avail = widen_u64(stat.blocks_available());
    Ok(Some(DiskUsage::from_statvfs_parts(frag, blocks, avail)))
}

/// Расширяет беззнаковое целое `statvfs` до `u64`, независимо от того, какой
/// шириной (`u32`/`u64`) `c_ulong`/`fsblkcnt_t` определены на данной платформе.
/// `TryInto` покрывает оба случая одним выражением (для u64→u64 — тождество,
/// для u32→u64 — расширение); ошибка недостижима для беззнаковых ≤ u64, но
/// на неё насыщаем до `u64::MAX` вместо паники.
#[cfg(unix)]
fn widen_u64<T: TryInto<u64>>(v: T) -> u64 {
    v.try_into().unwrap_or(u64::MAX)
}

/// Свободное/общее место на файловой системе (не-Unix): деградация в `None`.
///
/// # Errors
/// Не возвращает ошибок на не-Unix (сигнатура унифицирована с Unix-веткой).
#[cfg(not(unix))]
pub fn disk_usage(_path: &Path) -> Result<Option<DiskUsage>, LocalFsError> {
    // Windows: местная ФС не опрашивается — показатель деградирует (None).
    Ok(None)
}

/// Метаданные одной записи (следует по симлинкам).
///
/// # Errors
/// [`LocalFsError`] при сбое.
pub fn stat(path: &Path) -> Result<FileEntry, LocalFsError> {
    let meta = fs::metadata(path)?;
    let file_type = meta.file_type();
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map_or_else(|| path.to_string_lossy().into_owned(), ToString::to_string);
    Ok(entry_from_metadata(name, &meta, &file_type))
}

/// Метаданные одной записи без следования по симлинку (тип — самого
/// симлинка, как в `list_dir`) — нужно для диалога свойств, вызванного не из
/// листинга панели (напр. по результату поиска), чтобы симлинк отображался
/// как симлинк, а не как его цель.
///
/// # Errors
/// [`LocalFsError`] при сбое.
pub fn lstat(path: &Path) -> Result<FileEntry, LocalFsError> {
    let meta = fs::symlink_metadata(path)?;
    let file_type = meta.file_type();
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map_or_else(|| path.to_string_lossy().into_owned(), ToString::to_string);
    Ok(entry_from_metadata(name, &meta, &file_type))
}

/// Создаёт директорию (и родителей).
///
/// # Errors
/// [`LocalFsError::Io`] при сбое.
pub fn mkdir(path: &Path) -> Result<(), LocalFsError> {
    fs::create_dir_all(path)?;
    Ok(())
}

/// Создаёт пустой файл. Ошибка, если уже существует.
///
/// # Errors
/// [`LocalFsError::Io`] при сбое/существовании.
pub fn create_file(path: &Path) -> Result<(), LocalFsError> {
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    Ok(())
}

/// Атомарно записывает текстовое содержимое в файл (перезаписывая существующий).
///
/// Пишет во временный файл в той же директории, затем `rename` поверх целевого —
/// так частичная запись при сбое/отключении питания не обрежет исходный файл
/// (rename на одной ФС атомарен). При перезаписи существующего файла сохраняет
/// его права (Unix: mode копируется на временный файл до rename).
///
/// # Errors
/// [`LocalFsError::Io`] при сбое записи/переименования или если у пути нет
/// родительской директории.
pub fn write_text(path: &Path, contents: &str) -> Result<(), LocalFsError> {
    let parent = path.parent().ok_or_else(|| {
        LocalFsError::Io(io::Error::new(
            io::ErrorKind::InvalidInput,
            "у пути нет родительской директории",
        ))
    })?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or(LocalFsError::NonUtf8Name)?;

    // Уникальное имя временного файла в той же директории (одна ФС → атомарный
    // rename). pid+имя достаточно для не-конкурентной правки из одного окна.
    let tmp = parent.join(format!(".{file_name}.duoleaf-tmp-{}", std::process::id()));

    // Пишем во временный файл, чистим его при любой ошибке ниже.
    let write_result = fs::write(&tmp, contents.as_bytes());
    if let Err(e) = write_result {
        fs::remove_file(&tmp).ok();
        return Err(LocalFsError::Io(e));
    }

    // Сохраняем права исходного файла (если он существовал) на временном файле,
    // чтобы перезапись не сбросила mode на дефолтный.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(path) {
            let perms = fs::Permissions::from_mode(meta.permissions().mode());
            fs::set_permissions(&tmp, perms).ok();
        }
    }

    if let Err(e) = fs::rename(&tmp, path) {
        fs::remove_file(&tmp).ok();
        return Err(LocalFsError::Io(e));
    }
    Ok(())
}

/// Атомарно пишет бинарные байты в файл (используется приёмником копий из
/// устройства: fetch через Tauri-IPC отдаёт `Vec<u8>`).
///
/// # Errors
/// [`LocalFsError::Io`] при сбое записи/переименования или если у пути нет
/// родительской директории.
pub fn write_bytes(path: &Path, contents: &[u8]) -> Result<(), LocalFsError> {
    let parent = path.parent().ok_or_else(|| {
        LocalFsError::Io(io::Error::new(
            io::ErrorKind::InvalidInput,
            "у пути нет родительской директории",
        ))
    })?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or(LocalFsError::NonUtf8Name)?;

    let tmp = parent.join(format!(".{file_name}.duoleaf-tmp-{}", std::process::id()));
    let write_result = fs::write(&tmp, contents);
    if let Err(e) = write_result {
        fs::remove_file(&tmp).ok();
        return Err(LocalFsError::Io(e));
    }

    if let Err(e) = fs::rename(&tmp, path) {
        fs::remove_file(&tmp).ok();
        return Err(LocalFsError::Io(e));
    }
    Ok(())
}

/// Переименовывает/перемещает запись.
///
/// # Errors
/// [`LocalFsError::Io`] при сбое.
pub fn rename(from: &Path, to: &Path) -> Result<(), LocalFsError> {
    fs::rename(from, to)?;
    Ok(())
}

/// Удаляет файл или (рекурсивно) директорию.
///
/// # Errors
/// [`LocalFsError::Io`] при сбое.
pub fn remove(path: &Path) -> Result<(), LocalFsError> {
    let meta = fs::symlink_metadata(path)?;
    if meta.is_dir() {
        fs::remove_dir_all(path)?;
    } else {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// Возвращает домашнюю директорию пользователя как строку (для UI и защиты
/// удаления home).
#[must_use]
pub fn home_dir() -> Option<PathBuf> {
    dirs::home_dir()
}

/// Возвращает имя текущего ОС-пользователя (для инфо-индикатора
/// `UserSelector` на local-источнике — только отображение, без реальной
/// смены uid/прав). На Unix — через `getpwuid(geteuid())` (`nix`), что
/// корректно работает и без переменных окружения (напр. под systemd/su без
/// `$USER`). На Windows — `USERNAME` из окружения (нет прямого эквивалента
/// `getpwuid` в стандартной библиотеке без доп. WinAPI-зависимости).
#[cfg(unix)]
#[must_use]
pub fn username() -> Option<String> {
    nix::unistd::User::from_uid(nix::unistd::Uid::effective())
        .ok()
        .flatten()
        .map(|u| u.name)
}

/// См. документацию Unix-варианта выше.
#[cfg(not(unix))]
#[must_use]
pub fn username() -> Option<String> {
    std::env::var("USERNAME").ok()
}

/// Применяет изменение атрибутов к локальному файлу.
///
/// На Unix: chmod (`PermissionsExt`), chown (`nix`), utimes (`filetime`).
/// На Windows: mode/uid/gid неприменимы к локальной ФС — эти поля игнорируются
/// (чистая деградация, см. AGENTS.md); времена (atime/mtime) применяются.
///
/// # Errors
/// [`LocalFsError::Io`] при сбое ввода-вывода/прав.
pub fn set_attributes(
    path: &Path,
    change: &crate::core::attrs::AttrChange,
) -> Result<(), LocalFsError> {
    if change.is_empty() {
        return Ok(());
    }

    apply_mode(path, change.mode)?;
    apply_ownership(path, change.uid, change.gid)?;
    apply_times(path, change.atime, change.mtime)?;
    Ok(())
}

#[cfg(unix)]
fn apply_mode(path: &Path, mode: Option<u32>) -> Result<(), LocalFsError> {
    use std::os::unix::fs::PermissionsExt;
    if let Some(mode) = mode {
        let perms = fs::Permissions::from_mode(mode & 0o7777);
        fs::set_permissions(path, perms)?;
    }
    Ok(())
}

#[cfg(not(unix))]
fn apply_mode(_path: &Path, _mode: Option<u32>) -> Result<(), LocalFsError> {
    // Windows: chmod неприменим к локальной ФС — деградируем (игнорируем).
    Ok(())
}

#[cfg(unix)]
fn apply_ownership(path: &Path, uid: Option<u32>, gid: Option<u32>) -> Result<(), LocalFsError> {
    if uid.is_none() && gid.is_none() {
        return Ok(());
    }
    let owner = uid.map(nix::unistd::Uid::from_raw);
    let group = gid.map(nix::unistd::Gid::from_raw);
    nix::unistd::chown(path, owner, group)
        .map_err(|e| LocalFsError::Io(std::io::Error::from_raw_os_error(e as i32)))?;
    Ok(())
}

#[cfg(not(unix))]
fn apply_ownership(_path: &Path, _uid: Option<u32>, _gid: Option<u32>) -> Result<(), LocalFsError> {
    // Windows: uid/gid неприменимы — деградируем.
    Ok(())
}

fn apply_times(path: &Path, atime: Option<u32>, mtime: Option<u32>) -> Result<(), LocalFsError> {
    if atime.is_none() && mtime.is_none() {
        return Ok(());
    }
    // Для не заданных времён сохраняем текущие значения.
    let meta = fs::metadata(path)?;
    let current_atime = filetime::FileTime::from_last_access_time(&meta);
    let current_mtime = filetime::FileTime::from_last_modification_time(&meta);

    let new_atime = atime.map_or(current_atime, |s| {
        filetime::FileTime::from_unix_time(i64::from(s), 0)
    });
    let new_mtime = mtime.map_or(current_mtime, |s| {
        filetime::FileTime::from_unix_time(i64::from(s), 0)
    });

    filetime::set_file_times(path, new_atime, new_mtime)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "duoleaf-localfs-{tag}-{}-{:?}",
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

    fn write_file(path: &Path, contents: &[u8]) {
        let mut f = fs::File::create(path).unwrap();
        f.write_all(contents).unwrap();
    }

    #[test]
    fn list_dir_returns_entries() {
        let td = TempDir::new("list");
        write_file(&td.path.join("a.txt"), b"hello");
        fs::create_dir(td.path.join("sub")).unwrap();

        let mut entries = list_dir(&td.path).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "a.txt");
        assert_eq!(entries[0].kind, FileKind::File);
        assert_eq!(entries[0].size, Some(5));
        assert_eq!(entries[1].name, "sub");
        assert!(entries[1].is_dir());
    }

    #[test]
    fn list_dir_empty() {
        let td = TempDir::new("empty");
        assert!(list_dir(&td.path).unwrap().is_empty());
    }

    #[test]
    fn count_entries_counts_files_and_dirs() {
        let td = TempDir::new("count");
        write_file(&td.path.join("a.txt"), b"x");
        write_file(&td.path.join("b.txt"), b"y");
        fs::create_dir(td.path.join("sub")).unwrap();
        assert_eq!(count_entries(&td.path).unwrap(), 3);
    }

    #[test]
    fn count_entries_empty_dir_is_zero() {
        let td = TempDir::new("count-empty");
        assert_eq!(count_entries(&td.path).unwrap(), 0);
    }

    #[cfg(unix)]
    #[test]
    fn disk_usage_reports_some_on_existing_dir() {
        let td = TempDir::new("disk-usage");
        let usage = disk_usage(&td.path)
            .unwrap()
            .expect("Unix: statvfs даёт данные");
        assert!(usage.total_bytes > 0, "общий размер ФС должен быть > 0");
        assert!(
            usage.free_bytes <= usage.total_bytes,
            "свободно не может превышать общий размер"
        );
    }

    #[cfg(unix)]
    #[test]
    fn disk_usage_missing_path_is_err_not_none() {
        // Реальная ошибка (путь не существует) должна быть Err, а не None:
        // None зарезервировано за «ФС не поддерживает» (не Unix-случай здесь).
        let missing = std::env::temp_dir().join("duoleaf-disk-usage-missing-xyz-123");
        assert!(matches!(disk_usage(&missing), Err(LocalFsError::Io(_))));
    }

    #[cfg(not(unix))]
    #[test]
    fn disk_usage_degrades_to_none_on_non_unix() {
        let td = TempDir::new("disk-usage-nonunix");
        assert_eq!(disk_usage(&td.path).unwrap(), None);
    }

    #[test]
    fn count_entries_missing_dir_errors() {
        let missing = std::env::temp_dir().join("duoleaf-count-missing-xyz-123");
        assert!(matches!(count_entries(&missing), Err(LocalFsError::Io(_))));
    }

    #[test]
    fn list_dir_missing_errors() {
        let missing = std::env::temp_dir().join("duoleaf-does-not-exist-xyz-123");
        assert!(matches!(list_dir(&missing), Err(LocalFsError::Io(_))));
    }

    #[cfg(unix)]
    #[test]
    fn list_dir_reports_unix_metadata() {
        let td = TempDir::new("meta");
        let file = td.path.join("f");
        write_file(&file, b"data");
        let entries = list_dir(&td.path).unwrap();
        let e = &entries[0];
        assert!(e.uid.is_some());
        assert!(e.gid.is_some());
        assert!(e.permissions.is_some());
        assert!(e.mtime.is_some());
    }

    #[cfg(unix)]
    #[test]
    fn list_dir_does_not_follow_symlink() {
        use std::os::unix::fs::symlink;
        let td = TempDir::new("symlink");
        let target = td.path.join("target");
        write_file(&target, b"x");
        let link = td.path.join("link");
        symlink(&target, &link).unwrap();

        let entries = list_dir(&td.path).unwrap();
        let link_entry = entries.iter().find(|e| e.name == "link").unwrap();
        assert!(link_entry.is_symlink());
    }

    #[test]
    fn mkdir_creates_nested() {
        let td = TempDir::new("mkdir");
        let nested = td.path.join("a/b/c");
        mkdir(&nested).unwrap();
        assert!(nested.is_dir());
    }

    #[test]
    fn create_file_makes_empty_file() {
        let td = TempDir::new("create");
        let file = td.path.join("new.txt");
        create_file(&file).unwrap();
        assert!(file.is_file());
        assert_eq!(fs::metadata(&file).unwrap().len(), 0);
    }

    #[test]
    fn create_file_fails_if_exists() {
        let td = TempDir::new("create-dup");
        let file = td.path.join("dup.txt");
        create_file(&file).unwrap();
        assert!(create_file(&file).is_err());
    }

    #[test]
    fn rename_moves_file() {
        let td = TempDir::new("rename");
        let from = td.path.join("old");
        let to = td.path.join("new");
        write_file(&from, b"x");
        rename(&from, &to).unwrap();
        assert!(!from.exists());
        assert!(to.exists());
    }

    #[test]
    fn remove_file_works() {
        let td = TempDir::new("rm-file");
        let file = td.path.join("f");
        write_file(&file, b"x");
        remove(&file).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn remove_dir_recursive() {
        let td = TempDir::new("rm-dir");
        let dir = td.path.join("d");
        fs::create_dir(&dir).unwrap();
        write_file(&dir.join("inner"), b"x");
        remove(&dir).unwrap();
        assert!(!dir.exists());
    }

    #[test]
    fn remove_missing_errors() {
        let td = TempDir::new("rm-missing");
        assert!(remove(&td.path.join("nope")).is_err());
    }

    #[test]
    fn stat_returns_entry() {
        let td = TempDir::new("stat");
        let file = td.path.join("s.txt");
        write_file(&file, b"hello");
        let entry = stat(&file).unwrap();
        assert_eq!(entry.name, "s.txt");
        assert_eq!(entry.size, Some(5));
        assert_eq!(entry.kind, FileKind::File);
    }

    #[cfg(unix)]
    #[test]
    fn lstat_reports_symlink_itself_not_target() {
        use std::os::unix::fs::symlink;
        let td = TempDir::new("lstat");
        let target = td.path.join("target.txt");
        write_file(&target, b"hello");
        let link = td.path.join("link.txt");
        symlink(&target, &link).unwrap();

        // `stat` следует по симлинку — тип цели (File).
        assert_eq!(stat(&link).unwrap().kind, FileKind::File);
        // `lstat` — тип самого симлинка.
        let entry = lstat(&link).unwrap();
        assert_eq!(entry.name, "link.txt");
        assert_eq!(entry.kind, FileKind::Symlink);
    }

    #[test]
    fn lstat_missing_errors() {
        let td = TempDir::new("lstat-missing");
        assert!(lstat(&td.path.join("nope")).is_err());
    }

    #[test]
    fn stat_and_list_dir_agree_on_birthtime_support() {
        // `created()` не гарантирован на всех ФС (напр. некоторые Linux-ФС) —
        // проверяем не конкретное значение, а то, что оба пути листинга ведут
        // себя одинаково для одного и того же файла (либо оба Some, либо оба
        // None), т.е. деградация консистентна, а не краш/паника.
        let td = TempDir::new("birthtime");
        let file = td.path.join("b.txt");
        write_file(&file, b"x");
        let via_stat = stat(&file).unwrap().birthtime;
        let via_list = list_dir(&td.path).unwrap()[0].birthtime;
        assert_eq!(via_stat.is_some(), via_list.is_some());
    }

    #[test]
    fn error_display_and_conversions() {
        assert!(LocalFsError::NonUtf8Name.to_string().contains("UTF-8"));
        let io: LocalFsError = io::Error::other("x").into();
        assert!(io.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &LocalFsError::NonUtf8Name;
    }

    #[test]
    fn home_dir_available_in_test_env() {
        // В обычном окружении home есть; допускаем и None (не считаем провалом).
        let _ = home_dir();
    }

    #[test]
    fn username_available_in_test_env() {
        // Инфо-индикатор UserSelector на local — допускаем и None (напр. в
        // изолированном контейнере без записи в /etc/passwd для текущего
        // uid), но обычно в тестовом окружении CI/dev-машины он есть.
        let name = username();
        if let Some(name) = name {
            assert!(!name.is_empty());
        }
    }

    #[test]
    fn set_attributes_empty_is_noop() {
        let td = TempDir::new("attrs-empty");
        let file = td.path.join("f");
        write_file(&file, b"x");
        assert!(set_attributes(&file, &crate::core::attrs::AttrChange::default()).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn set_attributes_chmod() {
        use std::os::unix::fs::PermissionsExt;
        let td = TempDir::new("attrs-chmod");
        let file = td.path.join("f");
        write_file(&file, b"x");
        let change = crate::core::attrs::AttrChange {
            mode: Some(0o600),
            ..crate::core::attrs::AttrChange::default()
        };
        set_attributes(&file, &change).unwrap();
        let mode = fs::metadata(&file).unwrap().permissions().mode() & 0o7777;
        assert_eq!(mode, 0o600);
    }

    #[cfg(unix)]
    #[test]
    fn set_attributes_utimes() {
        let td = TempDir::new("attrs-utimes");
        let file = td.path.join("f");
        write_file(&file, b"x");
        let change = crate::core::attrs::AttrChange {
            mtime: Some(1_600_000_000),
            ..crate::core::attrs::AttrChange::default()
        };
        set_attributes(&file, &change).unwrap();
        let entry = stat(&file).unwrap();
        assert_eq!(entry.mtime, Some(1_600_000_000));
    }

    #[cfg(unix)]
    #[test]
    fn set_attributes_utimes_preserves_other_time() {
        let td = TempDir::new("attrs-utimes2");
        let file = td.path.join("f");
        write_file(&file, b"x");
        // Задаём только atime — mtime должен сохраниться (не обнулиться).
        let before = stat(&file).unwrap().mtime;
        let change = crate::core::attrs::AttrChange {
            atime: Some(1_500_000_000),
            ..crate::core::attrs::AttrChange::default()
        };
        set_attributes(&file, &change).unwrap();
        let after = stat(&file).unwrap();
        assert_eq!(after.atime, Some(1_500_000_000));
        assert_eq!(after.mtime, before);
    }

    #[cfg(unix)]
    #[test]
    fn set_attributes_chown_to_same_owner_succeeds() {
        // chown на собственный uid/gid не требует root и должен пройти.
        use std::os::unix::fs::MetadataExt;
        let td = TempDir::new("attrs-chown");
        let file = td.path.join("f");
        write_file(&file, b"x");
        let meta = fs::metadata(&file).unwrap();
        let change = crate::core::attrs::AttrChange {
            uid: Some(meta.uid()),
            gid: Some(meta.gid()),
            ..crate::core::attrs::AttrChange::default()
        };
        set_attributes(&file, &change).unwrap();
    }

    #[test]
    fn set_attributes_missing_file_errors() {
        let td = TempDir::new("attrs-missing");
        let change = crate::core::attrs::AttrChange {
            mtime: Some(100),
            ..crate::core::attrs::AttrChange::default()
        };
        assert!(set_attributes(&td.path.join("nope"), &change).is_err());
    }

    #[test]
    fn write_text_creates_new_file() {
        let td = TempDir::new("write-new");
        let f = td.path.join("note.txt");
        write_text(&f, "hello world").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "hello world");
    }

    #[test]
    fn write_text_overwrites_existing() {
        let td = TempDir::new("write-over");
        let f = td.path.join("note.txt");
        write_file(&f, b"old content longer");
        write_text(&f, "new").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "new");
    }

    #[test]
    fn write_text_empty_content() {
        let td = TempDir::new("write-empty");
        let f = td.path.join("empty.txt");
        write_file(&f, b"was not empty");
        write_text(&f, "").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "");
    }

    #[test]
    fn write_text_utf8_cyrillic() {
        let td = TempDir::new("write-utf8");
        let f = td.path.join("рус.txt");
        write_text(&f, "Привет, мир! 🚀").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "Привет, мир! 🚀");
    }

    #[test]
    fn write_text_missing_parent_dir_errors() {
        let td = TempDir::new("write-missing-parent");
        let f = td.path.join("no-such-dir").join("f.txt");
        assert!(write_text(&f, "x").is_err());
        // Атомарность: временный файл не должен остаться в существующей части пути.
        let leftovers: Vec<_> = fs::read_dir(&td.path)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().contains("duoleaf-tmp"))
            .collect();
        assert!(leftovers.is_empty(), "временный файл не должен оставаться");
    }

    #[test]
    fn write_text_does_not_leave_tmp_file() {
        let td = TempDir::new("write-no-tmp");
        let f = td.path.join("f.txt");
        write_text(&f, "content").unwrap();
        let tmp_leftovers: Vec<_> = fs::read_dir(&td.path)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().contains("duoleaf-tmp"))
            .collect();
        assert!(tmp_leftovers.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn write_text_preserves_mode_on_overwrite() {
        use std::os::unix::fs::PermissionsExt;
        let td = TempDir::new("write-mode");
        let f = td.path.join("script.sh");
        write_file(&f, b"#!/bin/sh\n");
        fs::set_permissions(&f, fs::Permissions::from_mode(0o755)).unwrap();
        write_text(&f, "#!/bin/sh\necho hi\n").unwrap();
        let mode = fs::metadata(&f).unwrap().permissions().mode() & 0o7777;
        assert_eq!(mode, 0o755, "права исполняемого файла должны сохраниться");
    }
}
