//! Перечисление дисков/точек монтирования локальной ФС (Задача C «TC parity»).
//!
//! Для селектора дисков панели (аналог кнопок дисков в Total Commander).
//! На Windows — логические диски с их отображаемыми именами (как в
//! Проводнике: «Локальный диск (C:)», «Games (D:)»); на Linux — реальные точки
//! монтирования из `/proc/mounts` (см. [`list_disks_from_proc_mounts`]) плюс
//! ещё не смонтированные, но известные ОС разделы с файловой системой —
//! обнаруживаются через UDisks2 по D-Bus (см. [`unmounted_candidates_from_blocks`]
//! и [`fetch_unmounted_from_udisks2`]), т.к. Проводник Ubuntu (Nautilus/GVfs)
//! показывает и такие диски, позволяя примонтировать их по клику
//! ([`mount_disk`]). На прочих Unix (macOS) — единственный корень `/`.

use super::LocalFsError;

/// Одна запись селектора дисков: короткая метка (`name`) для кнопки, путь
/// (`path`) корня диска/точки монтирования для навигации, флаг [`mounted`] и
/// (только Linux/UDisks2) идентификатор блочного устройства [`device`].
/// Сериализуется в camelCase, как прочие DTO команд (тривиально: имена полей
/// уже без `_`).
///
/// [`mounted`]: MountPoint::mounted
/// [`device`]: MountPoint::device
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct MountPoint {
    /// Метка кнопки: отображаемое имя диска Проводника Windows
    /// («Локальный диск (C:)», «Games (D:)», fallback — `C:`); на Linux —
    /// метка раздела (`IdLabel`),
    /// если UDisks2 её знает, иначе синтезированное имя «ТИП РАЗМЕР» (как в
    /// GNOME Files, см. [`disk_label`]) — для смонтированных дисков
    /// применяется [`apply_udisks_labels`], для ещё не смонтированных —
    /// напрямую в [`unmounted_candidates_from_blocks`]. Единственное
    /// исключение — корень `/`: сохраняет `/` вместо синтезированной метки
    /// при пустом `IdLabel` (главная точка входа должна остаться узнаваемой).
    /// Важно: метка стабильна при переходе «не смонтирован → смонтирован» —
    /// не зависит от того, куда диск был примонтирован (не строится из пути
    /// монтирования/UUID).
    pub name: String,
    /// Путь корня диска/точки монтирования — цель навигации панели.
    /// Осмыслен только при `mounted == true`; для ещё не смонтированного диска
    /// — пустая строка (путь неизвестен до монтирования, см. [`mount_disk`]).
    pub path: String,
    /// Смонтирован ли диск уже сейчас. `false` — только на Linux, для разделов
    /// с файловой системой, обнаруженных через UDisks2, но не имеющих точки
    /// монтирования; UI должен вызвать [`mount_disk`] по клику, затем
    /// перейти на полученный путь.
    pub mounted: bool,
    /// Путь блочного устройства (`/dev/sdb3`) — идентификатор для
    /// [`mount_disk`]. `Some` только для записей, полученных через UDisks2 на
    /// Linux (смонтированных и нет); `None` на Windows/macOS и для гарантийной
    /// записи корня `/`.
    pub device: Option<String>,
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
pub async fn list_disks() -> Result<Vec<MountPoint>, LocalFsError> {
    list_disks_impl().await
}

/// Результат разбора `/proc/mounts`: видимые в селекторе смонтированные диски
/// плюс множество путей устройств ВСЕХ смонтированных записей (включая
/// системные — proc/sys/snap/…), нужное для исключения уже смонтированных
/// разделов из списка «ещё не смонтированных» ([`unmounted_candidates_from_blocks`]).
#[cfg(target_os = "linux")]
struct ProcMountsResult {
    disks: Vec<MountPoint>,
    mounted_devices: std::collections::HashSet<String>,
}

/// Linux: парсинг `/proc/mounts`. Каждая строка — `устройство точка тип …`
/// (поля разделены пробелами, спецсимволы точки экранированы восьмеричными
/// последовательностями вида `\040`). Оставляем реальные ФС (тип не в
/// [`PSEUDO_FS_TYPES`]); гарантируем присутствие `/` даже если строка корня
/// по какой-то причине не распозналась.
#[cfg(target_os = "linux")]
fn list_disks_from_proc_mounts() -> Result<ProcMountsResult, LocalFsError> {
    let contents = std::fs::read_to_string("/proc/mounts")?;
    let mut disks: Vec<MountPoint> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut mounted_devices: std::collections::HashSet<String> = std::collections::HashSet::new();
    for line in contents.lines() {
        let mut fields = line.split_whitespace();
        let Some(device) = fields.next() else {
            continue;
        };
        let Some(raw_mount) = fields.next() else {
            continue;
        };
        let Some(fs_type) = fields.next() else {
            continue;
        };
        // Устройство считается «занятым» независимо от того, попадает ли сама
        // точка монтирования в видимый список (напр. /boot/efi — системная, но
        // раздел уже смонтирован и не должен предлагаться повторно).
        mounted_devices.insert(device.to_string());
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
                mounted: true,
                device: Some(device.to_string()),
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
                mounted: true,
                device: None,
            },
        );
    }
    Ok(ProcMountsResult {
        disks,
        mounted_devices,
    })
}

/// Linux: смонтированные диски из `/proc/mounts` плюс ещё не смонтированные
/// разделы с файловой системой, обнаруженные через UDisks2 по D-Bus (см.
/// модульную документацию). Обращение к UDisks2 — best-effort: сбой D-Bus
/// (демон недоступен — напр. минимальный контейнер без `udisksd`) не должен
/// ронять команду — деградирует в список без «ещё не смонтированных» записей
/// (см. AGENTS.md — ожидаемые ошибки не должны падать крашем).
#[cfg(target_os = "linux")]
async fn list_disks_impl() -> Result<Vec<MountPoint>, LocalFsError> {
    let proc_result = list_disks_from_proc_mounts()?;
    let mut disks = proc_result.disks;
    if let Ok(blocks) = fetch_udisks_blocks().await {
        // Метка смонтированного диска, у которого UDisks2 знает `IdLabel`,
        // приводится к этой метке — иначе она внезапно меняется на путь
        // монтирования сразу после клика «примонтировать» (до монтирования
        // диск с меткой «Файлопомойка» показывает `disk_label()`, после —
        // без этого шага показывал бы `/media/egor/Файлопомойка`, хотя
        // устройство и метка не изменились). Диски без метки (напр. корень
        // `/`, у которого `IdLabel` обычно пуст) продолжают показывать путь —
        // как и раньше.
        apply_udisks_labels(&mut disks, &blocks);
        disks.extend(unmounted_candidates_from_blocks(
            &blocks,
            &proc_result.mounted_devices,
        ));
    }
    sort_disks(&mut disks);
    Ok(disks)
}

/// Стабильно упорядочивает список дисков для отображения в селекторе.
///
/// Без сортировки порядок «плавает» между вызовами: `/proc/mounts` отражает
/// порядок фактического монтирования (может меняться между запусками ОС), а
/// `fetch_udisks_blocks` идёт по `HashMap` (порядок объектов D-Bus не
/// гарантирован) — из-за этого список визуально «перемешивался» при каждом
/// обновлении, даже если набор дисков не менялся.
///
/// Порядок: корень `/` — всегда первым (главная точка входа, TC parity),
/// остальные — по отображаемому имени (`name`), без учёта регистра, при
/// равенстве — по стабильному вторичному ключу (`device`, иначе `path`), т.к.
/// имя не всегда уникально (напр. несколько дисков без метки на Windows
/// синтезировали бы одинаковое «Диск N ГБ»).
#[cfg(target_os = "linux")]
fn sort_disks(disks: &mut [MountPoint]) {
    disks.sort_by(|a, b| {
        let a_is_root = a.mounted && a.path == "/";
        let b_is_root = b.mounted && b.path == "/";
        match (a_is_root, b_is_root) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a
                .name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then_with(|| a.device.as_deref().cmp(&b.device.as_deref()))
                .then_with(|| a.path.cmp(&b.path)),
        }
    });
}

/// Подставляет в уже смонтированные записи (`mounted: true`) ту же метку,
/// которую диск показывал бы, БУДЬ он ещё не смонтирован ([`disk_label`]:
/// реальная `IdLabel`, иначе синтезированная «ТИП РАЗМЕР») — чтобы
/// отображаемое имя не менялось при переходе «не смонтирован → смонтирован»
/// (см. [`list_disks_impl`]).
///
/// Корень `/` — исключение: сохраняет имя `/` (или свою `IdLabel`, если она
/// реально задана — тот же приоритет, что и у прочих дисков), НЕ подставляя
/// синтезированную метку при пустом `IdLabel` — иначе точка входа поменяла бы
/// вид на «EXT4 100 ГБ» и перестала бы быть узнаваемой (TC parity — корень
/// всегда `/`, как буква диска на Windows).
///
/// Записи без совпадения по `device` не трогаются (устройство пропало между
/// запросами — деградация, не ошибка).
#[cfg(target_os = "linux")]
fn apply_udisks_labels(disks: &mut [MountPoint], blocks: &[UdisksBlockInfo]) {
    for disk in disks.iter_mut() {
        if !disk.mounted {
            continue;
        }
        let Some(device) = &disk.device else {
            continue;
        };
        let Some(block) = blocks.iter().find(|b| &b.device == device) else {
            continue;
        };
        if disk.path == "/" {
            if !block.id_label.is_empty() {
                disk.name = block.id_label.clone();
            }
        } else {
            disk.name = disk_label(block);
        }
    }
}

/// Восстанавливает восьмеричные escape-последовательности `/proc/mounts`
/// (`\040` → пробел, `\011` → таб, `\012` → LF, `\134` → `\`). Прочие байты
/// копируются как есть.
///
/// Работает побайтово, а не посимвольно: `raw` — валидный UTF-8 (из
/// `contents.lines()` уже читанной как `String`), но некодовые (не-ASCII)
/// точки монтирования кириллицей/др. занимают несколько байт каждый символ.
/// Прежняя реализация собирала результат через `bytes[i] as char` — трактуя
/// КАЖДЫЙ отдельный байт многобайтовой UTF-8-последовательности как
/// самостоятельный Latin-1 codepoint, что превращало кириллицу в «кракозябры»
/// (напр. `Файлопомойка` → `Ð¤Ð°Ð¹Ð»...`). Правильно — собрать `Vec<u8>` из
/// сырых байт (не трогая некодовые последовательности) и раскодировать как
/// UTF-8 один раз в конце.
#[cfg(target_os = "linux")]
fn unescape_mount(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 3 < bytes.len() {
            let oct = &raw[i + 1..i + 4];
            if let Ok(code) = u8::from_str_radix(oct, 8) {
                out.push(code);
                i += 4;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    // `/proc/mounts` гарантированно кодирует не-ASCII байты пути как есть
    // (ядро не экранирует их восьмеричными последовательностями — только
    // пробел/таб/LF/`\`), так что после снятия escape-последовательностей
    // результат — валидный UTF-8. `from_utf8_lossy` — защитная деградация на
    // случай экзотического повреждения, не ожидаемый путь.
    String::from_utf8_lossy(&out).into_owned()
}

/// Свойства блочного устройства UDisks2, нужные для фильтрации/сборки
/// [`MountPoint`] ещё не смонтированного диска — промежуточное представление,
/// не зависящее от реального D-Bus (позволяет тестировать
/// [`unmounted_candidates_from_blocks`] чистыми данными, без живого UDisks2).
#[cfg(target_os = "linux")]
#[derive(Debug, Clone, PartialEq, Eq)]
struct UdisksBlockInfo {
    /// Путь блочного устройства (`/dev/sdb3`), свойство `Block.Device`.
    device: String,
    /// `Block.IdUsage` — ожидается `"filesystem"` для дисков с ФС.
    id_usage: String,
    /// `Block.IdType` — тип ФС (`ntfs`, `ext4`, …), может быть пустым.
    id_type: String,
    /// `Block.IdLabel` — метка раздела, может быть пустой.
    id_label: String,
    /// `Block.HintIgnore` — UDisks2 считает раздел служебным/скрываемым
    /// (напр. зарезервированный MSR-раздел без ФС на внешнем диске).
    hint_ignore: bool,
    /// `Block.Size` в байтах — для синтеза метки при пустом `id_label` (см.
    /// [`disk_label`]).
    size_bytes: u64,
}

/// Строит отображаемую метку диска: собственная метка раздела, если есть,
/// иначе синтезированная «ТИП РАЗМЕР» (аналог «Том 581 ГБ» в GNOME Files) —
/// чтобы диск без метки не показывался пустой строкой.
#[cfg(target_os = "linux")]
fn disk_label(info: &UdisksBlockInfo) -> String {
    if !info.id_label.is_empty() {
        return info.id_label.clone();
    }
    let type_label = if info.id_type.is_empty() {
        "Диск".to_string()
    } else {
        info.id_type.to_uppercase()
    };
    format!("{type_label} {}", human_size(info.size_bytes))
}

/// Форматирует байты в человекочитаемый вид (`"581.5 ГБ"`) для синтезированной
/// метки диска без своей метки ([`disk_label`]). Двоичные приставки (1024),
/// как показатель диска в шапке панели.
#[cfg(target_os = "linux")]
fn human_size(bytes: u64) -> String {
    const UNITS: [&str; 6] = ["Б", "КБ", "МБ", "ГБ", "ТБ", "ПБ"];
    let mut size = bytes as f64;
    let mut unit = 0usize;
    while size >= 1024.0 && unit + 1 < UNITS.len() {
        size /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{size:.0} {}", UNITS[unit])
    } else {
        format!("{size:.1} {}", UNITS[unit])
    }
}

/// Строит записи ещё не смонтированных дисков из уже разобранных свойств
/// блочных устройств UDisks2 — чистая (не зависящая от D-Bus) логика
/// фильтрации, тестируемая без реального UDisks2:
///
/// - `id_usage == "filesystem"` — только разделы с распознанной ФС (не пустые/
///   не raw-разделы вроде MSR/расширенных);
/// - `!hint_ignore` — не скрытые UDisks2 служебные разделы (напр. небольшой
///   зарезервированный `vfat`-раздел на внешнем диске);
/// - устройство ещё не смонтировано (`device` не в `already_mounted_devices`,
///   иначе оно уже представлено записью из `/proc/mounts`).
#[cfg(target_os = "linux")]
fn unmounted_candidates_from_blocks(
    blocks: &[UdisksBlockInfo],
    already_mounted_devices: &std::collections::HashSet<String>,
) -> Vec<MountPoint> {
    blocks
        .iter()
        .filter(|b| b.id_usage == "filesystem")
        .filter(|b| !b.hint_ignore)
        .filter(|b| !already_mounted_devices.contains(&b.device))
        .map(|b| MountPoint {
            name: disk_label(b),
            path: String::new(),
            mounted: false,
            device: Some(b.device.clone()),
        })
        .collect()
}

/// Извлекает строковое свойство D-Bus (`s`) по ключу; отсутствие/несовпадение
/// типа — пустая строка (мягкая деградация, не ошибка: не все объекты имеют
/// все свойства — напр. диск без ФС не имеет `IdLabel`).
#[cfg(target_os = "linux")]
fn prop_str(
    props: &std::collections::HashMap<String, zbus::zvariant::OwnedValue>,
    key: &str,
) -> String {
    props
        .get(key)
        .and_then(|v| <&str>::try_from(v).ok())
        .unwrap_or_default()
        .to_string()
}

/// Извлекает булево свойство D-Bus (`b`) по ключу; отсутствие — `false`.
#[cfg(target_os = "linux")]
fn prop_bool(
    props: &std::collections::HashMap<String, zbus::zvariant::OwnedValue>,
    key: &str,
) -> bool {
    props
        .get(key)
        .and_then(|v| bool::try_from(v).ok())
        .unwrap_or(false)
}

/// Извлекает целочисленное свойство D-Bus (`t`/u64) по ключу; отсутствие — `0`.
#[cfg(target_os = "linux")]
fn prop_u64(
    props: &std::collections::HashMap<String, zbus::zvariant::OwnedValue>,
    key: &str,
) -> u64 {
    props
        .get(key)
        .and_then(|v| u64::try_from(v).ok())
        .unwrap_or(0)
}

/// Извлекает путь устройства из свойства `Device` (`ay` — байтовый массив,
/// null-terminated ASCII-путь вида `/dev/sdb3\0`). `None`, если свойство
/// отсутствует/не декодируется как UTF-8.
#[cfg(target_os = "linux")]
fn prop_device_path(
    props: &std::collections::HashMap<String, zbus::zvariant::OwnedValue>,
) -> Option<String> {
    let raw: Vec<u8> = props.get("Device")?.clone().try_into().ok()?;
    let trimmed = raw.strip_suffix(&[0u8]).unwrap_or(&raw);
    String::from_utf8(trimmed.to_vec()).ok()
}

/// Запрашивает у UDisks2 (D-Bus, системная шина) свойства всех блочных
/// устройств (`GetManagedObjects` на `/org/freedesktop/UDisks2`) и разбирает
/// их в [`UdisksBlockInfo`]. Объекты без интерфейса `Block` (напр. диски-
/// контейнеры верхнего уровня, `Drive`-объекты) пропускаются.
///
/// # Errors
/// Любая ошибка подключения/вызова D-Bus (демон недоступен, шина недоступна) —
/// вызывающий (`list_disks_impl`) трактует это как «расширенный список
/// недоступен», не как сбой всей команды.
#[cfg(target_os = "linux")]
async fn fetch_udisks_blocks() -> Result<Vec<UdisksBlockInfo>, zbus::Error> {
    let conn = zbus::Connection::system().await?;
    let objects = get_managed_objects(&conn).await?;
    let mut blocks = Vec::new();
    for ifaces in objects.values() {
        let Some(block_props) = ifaces
            .iter()
            .find(|(k, _)| k.to_string() == "org.freedesktop.UDisks2.Block")
            .map(|(_, v)| v)
        else {
            continue;
        };
        let Some(device) = prop_device_path(block_props) else {
            continue;
        };
        blocks.push(UdisksBlockInfo {
            device,
            id_usage: prop_str(block_props, "IdUsage"),
            id_type: prop_str(block_props, "IdType"),
            id_label: prop_str(block_props, "IdLabel"),
            hint_ignore: prop_bool(block_props, "HintIgnore"),
            size_bytes: prop_u64(block_props, "Size"),
        });
    }
    Ok(blocks)
}

/// Вызывает `org.freedesktop.DBus.ObjectManager.GetManagedObjects` на
/// `/org/freedesktop/UDisks2` — общий для [`fetch_udisks_blocks`] (листинг) и
/// [`find_block_object_path`] (поиск объекта для монтирования) запрос.
#[cfg(target_os = "linux")]
async fn get_managed_objects(
    conn: &zbus::Connection,
) -> Result<zbus::fdo::ManagedObjects, zbus::Error> {
    let proxy = zbus::Proxy::new(
        conn,
        "org.freedesktop.UDisks2",
        "/org/freedesktop/UDisks2",
        "org.freedesktop.DBus.ObjectManager",
    )
    .await?;
    proxy.call("GetManagedObjects", &()).await
}

/// Находит объектный путь UDisks2 (`/org/freedesktop/UDisks2/block_devices/…`)
/// блочного устройства по его пути в файловой системе (`/dev/sdb3`) — нужен
/// для вызова `Filesystem.Mount` на правильном объекте в [`mount_disk`].
///
/// # Errors
/// Ошибка D-Bus при сбое запроса. `Ok(None)`, если устройство с таким путём
/// не найдено среди управляемых UDisks2 объектов (напр. диск отключён между
/// листингом и кликом монтирования).
#[cfg(target_os = "linux")]
async fn find_block_object_path(
    conn: &zbus::Connection,
    device: &str,
) -> Result<Option<zbus::zvariant::OwnedObjectPath>, zbus::Error> {
    let objects = get_managed_objects(conn).await?;
    for (obj_path, ifaces) in &objects {
        let Some(block_props) = ifaces
            .iter()
            .find(|(k, _)| k.to_string() == "org.freedesktop.UDisks2.Block")
            .map(|(_, v)| v)
        else {
            continue;
        };
        if prop_device_path(block_props).as_deref() == Some(device) {
            return Ok(Some(obj_path.clone()));
        }
    }
    Ok(None)
}

/// Монтирует ранее обнаруженный, но не смонтированный диск через UDisks2
/// (`Filesystem.Mount`) — демон сам определяет точку монтирования (обычно
/// поддиректория `/media/$USER/…` или `/run/media/$USER/…`) и создаёт её.
/// Возвращает реальный путь монтирования для последующей навигации панели.
///
/// # Errors
/// [`LocalFsError::Dbus`] при сбое D-Bus/авторизации — напр. пользователь
/// отклонил запрос PolicyKit-аутентификации, устройство отсутствует/уже
/// смонтировано кем-то ещё, либо `udisksd` недоступен. Это ожидаемые
/// (не крашащие) сбои — UI должен показать их как предупреждение (toast), см.
/// AGENTS.md.
#[cfg(target_os = "linux")]
pub async fn mount_disk(device: &str) -> Result<String, LocalFsError> {
    let conn = zbus::Connection::system()
        .await
        .map_err(|e| LocalFsError::Dbus(e.to_string()))?;
    let object_path = find_block_object_path(&conn, device)
        .await
        .map_err(|e| LocalFsError::Dbus(e.to_string()))?
        .ok_or_else(|| LocalFsError::Dbus(format!("устройство {device} не найдено в UDisks2")))?;

    let proxy = zbus::Proxy::new(
        &conn,
        "org.freedesktop.UDisks2",
        object_path,
        "org.freedesktop.UDisks2.Filesystem",
    )
    .await
    .map_err(|e| LocalFsError::Dbus(e.to_string()))?;

    let options: std::collections::HashMap<&str, zbus::zvariant::Value> =
        std::collections::HashMap::new();
    let mount_path: String = proxy
        .call("Mount", &(options,))
        .await
        .map_err(|e| LocalFsError::Dbus(e.to_string()))?;
    Ok(mount_path)
}

/// Размонтирует ранее подключённый диск через UDisks2 (`Filesystem.Unmount`) —
/// обратная операция [`mount_disk`], для пункта «Размонтировать» контекстного
/// меню селектора дисков. Панель, находящаяся внутри размонтированного диска,
/// должна перейти на другой путь (обычно домашнюю директорию) — это решение
/// UI-слоя (`DualPanelManager`), не этой функции.
///
/// # Errors
/// [`LocalFsError::Dbus`] при сбое D-Bus — напр. диск занят (открыт файл/
/// текущая директория какого-то процесса на нём), устройство отсутствует,
/// либо `udisksd` недоступен. Это ожидаемые (не крашащие) сбои — UI должен
/// показать их как предупреждение (toast), см. AGENTS.md.
#[cfg(target_os = "linux")]
pub async fn unmount_disk(device: &str) -> Result<(), LocalFsError> {
    let conn = zbus::Connection::system()
        .await
        .map_err(|e| LocalFsError::Dbus(e.to_string()))?;
    let object_path = find_block_object_path(&conn, device)
        .await
        .map_err(|e| LocalFsError::Dbus(e.to_string()))?
        .ok_or_else(|| LocalFsError::Dbus(format!("устройство {device} не найдено в UDisks2")))?;

    let proxy = zbus::Proxy::new(
        &conn,
        "org.freedesktop.UDisks2",
        object_path,
        "org.freedesktop.UDisks2.Filesystem",
    )
    .await
    .map_err(|e| LocalFsError::Dbus(e.to_string()))?;

    let options: std::collections::HashMap<&str, zbus::zvariant::Value> =
        std::collections::HashMap::new();
    proxy
        .call::<_, _, ()>("Unmount", &(options,))
        .await
        .map_err(|e| LocalFsError::Dbus(e.to_string()))?;
    Ok(())
}

/// Не-Linux Unix (macOS): без парсинга таблицы монтирования отдаём корень `/`
/// (полноценное перечисление томов macOS — вне scope MVP).
#[cfg(all(unix, not(target_os = "linux")))]
async fn list_disks_impl() -> Result<Vec<MountPoint>, LocalFsError> {
    Ok(vec![MountPoint {
        name: "/".into(),
        path: "/".into(),
        mounted: true,
        device: None,
    }])
}

/// macOS: монтирование дисков через UDisks2 недоступно (Linux-специфичный
/// D-Bus сервис) — деградирует в понятную ошибку вместо паники/линковки.
///
/// # Errors
/// Всегда [`LocalFsError::Dbus`] — операция не поддерживается на этой ОС.
#[cfg(all(unix, not(target_os = "linux")))]
pub async fn mount_disk(_device: &str) -> Result<String, LocalFsError> {
    Err(LocalFsError::Dbus(
        "монтирование дисков поддерживается только в Linux (UDisks2)".to_string(),
    ))
}

/// macOS: размонтирование дисков через UDisks2 недоступно (Linux-специфичный
/// D-Bus сервис) — деградирует в понятную ошибку вместо паники/линковки.
///
/// # Errors
/// Всегда [`LocalFsError::Dbus`] — операция не поддерживается на этой ОС.
#[cfg(all(unix, not(target_os = "linux")))]
pub async fn unmount_disk(_device: &str) -> Result<(), LocalFsError> {
    Err(LocalFsError::Dbus(
        "размонтирование дисков поддерживается только в Linux (UDisks2)".to_string(),
    ))
}

/// Windows: перечисление логических дисков через перебор букв `A:`–`Z:` и
/// проверку существующих корней. Имя — локализованный displayName Shell API
/// (совпадает с Проводником); при сбое Shell деградируем к букве диска.
#[cfg(windows)]
async fn list_disks_impl() -> Result<Vec<MountPoint>, LocalFsError> {
    let mut disks = Vec::new();
    for index in 0u8..26 {
        let letter = (b'A' + index) as char;
        let root = format!("{letter}:\\");
        if std::fs::metadata(&root).is_ok() {
            let name = duoleaf_windows_drive_names::explorer_display_name(&root)
                .unwrap_or_else(|| format!("{letter}:"));
            disks.push(MountPoint {
                name,
                path: root,
                mounted: true,
                device: None,
            });
        }
    }
    Ok(disks)
}

/// Windows: логические диски всегда уже «смонтированы» (готовы к навигации) —
/// монтирование как отдельное действие не применимо к этой ОС.
///
/// # Errors
/// Всегда [`LocalFsError::Dbus`] — операция не поддерживается на этой ОС.
#[cfg(windows)]
pub async fn mount_disk(_device: &str) -> Result<String, LocalFsError> {
    Err(LocalFsError::Dbus(
        "монтирование дисков поддерживается только в Linux (UDisks2)".to_string(),
    ))
}

/// Windows: логические диски не отключаются как отдельное действие — извлечение
/// съёмных носителей делается средствами ОС, не панелью.
///
/// # Errors
/// Всегда [`LocalFsError::Dbus`] — операция не поддерживается на этой ОС.
#[cfg(windows)]
pub async fn unmount_disk(_device: &str) -> Result<(), LocalFsError> {
    Err(LocalFsError::Dbus(
        "размонтирование дисков поддерживается только в Linux (UDisks2)".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[tokio::test]
    async fn list_disks_contains_root() {
        let disks = list_disks().await.unwrap();
        assert!(
            disks.iter().any(|d| d.path == "/"),
            "корень / должен присутствовать в выдаче"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn list_disks_entries_have_matching_name_and_path() {
        // На Unix метка равна пути точки монтирования (в отличие от Windows).
        let disks = list_disks().await.unwrap();
        let root = disks.iter().find(|d| d.path == "/").unwrap();
        assert_eq!(root.name, "/");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn list_disks_root_is_mounted() {
        let disks = list_disks().await.unwrap();
        let root = disks.iter().find(|d| d.path == "/").unwrap();
        assert!(root.mounted, "корень всегда считается смонтированным");
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn mount_disk_nonexistent_device_returns_dbus_error() {
        // Устройство, которого нет в системе, не должно паниковать — ожидаемый
        // (не крашащий) сбой (см. AGENTS.md), обёрнутый в LocalFsError::Dbus.
        let result = mount_disk("/dev/does-not-exist-xyz").await;
        assert!(matches!(result, Err(LocalFsError::Dbus(_))));
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn unmount_disk_nonexistent_device_returns_dbus_error() {
        let result = unmount_disk("/dev/does-not-exist-xyz").await;
        assert!(matches!(result, Err(LocalFsError::Dbus(_))));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn list_disks_root_is_always_first() {
        // Регрессия: без стабильной сортировки порядок дисков «плавал» между
        // вызовами (/proc/mounts + обход HashMap объектов D-Bus не гарантируют
        // порядок) — корень должен быть детерминированно первым.
        let disks = list_disks().await.unwrap();
        assert_eq!(disks[0].path, "/", "корень должен быть первым в списке");
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn list_disks_filters_pseudo_fs() {
        // Реальная система всегда монтирует псевдо-ФС (proc, sysfs, …) —
        // их пути не должны попасть в выдачу селектора.
        let disks = list_disks().await.unwrap();
        for pseudo in ["/proc", "/sys", "/dev/pts", "/dev/mqueue"] {
            assert!(
                !disks.iter().any(|d| d.path == pseudo),
                "псевдо-ФС {pseudo} не должна попадать в список дисков"
            );
        }
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn list_disks_excludes_system_trees() {
        // snap-образы (squashfs), docker overlay, /boot/efi и bind-mounts в
        // системных деревьях не должны засорять селектор дисков (проверяем
        // только записи с mounted == true — уже смонтированные "/proc/mounts").
        let disks = list_disks().await.unwrap();
        for d in disks.iter().filter(|d| d.mounted) {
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
    #[tokio::test]
    async fn list_disks_has_no_duplicate_paths_among_mounted() {
        let disks = list_disks().await.unwrap();
        let mut seen = std::collections::HashSet::new();
        for d in disks.iter().filter(|d| d.mounted) {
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

    // Регрессия: `unescape_mount` ранее собирала результат посимвольно
    // (`bytes[i] as char`), трактуя каждый байт многобайтовой UTF-8
    // последовательности как отдельный Latin-1 codepoint — некодовые (не-ASCII)
    // точки монтирования превращались в «кракозябры» (см. отчёт пользователя:
    // `/media/egor/Файлопомойка` отображался как `/media/egor/Ð¤Ð°Ð¹Ð»...`,
    // а переход по такому пути падал `ошибка ввода-вывода: Нет такого файла
    // или каталога`, т.к. испорченный путь физически не существовал).
    #[cfg(target_os = "linux")]
    #[test]
    fn unescape_mount_preserves_non_ascii_utf8() {
        assert_eq!(
            unescape_mount("/media/egor/Файлопомойка"),
            "/media/egor/Файлопомойка"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unescape_mount_preserves_non_ascii_utf8_with_octal_escape() {
        // Кириллица вперемешку с восьмеричным escape пробела — оба механизма
        // должны работать одновременно, не мешая друг другу.
        assert_eq!(
            unescape_mount(r"/media/egor/Мой\040диск"),
            "/media/egor/Мой диск"
        );
    }

    // ── unmounted_candidates_from_blocks (чистая логика, без реального D-Bus) ──

    #[cfg(target_os = "linux")]
    fn block(
        device: &str,
        id_usage: &str,
        id_type: &str,
        id_label: &str,
        hint_ignore: bool,
        size: u64,
    ) -> UdisksBlockInfo {
        UdisksBlockInfo {
            device: device.to_string(),
            id_usage: id_usage.to_string(),
            id_type: id_type.to_string(),
            id_label: id_label.to_string(),
            hint_ignore,
            size_bytes: size,
        }
    }

    #[cfg(target_os = "linux")]
    fn mounted_disk(device: &str, path: &str) -> MountPoint {
        MountPoint {
            name: path.to_string(),
            path: path.to_string(),
            mounted: true,
            device: Some(device.to_string()),
        }
    }

    // ── apply_udisks_labels (регрессия: метка не должна меняться при монтировании) ──

    #[cfg(target_os = "linux")]
    #[test]
    fn apply_udisks_labels_overrides_mounted_name_with_id_label() {
        // Диск был "Файлопомойка" ДО монтирования (disk_label) — после
        // монтирования (path становится /media/egor/Файлопомойка) имя должно
        // остаться "Файлопомойка", а не стать путём монтирования.
        let mut disks = vec![mounted_disk("/dev/sdb3", "/media/egor/Файлопомойка")];
        let blocks = vec![block(
            "/dev/sdb3",
            "filesystem",
            "ntfs",
            "Файлопомойка",
            false,
            500_000_000_000,
        )];
        apply_udisks_labels(&mut disks, &blocks);
        assert_eq!(disks[0].name, "Файлопомойка");
        // Путь навигации не затрагивается — только отображаемое имя.
        assert_eq!(disks[0].path, "/media/egor/Файлопомойка");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn apply_udisks_labels_keeps_path_name_when_no_id_label_for_root() {
        // Корень "/" — особый случай: даже без метки раздела остаётся "/", а
        // НЕ синтезированной меткой (иначе точка входа поменяла бы вид на
        // «EXT4 100 ГБ» и перестала бы быть узнаваемой).
        let mut disks = vec![mounted_disk("/dev/nvme0n1p4", "/")];
        let blocks = vec![block(
            "/dev/nvme0n1p4",
            "filesystem",
            "ext4",
            "",
            false,
            100_000_000_000,
        )];
        apply_udisks_labels(&mut disks, &blocks);
        assert_eq!(disks[0].name, "/");
    }

    // Регрессия: диск БЕЗ метки раздела (`IdLabel` пуст, напр. NTFS-раздел с
    // именем только по UUID) ДО монтирования показывает синтезированную метку
    // «NTFS 540.9 ГБ» (disk_label), а ПОСЛЕ монтирования (когда unmounted
    // candidate заменяется записью из /proc/mounts) прежняя реализация НЕ
    // трогала имя вовсе (только при непустом IdLabel) — оно оставалось равным
    // пути монтирования, производному от UUID (`/media/egor/01DC4010B45B29C0`).
    #[cfg(target_os = "linux")]
    #[test]
    fn apply_udisks_labels_synthesizes_label_for_non_root_disk_without_id_label() {
        let mut disks = vec![mounted_disk(
            "/dev/nvme0n1p2",
            "/media/egor/01DC4010B45B29C0",
        )];
        let blocks = vec![block(
            "/dev/nvme0n1p2",
            "filesystem",
            "ntfs",
            "",
            false,
            580_767_449_088,
        )];
        apply_udisks_labels(&mut disks, &blocks);
        assert_eq!(disks[0].name, "NTFS 540.9 ГБ");
        assert_eq!(
            disks[0].path, "/media/egor/01DC4010B45B29C0",
            "путь навигации не затрагивается"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn apply_udisks_labels_ignores_unmounted_entries() {
        // Записи с mounted: false строятся отдельно (unmounted_candidates_from_blocks)
        // и не должны обрабатываться этой функцией.
        let mut disks = vec![MountPoint {
            name: "Games".to_string(),
            path: String::new(),
            mounted: false,
            device: Some("/dev/sda2".to_string()),
        }];
        let original = disks[0].clone();
        let blocks = vec![block(
            "/dev/sda2",
            "filesystem",
            "ntfs",
            "Другое имя",
            false,
            1_000_000_000,
        )];
        apply_udisks_labels(&mut disks, &blocks);
        assert_eq!(
            disks[0], original,
            "несмонтированная запись не должна изменяться"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn apply_udisks_labels_ignores_entries_without_device() {
        // Гарантийная запись корня (device: None) — не может быть сопоставлена
        // с блоком UDisks2, остаётся без изменений.
        let mut disks = vec![MountPoint {
            name: "/".to_string(),
            path: "/".to_string(),
            mounted: true,
            device: None,
        }];
        let blocks = vec![block(
            "/dev/sda1",
            "filesystem",
            "ext4",
            "AnyLabel",
            false,
            1_000_000_000,
        )];
        apply_udisks_labels(&mut disks, &blocks);
        assert_eq!(disks[0].name, "/");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn apply_udisks_labels_ignores_devices_without_matching_block() {
        // Устройство, для которого нет соответствующего блока UDisks2 (напр.
        // сбой D-Bus между запросами) — имя остаётся прежним.
        let mut disks = vec![mounted_disk("/dev/sdb3", "/media/egor/x")];
        let blocks: Vec<UdisksBlockInfo> = vec![];
        apply_udisks_labels(&mut disks, &blocks);
        assert_eq!(disks[0].name, "/media/egor/x");
    }

    // ── sort_disks (регрессия: список «перемешивался» между вызовами) ──

    #[cfg(target_os = "linux")]
    fn unmounted_disk(device: &str, name: &str) -> MountPoint {
        MountPoint {
            name: name.to_string(),
            path: String::new(),
            mounted: false,
            device: Some(device.to_string()),
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn sort_disks_root_always_first() {
        let mut disks = vec![
            unmounted_disk("/dev/sda2", "Games"),
            mounted_disk("/dev/sda1", "/"),
            unmounted_disk("/dev/sdb1", "Backup"),
        ];
        sort_disks(&mut disks);
        assert_eq!(disks[0].path, "/");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn sort_disks_orders_alphabetically_case_insensitive() {
        let mut disks = vec![
            unmounted_disk("/dev/sdc1", "zebra"),
            unmounted_disk("/dev/sdb1", "Apple"),
            unmounted_disk("/dev/sda1", "banana"),
        ];
        sort_disks(&mut disks);
        let names: Vec<&str> = disks.iter().map(|d| d.name.as_str()).collect();
        assert_eq!(names, vec!["Apple", "banana", "zebra"]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn sort_disks_is_deterministic_regardless_of_input_order() {
        // Один и тот же набор дисков в разном исходном порядке (имитация
        // «плавающего» порядка /proc/mounts или обхода HashMap D-Bus) должен
        // давать ОДИНАКОВЫЙ результат после сортировки.
        let mut order_a = vec![
            mounted_disk("/dev/sda1", "/"),
            unmounted_disk("/dev/sdb1", "USB"),
            unmounted_disk("/dev/sdc1", "Games"),
        ];
        let mut order_b = vec![
            unmounted_disk("/dev/sdc1", "Games"),
            unmounted_disk("/dev/sdb1", "USB"),
            mounted_disk("/dev/sda1", "/"),
        ];
        sort_disks(&mut order_a);
        sort_disks(&mut order_b);
        assert_eq!(order_a, order_b);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn sort_disks_breaks_name_ties_by_device() {
        // Два диска с одинаковым синтезированным именем (напр. без метки на
        // Windows: "Диск 1.0 ГБ") должны получать стабильный вторичный
        // порядок по device, а не оставаться в исходном (недетерминированном).
        let mut disks = vec![
            unmounted_disk("/dev/sdc1", "Диск"),
            unmounted_disk("/dev/sdb1", "Диск"),
        ];
        sort_disks(&mut disks);
        assert_eq!(disks[0].device.as_deref(), Some("/dev/sdb1"));
        assert_eq!(disks[1].device.as_deref(), Some("/dev/sdc1"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unmounted_candidates_includes_unmounted_filesystem_partition() {
        let blocks = vec![block(
            "/dev/sda2",
            "filesystem",
            "ntfs",
            "Games",
            false,
            1_000_000_000_000,
        )];
        let mounted = std::collections::HashSet::new();
        let candidates = unmounted_candidates_from_blocks(&blocks, &mounted);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].name, "Games");
        assert_eq!(candidates[0].device, Some("/dev/sda2".to_string()));
        assert!(!candidates[0].mounted);
        assert_eq!(candidates[0].path, "");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unmounted_candidates_excludes_already_mounted_devices() {
        let blocks = vec![block(
            "/dev/sda2",
            "filesystem",
            "ntfs",
            "Games",
            false,
            1_000_000_000_000,
        )];
        let mut mounted = std::collections::HashSet::new();
        mounted.insert("/dev/sda2".to_string());
        let candidates = unmounted_candidates_from_blocks(&blocks, &mounted);
        assert!(
            candidates.is_empty(),
            "уже смонтированное устройство не должно дублироваться"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unmounted_candidates_excludes_non_filesystem_partitions() {
        // Раздел без ФС (напр. MSR-раздел, IdUsage пустой) не должен появляться.
        let blocks = vec![block("/dev/sda1", "", "", "", false, 0)];
        let mounted = std::collections::HashSet::new();
        let candidates = unmounted_candidates_from_blocks(&blocks, &mounted);
        assert!(candidates.is_empty());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unmounted_candidates_excludes_hint_ignore() {
        // UDisks2 явно просит скрыть этот раздел (напр. служебный vfat на
        // внешнем диске) — HintIgnore=true исключает его, даже с ФС.
        let blocks = vec![block(
            "/dev/sdb1",
            "filesystem",
            "vfat",
            "",
            true,
            100_000_000,
        )];
        let mounted = std::collections::HashSet::new();
        let candidates = unmounted_candidates_from_blocks(&blocks, &mounted);
        assert!(candidates.is_empty());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unmounted_candidates_synthesizes_label_when_id_label_empty() {
        let blocks = vec![block(
            "/dev/nvme0n1p2",
            "filesystem",
            "ntfs",
            "",
            false,
            580_767_449_088,
        )];
        let mounted = std::collections::HashSet::new();
        let candidates = unmounted_candidates_from_blocks(&blocks, &mounted);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].name, "NTFS 540.9 ГБ");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unmounted_candidates_multiple_partitions_independent_filtering() {
        let blocks = vec![
            block(
                "/dev/sda2",
                "filesystem",
                "ntfs",
                "Games",
                false,
                1_000_000_000_000,
            ),
            block(
                "/dev/sdb3",
                "filesystem",
                "ntfs",
                "Файлопомойка",
                false,
                500_000_000_000,
            ),
            block("/dev/sda1", "", "", "", false, 0),
        ];
        let mounted = std::collections::HashSet::new();
        let candidates = unmounted_candidates_from_blocks(&blocks, &mounted);
        assert_eq!(candidates.len(), 2);
        assert!(candidates.iter().any(|c| c.name == "Games"));
        assert!(candidates.iter().any(|c| c.name == "Файлопомойка"));
    }

    // ── disk_label / human_size ──

    #[cfg(target_os = "linux")]
    #[test]
    fn disk_label_prefers_id_label() {
        let b = block(
            "/dev/sda2",
            "filesystem",
            "ntfs",
            "Games",
            false,
            1_000_000_000_000,
        );
        assert_eq!(disk_label(&b), "Games");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn disk_label_falls_back_to_type_and_size() {
        let b = block(
            "/dev/nvme0n1p2",
            "filesystem",
            "ntfs",
            "",
            false,
            1_073_741_824,
        );
        assert_eq!(disk_label(&b), "NTFS 1.0 ГБ");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn disk_label_falls_back_when_type_also_empty() {
        let b = block("/dev/sda1", "filesystem", "", "", false, 1_073_741_824);
        assert_eq!(disk_label(&b), "Диск 1.0 ГБ");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn human_size_bytes_no_decimal() {
        assert_eq!(human_size(512), "512 Б");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn human_size_gigabytes() {
        assert_eq!(human_size(1_073_741_824), "1.0 ГБ");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn human_size_zero() {
        assert_eq!(human_size(0), "0 Б");
    }

    // ── prop_str/prop_bool/prop_u64/prop_device_path ──

    #[cfg(target_os = "linux")]
    #[test]
    fn prop_helpers_extract_typed_values() {
        let mut props: std::collections::HashMap<String, zbus::zvariant::OwnedValue> =
            std::collections::HashMap::new();
        props.insert(
            "IdType".to_string(),
            zbus::zvariant::Value::from("ntfs").try_into().unwrap(),
        );
        props.insert(
            "HintIgnore".to_string(),
            zbus::zvariant::Value::from(true).try_into().unwrap(),
        );
        props.insert(
            "Size".to_string(),
            zbus::zvariant::Value::from(42_u64).try_into().unwrap(),
        );
        let mut device_bytes = b"/dev/sda2".to_vec();
        device_bytes.push(0);
        props.insert(
            "Device".to_string(),
            zbus::zvariant::Value::from(device_bytes)
                .try_into()
                .unwrap(),
        );

        assert_eq!(prop_str(&props, "IdType"), "ntfs");
        assert_eq!(prop_str(&props, "Missing"), "");
        assert!(prop_bool(&props, "HintIgnore"));
        assert!(!prop_bool(&props, "Missing"));
        assert_eq!(prop_u64(&props, "Size"), 42);
        assert_eq!(prop_u64(&props, "Missing"), 0);
        assert_eq!(prop_device_path(&props), Some("/dev/sda2".to_string()));
    }
}
