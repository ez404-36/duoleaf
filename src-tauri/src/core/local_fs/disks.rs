//! Перечисление дисков/точек монтирования локальной ФС (Задача C «TC parity»).
//!
//! Для селектора дисков панели (аналог кнопок дисков в Total Commander).
//! На Windows — логические диски (C:, D:, …); на Linux — реальные точки
//! монтирования из `/proc/mounts` с фильтрацией псевдо-ФС; на прочих Unix
//! (macOS) — единственный корень `/`.

use super::LocalFsError;

/// Одна запись селектора дисков: короткая метка (`name`) для кнопки и путь
/// (`path`) корня диска/точки монтирования для навигации. Сериализуется в
/// camelCase, как прочие DTO команд (тривиально: оба поля уже без `_`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct MountPoint {
    /// Метка кнопки: `C:` на Windows, путь точки монтирования на Unix.
    pub name: String,
    /// Путь корня диска/точки монтирования (цель навигации панели).
    pub path: String,
}

/// Типы файловых систем Linux, не являющиеся «дисками» пользователя —
/// исключаются из селектора. Помимо kernel-интерфейсов и временных ФС
/// (proc/sysfs/tmpfs/cgroup…) сюда входят «образные» ФС, которые технически
/// монтируются как реальные, но диском не являются:
///
/// - `squashfs`  — read-only образы snap-пакетов (`/snap/*`);
/// - `overlay`   — слои контейнеров (`/var/lib/docker/overlay2/*`);
/// - `fuse.snapfuse` — альтернативный бэкенд монтирования snap.
///
/// Реальные ФС (ext4, btrfs, xfs, vfat, ntfs, exfat, nfs, …) под фильтр не
/// попадают и остаются в выдаче.
#[cfg(target_os = "linux")]
const PSEUDO_FS_TYPES: &[&str] = &[
    "proc",
    "sysfs",
    "tmpfs",
    "devtmpfs",
    "devpts",
    "cgroup",
    "cgroup2",
    "mqueue",
    "hugetlbfs",
    "debugfs",
    "securityfs",
    "pstore",
    "bpf",
    "tracefs",
    "configfs",
    "fusectl",
    "fuse.gvfsd-fuse",
    "fuse.portal",
    "autofs",
    "binfmt_misc",
    "ramfs",
    "rpc_pipefs",
    "nsfs",
    "efivarfs",
    "selinuxfs",
    "squashfs",
    "overlay",
    "fuse.snapfuse",
];

/// Префиксы точек монтирования, которые являются системными деревьями, а не
/// «дисками» пользователя — исключаются даже если тип ФС реальный (напр.
/// bind-mount `ext4` внутри `/var/snap/...`, или `vfat` для `/boot/efi`).
///
/// Исключение: `/run/media/` НЕ отсекается — это стандартная точка монтирования
/// съёмных носителей (USB) на многих дистрибутивах; проверяется отдельно в
/// [`is_system_mount`], т.к. общий префикс `/run/` иначе скрыл бы флешки.
#[cfg(target_os = "linux")]
const SYSTEM_MOUNT_PREFIXES: &[&str] = &[
    "/proc/",
    "/sys/",
    "/dev/",
    "/run/",
    "/boot/",
    "/snap/",
    "/var/lib/docker/",
    "/var/snap/",
];

/// Является ли точка монтирования системной (не пользовательский «диск»).
/// `/run/media/...` — исключение (съёмные носители), остаётся видимым.
#[cfg(target_os = "linux")]
fn is_system_mount(mount: &str) -> bool {
    if mount.starts_with("/run/media/") {
        return false;
    }
    SYSTEM_MOUNT_PREFIXES.iter().any(|p| mount.starts_with(p))
}

/// Перечисляет диски/точки монтирования локальной ФС.
///
/// # Errors
/// [`LocalFsError::Io`] при сбое чтения `/proc/mounts` на Linux.
pub fn list_disks() -> Result<Vec<MountPoint>, LocalFsError> {
    list_disks_impl()
}

/// Linux: парсинг `/proc/mounts`. Каждая строка — `устройство точка тип …`
/// (поля разделены пробелами, спецсимволы точки экранированы восьмеричными
/// последовательностями вида `\040`). Оставляем реальные ФС (тип не в
/// [`PSEUDO_FS_TYPES`]); гарантируем присутствие `/` даже если строка корня
/// по какой-то причине не распозналась.
#[cfg(target_os = "linux")]
fn list_disks_impl() -> Result<Vec<MountPoint>, LocalFsError> {
    let contents = std::fs::read_to_string("/proc/mounts")?;
    let mut disks: Vec<MountPoint> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for line in contents.lines() {
        let mut fields = line.split_whitespace();
        let Some(_device) = fields.next() else {
            continue;
        };
        let Some(raw_mount) = fields.next() else {
            continue;
        };
        let Some(fs_type) = fields.next() else {
            continue;
        };
        if PSEUDO_FS_TYPES.contains(&fs_type) {
            continue;
        }
        let mount = unescape_mount(raw_mount);
        // Отсекаем системные деревья (snap, docker, /boot, /run/…) — даже если
        // тип ФС реальный (bind-mount ext4, vfat для /boot/efi и т.п.).
        if is_system_mount(&mount) {
            continue;
        }
        if seen.insert(mount.clone()) {
            disks.push(MountPoint {
                name: mount.clone(),
                path: mount,
            });
        }
    }
    // Гарантия: корень всегда доступен как точка входа (даже если `/proc/mounts`
    // почему-то его не содержит — например, экзотическое окружение).
    if !seen.contains("/") {
        disks.insert(
            0,
            MountPoint {
                name: "/".into(),
                path: "/".into(),
            },
        );
    }
    Ok(disks)
}

/// Восстанавливает восьмеричные escape-последовательности `/proc/mounts`
/// (`\040` → пробел, `\011` → таб, `\012` → LF, `\134` → `\`). Прочие символы
/// копируются как есть.
#[cfg(target_os = "linux")]
fn unescape_mount(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 3 < bytes.len() {
            let oct = &raw[i + 1..i + 4];
            if let Ok(code) = u8::from_str_radix(oct, 8) {
                out.push(code as char);
                i += 4;
                continue;
            }
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

/// Не-Linux Unix (macOS): без парсинга таблицы монтирования отдаём корень `/`
/// (полноценное перечисление томов macOS — вне scope MVP).
#[cfg(all(unix, not(target_os = "linux")))]
fn list_disks_impl() -> Result<Vec<MountPoint>, LocalFsError> {
    Ok(vec![MountPoint {
        name: "/".into(),
        path: "/".into(),
    }])
}

/// Windows: перечисление логических дисков через битовую маску
/// `GetLogicalDrives` (бит 0 = A:, бит 1 = B: и т.д.). Формат метки `C:`,
/// путь `C:\`.
#[cfg(windows)]
fn list_disks_impl() -> Result<Vec<MountPoint>, LocalFsError> {
    use windows::Win32::Storage::FileSystem::GetLogicalDrives;

    let mask = unsafe { GetLogicalDrives() };
    let mut disks = Vec::new();
    for i in 0..26u32 {
        if mask & (1 << i) != 0 {
            let letter = (b'A' + i as u8) as char;
            disks.push(MountPoint {
                name: format!("{letter}:"),
                path: format!("{letter}:\\"),
            });
        }
    }
    Ok(disks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn list_disks_contains_root() {
        let disks = list_disks().unwrap();
        assert!(
            disks.iter().any(|d| d.path == "/"),
            "корень / должен присутствовать в выдаче"
        );
    }

    #[cfg(unix)]
    #[test]
    fn list_disks_entries_have_matching_name_and_path() {
        // На Unix метка равна пути точки монтирования (в отличие от Windows).
        let disks = list_disks().unwrap();
        let root = disks.iter().find(|d| d.path == "/").unwrap();
        assert_eq!(root.name, "/");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn list_disks_filters_pseudo_fs() {
        // Реальная система всегда монтирует псевдо-ФС (proc, sysfs, …) —
        // их пути не должны попасть в выдачу селектора.
        let disks = list_disks().unwrap();
        for pseudo in ["/proc", "/sys", "/dev/pts", "/dev/mqueue"] {
            assert!(
                !disks.iter().any(|d| d.path == pseudo),
                "псевдо-ФС {pseudo} не должна попадать в список дисков"
            );
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn list_disks_excludes_system_trees() {
        // snap-образы (squashfs), docker overlay, /boot/efi и bind-mounts в
        // системных деревьях не должны засорять селектор дисков.
        let disks = list_disks().unwrap();
        for d in &disks {
            assert!(
                !d.path.starts_with("/snap/"),
                "snap-маунт {} не должен попадать в список",
                d.path
            );
            assert!(
                !d.path.starts_with("/var/lib/docker/"),
                "docker-маунт {} не должен попадать в список",
                d.path
            );
            assert!(
                !d.path.starts_with("/var/snap/"),
                "/var/snap маунт {} не должен попадать в список",
                d.path
            );
            assert_ne!(d.path, "/boot/efi", "/boot/efi не должен попадать в список");
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn is_system_mount_classifies_correctly() {
        // Системные деревья — исключаются.
        assert!(is_system_mount("/snap/firefox/8585"));
        assert!(is_system_mount("/var/lib/docker/overlay2/abc/merged"));
        assert!(is_system_mount("/var/snap/firefox/common/host-hunspell"));
        assert!(is_system_mount("/boot/efi"));
        assert!(is_system_mount("/run/snapd/ns"));
        // Пользовательские тома — остаются.
        assert!(!is_system_mount("/"));
        assert!(!is_system_mount("/mnt/data"));
        assert!(!is_system_mount("/media/user/USB"));
        assert!(!is_system_mount("/home"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn is_system_mount_keeps_run_media() {
        // Съёмные носители на /run/media/<user>/... — НЕ системные, показываем.
        assert!(!is_system_mount("/run/media/egor/USB-STICK"));
        // Но прочее под /run/ — системное.
        assert!(is_system_mount("/run/lock"));
        assert!(is_system_mount("/run/user/1000"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn list_disks_has_no_duplicate_paths() {
        let disks = list_disks().unwrap();
        let mut seen = std::collections::HashSet::new();
        for d in &disks {
            assert!(seen.insert(&d.path), "путь {} задублирован", d.path);
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unescape_mount_decodes_octal_space() {
        assert_eq!(unescape_mount(r"/mnt/my\040disk"), "/mnt/my disk");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unescape_mount_passthrough_plain() {
        assert_eq!(unescape_mount("/mnt/data"), "/mnt/data");
    }
}
