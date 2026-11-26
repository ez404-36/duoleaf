//! Проверка права на запись в директорию — для UI-гейтинга кнопок
//! удаления/переименования (см. `docs/plans/дизейбл-кнопок-удаления-переименования-по-правам.md`).
//!
//! Ключевая идея: удаление/переименование записи разрешается ядром по правам
//! **родительской директории**, а не самого файла. Все цели операции в панели
//! лежат в одной директории, поэтому проверка нужна один раз на директорию, а
//! не на каждую запись.
//!
//! Право на запись определяется через `access(2)` (`nix::unistd::access`) —
//! реальный syscall ядра, а не ручное сравнение mode/uid/gid: он учитывает
//! supplementary groups, POSIX ACL, read-only mount и прочее, чего самодельное
//! сравнение битов не даст.
//!
//! Sticky-bit (`/tmp`-подобные каталоги) `access(2)` НЕ проверяет — это
//! отдельная логика внутри `unlink()`/`rename()`. Поэтому наружу отдаются сырые
//! данные (`sticky`, `dir_uid`, `current_uid`, `is_root`), а сравнение с uid
//! конкретной записи делает frontend (`lib/writeAccess.ts`), у которого uid
//! записей уже есть в листинге — без дополнительных походов на backend.
//!
//! **Это UX-подсказка, а не граница безопасности:** реальное принуждение прав
//! остаётся за ядром при самой операции. Поэтому при недоступности данных
//! (Windows) результат — permissive (`writable: true`), чтобы вспомогательная
//! проверка не превратилась в функциональный блокер.

use std::path::Path;

use super::LocalFsError;

/// Данные для решения «можно ли удалять/переименовывать записи в директории».
///
/// Сериализуется в camelCase (`writable`/`sticky`/`dirUid`/`currentUid`/
/// `isRoot`), как прочие DTO команд.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirWriteCheck {
    /// Результат `access(dir, W_OK)`: учитывает группы, ACL, ro-mount.
    /// На не-Unix всегда `true` (деградация — не блокируем UI).
    pub writable: bool,
    /// Взведён ли sticky-бит директории (`mode & 0o1000`). При нём удалять/
    /// переименовывать чужие записи нельзя даже при `writable == true`.
    pub sticky: bool,
    /// uid владельца директории. `None` на не-Unix (деградация прав, AGENTS.md).
    pub dir_uid: Option<u32>,
    /// Эффективный uid текущего процесса. `None` на не-Unix.
    pub current_uid: Option<u32>,
    /// Является ли текущий пользователь root — обходит sticky-ограничение.
    pub is_root: bool,
}

/// Permissive-результат: «ничего не знаем — ничего не блокируем».
/// Используется на не-Unix платформах (Windows: uid/gid/mode неприменимы).
/// Зеркалится на фронтенде как `PERMISSIVE_WRITE_CHECK` в `services/fs.ts`
/// (там же — для remote-источников, где numeric uid недоступен по SFTP).
pub const PERMISSIVE_WRITE_CHECK: DirWriteCheck = DirWriteCheck {
    writable: true,
    sticky: false,
    dir_uid: None,
    current_uid: None,
    is_root: false,
};

/// Проверяет право на запись в директорию `path` (следуя по симлинкам —
/// интересует реальная директория, в которой лежат записи).
///
/// # Errors
/// [`LocalFsError::Io`] при сбое `stat` (напр. путь не существует).
#[cfg(unix)]
pub fn check_write_access(path: &Path) -> Result<DirWriteCheck, LocalFsError> {
    use std::os::unix::fs::MetadataExt;
    use std::os::unix::fs::PermissionsExt;

    // Следуем по симлинкам: права проверяются у директории-цели.
    let meta = std::fs::metadata(path)?;
    let mode = meta.permissions().mode() & 0o7777;

    // `access(2)` использует реальные uid/gid, `Uid::effective()` — эффективный.
    // В обычном (не setuid/setgid) процессе они совпадают, а Duoleaf никогда не
    // запускается с setuid-битом, поэтому расхождения быть не может. Явный
    // `faccessat(AT_EACCESS)` не используется: он недоступен на части платформ
    // (Android), а выигрыша здесь не даёт.
    let effective = nix::unistd::Uid::effective();
    let writable = nix::unistd::access(path, nix::unistd::AccessFlags::W_OK).is_ok();

    Ok(DirWriteCheck {
        writable,
        sticky: mode & 0o1000 != 0,
        dir_uid: Some(meta.uid()),
        current_uid: Some(effective.as_raw()),
        is_root: effective.is_root(),
    })
}

/// Проверка права на запись (не-Unix): детерминированная permissive-деградация.
///
/// На Windows uid/gid/mode неприменимы к локальной ФС (см. AGENTS.md), поэтому
/// кнопки удаления/переименования не гейтятся — ошибка (если она будет)
/// придёт от самой операции и покажется как предупреждение.
///
/// # Errors
/// Не возвращает ошибок (сигнатура унифицирована с Unix-веткой).
#[cfg(not(unix))]
pub fn check_write_access(_path: &Path) -> Result<DirWriteCheck, LocalFsError> {
    Ok(PERMISSIVE_WRITE_CHECK)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "duoleaf-writeaccess-{tag}-{}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
            fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            // Восстанавливаем права перед удалением: тест с `chmod 555` иначе
            // не даст удалить содержимое (сам каталог удаляется по правам его
            // родителя, но вложенные — по правам самого каталога).
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&self.path, fs::Permissions::from_mode(0o755)).ok();
            }
            fs::remove_dir_all(&self.path).ok();
        }
    }

    #[test]
    fn permissive_constant_is_non_blocking() {
        // Явное сравнение со всей ожидаемой структурой (а не по полю): не даёт
        // случайно ослабить константу и не спотыкается о clippy
        // `assertions_on_constants`.
        assert_eq!(
            PERMISSIVE_WRITE_CHECK,
            DirWriteCheck {
                writable: true,
                sticky: false,
                dir_uid: None,
                current_uid: None,
                is_root: false,
            }
        );
    }

    #[test]
    fn serializes_to_camel_case_keys() {
        // Граница Rust↔TS: имена полей должны быть ровно такими, какие ждёт
        // type guard `isDirWriteCheck` в `src/services/fs.ts`.
        let check = DirWriteCheck {
            writable: true,
            sticky: true,
            dir_uid: Some(1000),
            current_uid: Some(1001),
            is_root: false,
        };
        let json = serde_json::to_value(check).unwrap();
        assert_eq!(json["writable"], serde_json::json!(true));
        assert_eq!(json["sticky"], serde_json::json!(true));
        assert_eq!(json["dirUid"], serde_json::json!(1000));
        assert_eq!(json["currentUid"], serde_json::json!(1001));
        assert_eq!(json["isRoot"], serde_json::json!(false));
        let obj = json.as_object().unwrap();
        assert_eq!(obj.len(), 5, "лишних/переименованных полей быть не должно");
        // snake_case-имена не должны просочиться.
        assert!(!obj.contains_key("dir_uid"));
        assert!(!obj.contains_key("current_uid"));
        assert!(!obj.contains_key("is_root"));
    }

    #[test]
    fn null_uids_serialize_as_json_null() {
        // Windows-деградация: TS-тип ждёт `number | null`, не отсутствие ключа.
        let json = serde_json::to_value(PERMISSIVE_WRITE_CHECK).unwrap();
        assert_eq!(json["dirUid"], serde_json::Value::Null);
        assert_eq!(json["currentUid"], serde_json::Value::Null);
    }

    #[test]
    fn writable_dir_is_writable() {
        let td = TempDir::new("writable");
        let check = check_write_access(&td.path).unwrap();
        assert!(
            check.writable,
            "свежесозданный каталог должен быть доступен на запись"
        );
    }

    #[test]
    fn missing_path_errors() {
        // Реальный сбой не должен маскироваться в permissive-результат:
        // вызывающий (services/fs.ts → useDirWriteCheck) сам решает
        // деградировать, но обязан отличать «нет данных» от «нет пути».
        let missing = std::env::temp_dir().join("duoleaf-write-access-missing-xyz-123");
        assert!(matches!(
            check_write_access(&missing),
            Err(LocalFsError::Io(_))
        ));
    }

    #[cfg(unix)]
    #[test]
    fn reports_dir_uid_and_current_uid() {
        use std::os::unix::fs::MetadataExt;
        let td = TempDir::new("uids");
        let check = check_write_access(&td.path).unwrap();
        let meta = fs::metadata(&td.path).unwrap();
        assert_eq!(check.dir_uid, Some(meta.uid()));
        assert_eq!(
            check.current_uid,
            Some(nix::unistd::Uid::effective().as_raw())
        );
        assert_eq!(check.is_root, nix::unistd::Uid::effective().is_root());
    }

    #[cfg(unix)]
    #[test]
    fn non_sticky_dir_reports_sticky_false() {
        let td = TempDir::new("nonsticky");
        assert!(!check_write_access(&td.path).unwrap().sticky);
    }

    #[cfg(unix)]
    #[test]
    fn sticky_dir_is_detected() {
        use std::os::unix::fs::PermissionsExt;
        let td = TempDir::new("sticky");
        fs::set_permissions(&td.path, fs::Permissions::from_mode(0o1777)).unwrap();
        let check = check_write_access(&td.path).unwrap();
        assert!(check.sticky, "chmod 1777 должен дать sticky == true");
        assert!(check.writable);
        assert!(check.dir_uid.is_some());
        assert!(check.current_uid.is_some());
    }

    #[cfg(unix)]
    #[test]
    fn read_only_dir_is_not_writable() {
        use std::os::unix::fs::PermissionsExt;
        let td = TempDir::new("readonly");
        fs::set_permissions(&td.path, fs::Permissions::from_mode(0o555)).unwrap();
        let check = check_write_access(&td.path).unwrap();

        if nix::unistd::Uid::effective().is_root() {
            // Под root `access(W_OK)` успешен даже при `chmod 555` — ядро
            // обходит permission bits (CAP_DAC_OVERRIDE). Это не провал
            // проверки, а корректное поведение ОС: гейтинг для root и должен
            // быть permissive. Проверяем именно это, а не «молча пропускаем».
            assert!(
                check.writable,
                "root обходит permission bits — каталог должен считаться доступным"
            );
            assert!(check.is_root);
        } else {
            assert!(!check.writable, "chmod 555 должен дать writable == false");
            assert!(!check.is_root);
        }
    }

    #[cfg(unix)]
    #[test]
    fn follows_symlink_to_real_dir() {
        use std::os::unix::fs::symlink;
        use std::os::unix::fs::MetadataExt;
        let td = TempDir::new("symlink");
        let real = td.path.join("real");
        fs::create_dir(&real).unwrap();
        let link = td.path.join("link");
        symlink(&real, &link).unwrap();

        let via_link = check_write_access(&link).unwrap();
        let via_real = check_write_access(&real).unwrap();
        assert_eq!(via_link, via_real);
        assert_eq!(via_link.dir_uid, Some(fs::metadata(&real).unwrap().uid()));
    }

    #[cfg(unix)]
    #[test]
    fn dangling_symlink_errors() {
        use std::os::unix::fs::symlink;
        let td = TempDir::new("dangling");
        let link = td.path.join("link");
        symlink(td.path.join("nope"), &link).unwrap();
        assert!(matches!(
            check_write_access(&link),
            Err(LocalFsError::Io(_))
        ));
    }

    #[cfg(not(unix))]
    #[test]
    fn non_unix_is_always_permissive() {
        let td = TempDir::new("nonunix");
        assert_eq!(
            check_write_access(&td.path).unwrap(),
            PERMISSIVE_WRITE_CHECK
        );
        // Даже для несуществующего пути результат детерминирован (ФС не
        // опрашивается) — UI не блокируется на ровном месте.
        let missing = std::env::temp_dir().join("duoleaf-write-access-nonunix-missing");
        assert_eq!(
            check_write_access(&missing).unwrap(),
            PERMISSIVE_WRITE_CHECK
        );
    }
}
