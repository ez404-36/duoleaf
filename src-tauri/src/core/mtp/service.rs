//! Файловые операции над MTP по пользовательским путям.
//!
//! Слой резолвит `/DCIM/Camera` через листинг PTP-объектов и всегда удерживает
//! сериализующий lock конкретного устройства: MTP-протокол не рассчитан на
//! произвольный параллелизм команд к одному соединению.

use std::sync::Arc;

use mtp_rs::ptp::ObjectHandle;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio_util::sync::CancellationToken;

use crate::core::disk_usage::DiskUsage;
use crate::core::fs_error::CommandError;
use crate::core::sftp_native::entry::{FileEntry, FileKind};
use crate::core::viewer::{self, ViewContent, DEFAULT_VIEW_LIMIT};

use super::{
    join_mtp_path, parse_mtp_path, DeviceKey, DirWriteCheck, MtpDeviceListing, MtpError, MtpObject,
    MtpPool, MtpProgressCallback,
};

/// Файловый сервис MTP.
#[derive(Debug)]
pub struct MtpService {
    pool: Arc<MtpPool>,
}

impl MtpService {
    /// Создаёт сервис над пулом.
    #[must_use]
    pub fn new(pool: Arc<MtpPool>) -> Self {
        Self { pool }
    }

    /// Пул подключений (для «Извлечь» и перечисления устройств).
    #[must_use]
    pub fn pool(&self) -> Arc<MtpPool> {
        Arc::clone(&self.pool)
    }

    /// Перечисляет доступные телефоны и их хранилища.
    ///
    /// Недоступные устройства (заняты другим процессом) возвращаются внутри
    /// листинга с кодом причины — см. [`MtpPool::list_devices`].
    ///
    /// # Errors
    /// Возвращает ошибку, если USB-дискавери или кратковременное открытие не удалось.
    pub async fn list_devices(&self) -> Result<MtpDeviceListing, CommandError> {
        self.pool.list_devices().await.map_err(CommandError::from)
    }

    /// Листинг директории.
    ///
    /// # Errors
    /// [`CommandError`] для устройства/хранилища/пути.
    pub async fn list(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
    ) -> Result<Vec<FileEntry>, CommandError> {
        self.with_device(device_id, |device| async move {
            let listing_device = Arc::clone(&device);
            let parent = resolve(listing_device, storage_id, path).await?;
            let objects = device.list_children(storage_id, parent).await?;
            let mut entries: Vec<_> = objects.iter().map(MtpObject::to_entry).collect();
            sort_entries(&mut entries);
            Ok(entries)
        })
        .await
    }

    /// Число записей в директории.
    ///
    /// # Errors
    /// Аналогично [`MtpService::list`].
    pub async fn count_entries(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
    ) -> Result<u64, CommandError> {
        let entries = self.list(device_id, storage_id, path).await?;
        Ok(u64::try_from(entries.len()).unwrap_or(u64::MAX))
    }

    /// Свободное/общее место хранилища.
    ///
    /// # Errors
    /// Возвращает ошибку, если устройство/хранилище недоступны.
    pub async fn disk_usage(
        &self,
        device_id: &str,
        storage_id: u32,
    ) -> Result<DiskUsage, CommandError> {
        let storage = self.storage(device_id, storage_id).await?;
        Ok(DiskUsage {
            free_bytes: storage.free_bytes,
            total_bytes: storage.capacity_bytes,
        })
    }

    /// Создаёт директорию.
    ///
    /// # Errors
    /// `AlreadyExists`, если имя занято; остальные ошибки транспорта/пути.
    pub async fn mkdir(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
    ) -> Result<(), CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let absent_device = Arc::clone(&device);
            ensure_absent(absent_device, storage_id, parent, &name).await?;
            device
                .create_folder(storage_id, parent, &name)
                .await
                .map_err(CommandError::from)?;
            Ok(())
        })
        .await
    }

    /// Переименовывает файл/папку внутри одного хранилища.
    ///
    /// # Errors
    /// `AlreadyExists`, если целевое имя занято; `NotFound`, если источник отсутствует.
    pub async fn rename(
        &self,
        device_id: &str,
        storage_id: u32,
        from: &str,
        to: &str,
    ) -> Result<(), CommandError> {
        let (parent_path, old_name) = split_parent(from)?;
        let (new_parent_path, new_name) = split_parent(to)?;
        if parent_path != new_parent_path {
            return Err(CommandError::other(
                "MTP rename поддерживается только внутри одной папки",
            ));
        }
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let child_device = Arc::clone(&device);
            let object = find_child(child_device, storage_id, parent, &old_name)
                .await?
                .ok_or_else(|| not_found(&old_name))?;
            if old_name != new_name {
                let absent_device = Arc::clone(&device);
                ensure_absent(absent_device, storage_id, parent, &new_name).await?;
                device
                    .rename(storage_id, object.handle, &new_name)
                    .await
                    .map_err(CommandError::from)?;
            }
            Ok(())
        })
        .await
    }

    /// Удаляет файл или рекурсивно папку (MTP не удаляет непустые папки).
    ///
    /// # Errors
    /// `NotFound`, если путь отсутствует; ошибки транспорта при удалении.
    pub async fn delete(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
    ) -> Result<(), CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let child_device = Arc::clone(&device);
            let object = find_child(child_device, storage_id, parent, &name)
                .await?
                .ok_or_else(|| not_found(&name))?;
            delete_recursive(
                device,
                storage_id,
                object.handle,
                object.kind == FileKind::Directory,
            )
            .await
            .map_err(CommandError::from)
        })
        .await
    }

    /// Читает файл для F3 с лимитом размера и классификацией содержимого.
    ///
    /// # Errors
    /// `TooLarge` выражается через [`ViewContent::TooLarge`], а не ошибкой.
    pub async fn view(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
    ) -> Result<ViewContent, CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let child_device = Arc::clone(&device);
            let object = find_child(child_device, storage_id, parent, &name)
                .await?
                .ok_or_else(|| not_found(&name))?;
            if object.kind == FileKind::Directory {
                return Err(CommandError::other("MTP-путь является директорией"));
            }
            if object.size > DEFAULT_VIEW_LIMIT {
                return Ok(ViewContent::TooLarge {
                    size: object.size,
                    limit: DEFAULT_VIEW_LIMIT,
                });
            }
            let contents = device
                .download(storage_id, object.handle)
                .await
                .map_err(CommandError::from)?;
            Ok(viewer::classify(
                &name,
                &contents,
                contents.len() as u64,
                DEFAULT_VIEW_LIMIT,
            ))
        })
        .await
    }

    /// Читает файл целиком для транзитного копирования.
    ///
    /// # Errors
    /// `NotFound` для отсутствующего файла/папки; ошибки транспорта.
    pub async fn download_file(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
    ) -> Result<Vec<u8>, CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let child_device = Arc::clone(&device);
            let object = find_child(child_device, storage_id, parent, &name)
                .await?
                .ok_or_else(|| not_found(&name))?;
            if object.kind == FileKind::Directory {
                return Err(CommandError::other("MTP-путь является директорией"));
            }
            device
                .download(storage_id, object.handle)
                .await
                .map_err(CommandError::from)
        })
        .await
    }

    /// Стримингово читает файл телефона в writer.
    ///
    /// # Errors
    /// `NotFound` для отсутствующего файла; ошибки транспорта, записи или отмены.
    pub async fn download_file_to(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
        writer: &mut (dyn AsyncWrite + Unpin + Send),
        cancel: &CancellationToken,
        on_progress: MtpProgressCallback<'_>,
    ) -> Result<u64, CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let child_device = Arc::clone(&device);
            let object = find_child(child_device, storage_id, parent, &name)
                .await?
                .ok_or_else(|| not_found(&name))?;
            if object.kind == FileKind::Directory {
                return Err(CommandError::other("MTP-путь является директорией"));
            }
            device
                .download_to(storage_id, object.handle, writer, cancel, on_progress)
                .await
                .map_err(CommandError::from)
        })
        .await
    }

    /// Загружает файл в путь MTP-хранилища.
    ///
    /// # Errors
    /// `AlreadyExists`, если цель занята; ошибки транспорта/пути.
    pub async fn upload_file(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
        contents: Vec<u8>,
    ) -> Result<(), CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let absent_device = Arc::clone(&device);
            ensure_absent(absent_device, storage_id, parent, &name).await?;
            device
                .upload(storage_id, parent, &name, contents)
                .await
                .map_err(CommandError::from)?;
            Ok(())
        })
        .await
    }

    /// Стримингово загружает reader в новый файл телефона.
    ///
    /// # Errors
    /// `AlreadyExists`, если цель занята; ошибки транспорта/чтения/отмены.
    #[allow(clippy::too_many_arguments)]
    pub async fn upload_file_from(
        &self,
        device_id: &str,
        storage_id: u32,
        path: &str,
        total_size: u64,
        reader: &mut (dyn AsyncRead + Unpin + Send),
        cancel: &CancellationToken,
        on_progress: MtpProgressCallback<'_>,
    ) -> Result<(), CommandError> {
        let (parent_path, name) = split_parent(path)?;
        self.with_device(device_id, |device| async move {
            let resolve_device = Arc::clone(&device);
            let parent = resolve(resolve_device, storage_id, &parent_path).await?;
            let absent_device = Arc::clone(&device);
            ensure_absent(absent_device, storage_id, parent, &name).await?;
            device
                .upload_from(
                    storage_id,
                    parent,
                    &name,
                    total_size,
                    reader,
                    cancel,
                    on_progress,
                )
                .await
                .map_err(CommandError::from)?;
            Ok(())
        })
        .await
    }

    /// UX-гейтинг записи: MTP не имеет POSIX-прав, есть только read-only хранилище.
    ///
    /// # Errors
    /// Если хранилище/устройство недоступны.
    pub async fn check_write_access(
        &self,
        device_id: &str,
        storage_id: u32,
    ) -> Result<DirWriteCheck, CommandError> {
        let storage = self.storage(device_id, storage_id).await?;
        Ok(DirWriteCheck {
            writable: !storage.read_only,
            sticky: false,
            dir_uid: None,
            current_uid: None,
            is_root: false,
        })
    }

    /// Закрывает соединение в пуле.
    pub async fn disconnect(&self, device_id: &str) -> bool {
        if let Some(key) = self.pool.find_key(device_id).await {
            return self.pool.disconnect(&key).await;
        }
        false
    }

    async fn storage(
        &self,
        device_id: &str,
        storage_id: u32,
    ) -> Result<super::MtpStorageRef, CommandError> {
        self.with_device(device_id, |device| async move {
            device
                .storages()
                .await?
                .into_iter()
                .find(|storage| storage.id == storage_id)
                .ok_or_else(|| not_found(&storage_id.to_string()))
        })
        .await
    }

    async fn with_device<T, F, Future>(
        &self,
        device_id: &str,
        operation: F,
    ) -> Result<T, CommandError>
    where
        F: FnOnce(Arc<dyn super::MtpDeviceOps>) -> Future,
        Future: std::future::Future<Output = Result<T, CommandError>>,
    {
        let key = self.device_key(device_id).await?;
        let pooled = self.pool.get(&key).await.map_err(CommandError::from)?;
        let guard = pooled.operations.lock().await;
        let result = operation(pooled.device).await;
        drop(guard);
        if let Err(error) = &result {
            if command_is_device_gone(error) {
                self.pool.disconnect(&key).await;
            }
        }
        result
    }

    async fn device_key(&self, device_id: &str) -> Result<DeviceKey, CommandError> {
        self.pool
            .find_key(device_id)
            .await
            .ok_or_else(|| not_found("MTP device"))
    }
}

fn sort_entries(entries: &mut [FileEntry]) {
    entries.sort_by(|left, right| {
        right
            .is_dir()
            .cmp(&left.is_dir())
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
}

async fn resolve(
    device: Arc<dyn super::MtpDeviceOps>,
    storage_id: u32,
    path: &str,
) -> Result<ObjectHandle, CommandError> {
    let mut parent = ObjectHandle::ROOT;
    for component in parse_mtp_path(path).map_err(CommandError::from)? {
        let object = find_child(Arc::clone(&device), storage_id, parent, &component)
            .await?
            .ok_or_else(|| not_found(&component))?;
        parent = object.handle;
    }
    Ok(parent)
}

async fn find_child(
    device: Arc<dyn super::MtpDeviceOps>,
    storage_id: u32,
    parent: ObjectHandle,
    name: &str,
) -> Result<Option<MtpObject>, CommandError> {
    let children = device
        .list_children(storage_id, parent)
        .await
        .map_err(CommandError::from)?;
    Ok(children.into_iter().find(|object| object.name == name))
}

async fn ensure_absent(
    device: Arc<dyn super::MtpDeviceOps>,
    storage_id: u32,
    parent: ObjectHandle,
    name: &str,
) -> Result<(), CommandError> {
    if find_child(device, storage_id, parent, name)
        .await?
        .is_some()
    {
        return Err(CommandError::new(
            crate::core::fs_error::FsErrorCode::AlreadyExists,
            format!("MTP object already exists: {name}"),
        ));
    }
    Ok(())
}

async fn delete_recursive(
    device: Arc<dyn super::MtpDeviceOps>,
    storage_id: u32,
    handle: ObjectHandle,
    is_dir: bool,
) -> Result<(), MtpError> {
    if is_dir {
        let children = device.list_children(storage_id, handle).await?;
        for child in children {
            Box::pin(delete_recursive(
                Arc::clone(&device),
                storage_id,
                child.handle,
                child.kind == FileKind::Directory,
            ))
            .await?;
        }
    }
    device.delete(storage_id, handle).await
}

fn split_parent(path: &str) -> Result<(String, String), CommandError> {
    let components = parse_mtp_path(path).map_err(CommandError::from)?;
    let (name, parent) = components
        .split_last()
        .ok_or_else(|| CommandError::other("для операции нужен путь внутри хранилища"))?;
    Ok((join_mtp_path(parent, ""), name.clone()))
}

fn command_is_device_gone(error: &CommandError) -> bool {
    matches!(
        error.code,
        crate::core::fs_error::FsErrorCode::MtpDeviceGone
    )
}

fn not_found(name: &str) -> CommandError {
    CommandError::new(
        crate::core::fs_error::FsErrorCode::NotFound,
        format!("MTP path not found: {name}"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::fs_error::FsErrorCode;
    use mtp_rs::transport::virtual_device::config::{VirtualDeviceConfig, VirtualStorageConfig};
    use mtp_rs::transport::virtual_device::registry::{
        register_virtual_device, unregister_virtual_device,
    };
    use std::path::PathBuf;

    struct TestDevice {
        _backing: tempfile::TempDir,
        location_id: u64,
    }

    impl TestDevice {
        fn new() -> Self {
            let path = tempfile::tempdir().expect("temp backing dir");
            std::fs::write(path.path().join("note.txt"), b"hello").unwrap();
            std::fs::create_dir(path.path().join("Music")).unwrap();
            let config = VirtualDeviceConfig {
                manufacturer: "Test Labs".into(),
                model: format!("Virtual Phone {}", std::process::id()),
                serial: format!(
                    "duoleaf-test-{}-{rand}",
                    std::process::id(),
                    rand = uuid::Uuid::new_v4()
                ),
                storages: vec![VirtualStorageConfig {
                    description: "Internal".into(),
                    capacity: 1 << 30,
                    backing_dir: PathBuf::from(path.path()),
                    read_only: false,
                }],
                supports_rename: true,
                event_poll_interval: std::time::Duration::ZERO,
                watch_backing_dirs: false,
            };
            let info = register_virtual_device(&config);
            Self {
                _backing: path,
                location_id: info.location_id,
            }
        }
    }

    impl Drop for TestDevice {
        fn drop(&mut self) {
            unregister_virtual_device(self.location_id);
        }
    }

    #[tokio::test]
    async fn virtual_device_supports_file_operations() {
        let _device = TestDevice::new();
        let service = MtpService::new(Arc::new(MtpPool::new()));

        let listing = service.list_devices().await.unwrap();
        // Выбираем именно виртуальное устройство: на машине с подключённым
        // реальным телефоном он тоже попадёт в devices, и тест не должен
        // выполнять файловые операции на настоящем железе пользователя.
        let device_ref = listing
            .devices
            .iter()
            .find(|device_ref| {
                device_ref
                    .model
                    .as_deref()
                    .is_some_and(|model| model.starts_with("Virtual Phone "))
            })
            .unwrap();
        let device_id = device_ref.id.clone();
        let storage_id = device_ref.storages[0].id;
        assert!(device_id.starts_with("mtp-"));

        let root = service.list(&device_id, storage_id, "/").await.unwrap();
        assert!(root.iter().any(|entry| entry.name == "note.txt"));
        assert!(root.iter().any(|entry| entry.name == "Music"));

        service
            .mkdir(&device_id, storage_id, "/New Folder")
            .await
            .unwrap();
        service
            .delete(&device_id, storage_id, "/New Folder")
            .await
            .unwrap();
        service
            .mkdir(&device_id, storage_id, "/New Folder")
            .await
            .unwrap();
        service
            .rename(&device_id, storage_id, "/New Folder", "/Renamed")
            .await
            .unwrap();
        let root = service.list(&device_id, storage_id, "/").await.unwrap();
        assert!(!root.iter().any(|entry| entry.name == "New Folder"));
        assert!(root.iter().any(|entry| entry.name == "Renamed"));

        let view = service
            .view(&device_id, storage_id, "/note.txt")
            .await
            .unwrap();
        assert_eq!(
            view,
            ViewContent::Text {
                text: "hello".into()
            }
        );

        service
            .upload_file(&device_id, storage_id, "/Uploaded.txt", b"upload".to_vec())
            .await
            .unwrap();
        let uploaded = service
            .download_file(&device_id, storage_id, "/Uploaded.txt")
            .await
            .unwrap();
        assert_eq!(uploaded, b"upload");
        service
            .delete(&device_id, storage_id, "/Uploaded.txt")
            .await
            .unwrap();

        service
            .delete(&device_id, storage_id, "/Renamed")
            .await
            .unwrap();
        service
            .delete(&device_id, storage_id, "/note.txt")
            .await
            .unwrap();

        let error = service
            .list(&device_id, storage_id, "/missing")
            .await
            .unwrap_err();
        assert_eq!(error.code, FsErrorCode::NotFound);

        let error = service
            .list(&device_id, storage_id, "relative")
            .await
            .unwrap_err();
        assert_eq!(error.code, FsErrorCode::InvalidPath);

        let error = service.list("missing-device", 1, "/").await.unwrap_err();
        assert_eq!(error.code, FsErrorCode::NotFound);

        let check = service
            .check_write_access(&device_id, storage_id)
            .await
            .unwrap();
        assert!(check.writable);
        assert_eq!(check.dir_uid, None);

        let usage = service.disk_usage(&device_id, storage_id).await.unwrap();
        assert_eq!(usage.total_bytes, 1 << 30);
    }
}
