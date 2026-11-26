//! MTP-транспорт для телефонов, подключённых по USB.
//!
//! Внешняя библиотека изолирована за trait [`MtpDeviceOps`]: команды и пул
//! работают только с доменными DTO. Это позволяет тестировать основную
//! логику на виртуальном MTP-устройстве и подменных транспортах, а также
//! обновлять `mtp-rs` без изменений в остальном коде.

use std::collections::HashMap;
use std::fmt;
use std::ops::ControlFlow;
use std::sync::Arc;

use async_trait::async_trait;
use futures::stream;
use mtp_rs::mtp::MtpDevice as NativeMtpDevice;
use mtp_rs::mtp::DEFAULT_CANCEL_TIMEOUT;
use mtp_rs::ptp::{ObjectHandle, ObjectInfo, StorageId};
use mtp_rs::Error as NativeMtpError;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt};
use tokio::sync::Mutex;
use tokio_util::io::ReaderStream;
use tokio_util::sync::CancellationToken;

use crate::core::fs_error::{CommandError, FsErrorCode, FsErrorKind};
use crate::core::sftp_native::entry::{FileEntry, FileKind};

pub mod service;

pub use crate::core::local_fs::write_access::DirWriteCheck;
pub use service::MtpService;

/// Callback прогресса MTP-передачи (`transferred, total`).
pub type MtpProgressCallback<'a> = &'a mut (dyn FnMut(u64, Option<u64>) + Send);

/// Стабильный ключ физического устройства.
///
/// Серийный номер не хранится открыто и не попадает в `Debug`: это
/// пользовательский идентификатор, поэтому в [`DeviceKey`] оставляется
/// только хеш. Fallback для устройств без серийника — USB-location.
#[derive(Clone, Eq)]
pub struct DeviceKey {
    id: String,
    serial: Option<String>,
    location_id: u64,
}

impl PartialEq for DeviceKey {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}

impl std::hash::Hash for DeviceKey {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        self.id.hash(state);
    }
}

impl DeviceKey {
    /// Строит ключ из данных USB-описателя.
    #[must_use]
    pub fn new(serial: Option<&str>, vendor_id: u16, product_id: u16, location_id: u64) -> Self {
        let id = match serial {
            Some(serial) => {
                let mut hasher = Sha256::new();
                hasher.update(serial.as_bytes());
                hasher.update([0]);
                hasher.update(vendor_id.to_le_bytes());
                hasher.update(product_id.to_le_bytes());
                let digest = hasher.finalize();
                format!("mtp-{}", hex_prefix(&digest, 24))
            }
            None => format!("mtp-location-{location_id:016x}"),
        };
        Self {
            id,
            serial: serial.map(str::to_owned),
            location_id,
        }
    }

    /// Непрозрачный идентификатор для frontend и пула сессий.
    #[must_use]
    pub fn id(&self) -> &str {
        &self.id
    }
}

impl fmt::Debug for DeviceKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DeviceKey")
            .field("id", &self.id)
            .field("has_serial", &self.serial.is_some())
            .field("location_id", &self.location_id)
            .finish()
    }
}

fn hex_prefix(bytes: &[u8], len: usize) -> String {
    bytes
        .iter()
        .take(len)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Устройство в выдаче `mtp_list_devices`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MtpDeviceRef {
    pub id: String,
    #[serde(skip)]
    pub key: DeviceKey,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub storages: Vec<MtpStorageRef>,
}

/// Хранилище телефона (внутренняя память или карта памяти).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MtpStorageRef {
    pub id: u32,
    pub label: String,
    pub capacity_bytes: u64,
    pub free_bytes: u64,
    pub read_only: bool,
}

/// Телефон, видимый по USB, но недоступный Duoleaf — напр. захваченный другим
/// процессом (gvfs/Nautilus на Linux, ptpcamerad на macOS). MTP — протокол с
/// одним инициатором: пока файл-менеджер ОС держит сессию, открыть устройство
/// второй раз нельзя; пользователь должен видеть причину, а не пустоту.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InaccessibleMtpDevice {
    /// Непрозрачный идентификатор (как у [`MtpDeviceRef`] — ключ известен ещё
    /// до открытия, из USB-описателя).
    pub id: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    /// Машинночитаемый код для i18n (`mtpExclusiveAccess`, `mtpDeviceGone`…).
    pub code: FsErrorCode,
    /// Технический текст — для кода `other` и диагностики.
    pub message: String,
}

/// Результат перечисления телефонов: доступные устройства плюс недоступные
/// с причиной. Занятый другим процессом телефон не должен ронять весь список
/// (в т.ч. из-за него падали тесты на машинах с подключённым телефоном).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MtpDeviceListing {
    pub devices: Vec<MtpDeviceRef>,
    pub inaccessible: Vec<InaccessibleMtpDevice>,
}

/// Идентификация открытого устройства для trait-абстракции.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MtpIdentity {
    pub manufacturer: Option<String>,
    pub model: Option<String>,
}

/// Объект MTP с протокольным handle (внутренний DTO транспорта).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MtpObject {
    pub handle: ObjectHandle,
    pub name: String,
    pub kind: FileKind,
    pub size: u64,
    pub mtime: Option<u32>,
}

/// Ошибка MTP-подсистемы.
#[derive(Debug)]
pub enum MtpError {
    /// Ошибка транспорта/протокола `mtp-rs`.
    Device(NativeMtpError),
    /// Некорректный пользовательский путь или имя.
    InvalidPath(&'static str),
}

impl fmt::Display for MtpError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Device(error) => write!(f, "ошибка MTP: {error}"),
            Self::InvalidPath(message) => write!(f, "некорректный MTP-путь: {message}"),
        }
    }
}

impl std::error::Error for MtpError {}

impl From<NativeMtpError> for MtpError {
    fn from(value: NativeMtpError) -> Self {
        Self::Device(value)
    }
}

impl FsErrorKind for MtpError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            Self::InvalidPath(_) => FsErrorCode::InvalidPath,
            Self::Device(error) => error_code(error),
        }
    }
}

/// Маппинг транспортной ошибки в машинночитаемый код UI.
#[must_use]
pub fn error_code(error: &NativeMtpError) -> FsErrorCode {
    if error.is_exclusive_access() {
        return FsErrorCode::MtpExclusiveAccess;
    }
    match error {
        NativeMtpError::NoDevice
        | NativeMtpError::Disconnected
        | NativeMtpError::SessionNotOpen => FsErrorCode::MtpDeviceGone,
        NativeMtpError::Protocol { code, .. } => match code {
            mtp_rs::ptp::ResponseCode::DeviceBusy => FsErrorCode::MtpDeviceBusy,
            mtp_rs::ptp::ResponseCode::AccessDenied
            | mtp_rs::ptp::ResponseCode::ObjectWriteProtected
            | mtp_rs::ptp::ResponseCode::StoreReadOnly => FsErrorCode::PermissionDenied,
            mtp_rs::ptp::ResponseCode::InvalidObjectHandle
            | mtp_rs::ptp::ResponseCode::InvalidStorageId
            | mtp_rs::ptp::ResponseCode::InvalidParentObject => FsErrorCode::NotFound,
            mtp_rs::ptp::ResponseCode::StoreFull => FsErrorCode::InsufficientStorage,
            _ => FsErrorCode::Other,
        },
        NativeMtpError::Cancelled => FsErrorCode::Other,
        NativeMtpError::InvalidData { .. } => FsErrorCode::Other,
        NativeMtpError::Io(io_error) => FsErrorCode::from_io(io_error),
        NativeMtpError::Timeout => FsErrorCode::Other,
        // nusb на Linux для занятого интерфейса отдаёт «interface is busy
        // (errno 16)» — под эвристику `is_exclusive_access()` библиотеки
        // («device or resource busy») это не попадает, поэтому классифицируем
        // самостоятельно: занятый интерфейс = захват другим процессом.
        NativeMtpError::Usb(io_error) => usb_error_code(&io_error.to_string()),
    }
}

/// Классифицирует текст USB-ошибки: занятый/чужой интерфейс — эксклюзивный
/// доступ другого процесса, остальное — неспецифичный сбой транспорта.
#[must_use]
pub fn usb_error_code(message: &str) -> FsErrorCode {
    let lower = message.to_lowercase();
    if lower.contains("busy") || lower.contains("access denied") || lower.contains("exclusive") {
        FsErrorCode::MtpExclusiveAccess
    } else {
        FsErrorCode::Other
    }
}

/// Строит запись о недоступном устройстве из USB-описателя и ошибки открытия.
fn inaccessible_device(device: RawMtpDevice, error: &MtpError) -> InaccessibleMtpDevice {
    let code = match error {
        MtpError::Device(native) => error_code(native),
        MtpError::InvalidPath(_) => FsErrorCode::InvalidPath,
    };
    InaccessibleMtpDevice {
        id: device.key.id().to_owned(),
        manufacturer: device.manufacturer,
        model: device.model,
        code,
        message: error.to_string(),
    }
}

/// Абстракция открытого MTP-устройства (по образцу `SftpClient`).
#[async_trait]
pub trait MtpDeviceOps: Send + Sync {
    /// Статичное имя устройства из описателя PTP.
    fn identity(&self) -> MtpIdentity;

    /// Перечисляет хранилища устройства.
    async fn storages(&self) -> Result<Vec<MtpStorageRef>, MtpError>;

    /// Возвращает непосредственные потомки `parent`.
    async fn list_children(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
    ) -> Result<Vec<MtpObject>, MtpError>;

    /// Создаёт папку в `parent`.
    async fn create_folder(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
        name: &str,
    ) -> Result<ObjectHandle, MtpError>;

    /// Удаляет объект (папка должна быть уже пустой).
    async fn delete(&self, storage_id: u32, handle: ObjectHandle) -> Result<(), MtpError>;

    /// Перемещает объект в другую папку того же устройства.
    async fn move_object(
        &self,
        storage_id: u32,
        handle: ObjectHandle,
        new_parent: ObjectHandle,
    ) -> Result<(), MtpError>;

    /// Переименовывает объект средствами PTP.
    async fn rename(
        &self,
        storage_id: u32,
        handle: ObjectHandle,
        new_name: &str,
    ) -> Result<(), MtpError>;

    /// Читает содержимое файла.
    async fn download(&self, storage_id: u32, handle: ObjectHandle) -> Result<Vec<u8>, MtpError>;

    /// Стримингово читает файл в writer с прогрессом и кооперативной отменой.
    async fn download_to(
        &self,
        storage_id: u32,
        handle: ObjectHandle,
        writer: &mut (dyn AsyncWrite + Unpin + Send),
        cancel: &CancellationToken,
        on_progress: MtpProgressCallback<'_>,
    ) -> Result<u64, MtpError>;

    /// Загружает файл в `parent`; возвращает протокольный handle.
    async fn upload(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
        name: &str,
        contents: Vec<u8>,
    ) -> Result<ObjectHandle, MtpError>;

    /// Стримингово загружает данные из reader в новый объект MTP.
    #[allow(clippy::too_many_arguments)]
    async fn upload_from(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
        name: &str,
        total_size: u64,
        reader: &mut (dyn AsyncRead + Unpin + Send),
        cancel: &CancellationToken,
        on_progress: MtpProgressCallback<'_>,
    ) -> Result<ObjectHandle, MtpError>;
}

#[async_trait]
impl MtpDeviceOps for NativeMtpDevice {
    fn identity(&self) -> MtpIdentity {
        let info = self.device_info();
        MtpIdentity {
            manufacturer: non_empty(info.manufacturer.clone()),
            model: non_empty(info.model.clone()),
        }
    }

    async fn storages(&self) -> Result<Vec<MtpStorageRef>, MtpError> {
        self.storages()
            .await?
            .iter()
            .map(|storage| Ok(MtpStorageRef::from_native(storage.id().0, storage.info())))
            .collect()
    }

    async fn list_children(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
    ) -> Result<Vec<MtpObject>, MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        let parent = if parent == ObjectHandle::ROOT {
            None
        } else {
            Some(parent)
        };
        storage
            .list_objects(parent)
            .await?
            .iter()
            .map(|info| Ok(MtpObject::from_native(info)))
            .collect()
    }

    async fn create_folder(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
        name: &str,
    ) -> Result<ObjectHandle, MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        let parent = optional_parent(parent);
        storage
            .create_folder(parent, name)
            .await
            .map_err(Into::into)
    }

    async fn delete(&self, storage_id: u32, handle: ObjectHandle) -> Result<(), MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        storage.delete(handle).await.map_err(Into::into)
    }

    async fn move_object(
        &self,
        storage_id: u32,
        handle: ObjectHandle,
        new_parent: ObjectHandle,
    ) -> Result<(), MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        storage
            .move_object(handle, new_parent, None)
            .await
            .map_err(Into::into)
    }

    async fn rename(
        &self,
        storage_id: u32,
        handle: ObjectHandle,
        new_name: &str,
    ) -> Result<(), MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        storage.rename(handle, new_name).await.map_err(Into::into)
    }

    async fn download(&self, storage_id: u32, handle: ObjectHandle) -> Result<Vec<u8>, MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        storage.download(handle).await.map_err(Into::into)
    }

    async fn download_to(
        &self,
        storage_id: u32,
        handle: ObjectHandle,
        writer: &mut (dyn AsyncWrite + Unpin + Send),
        cancel: &CancellationToken,
        on_progress: MtpProgressCallback<'_>,
    ) -> Result<u64, MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        let mut download = storage.download_stream(handle).await?;
        let total = download.size();
        let mut transferred = 0u64;

        while let Some(chunk_result) = download.next_chunk().await {
            if cancel.is_cancelled() {
                download.cancel(DEFAULT_CANCEL_TIMEOUT).await?;
                return Err(MtpError::Device(NativeMtpError::Cancelled));
            }
            let chunk = chunk_result?;
            writer
                .write_all(&chunk)
                .await
                .map_err(|error| MtpError::Device(NativeMtpError::Io(error)))?;
            transferred += chunk.len() as u64;
            on_progress(transferred, Some(total));
        }

        writer
            .flush()
            .await
            .map_err(|error| MtpError::Device(NativeMtpError::Io(error)))?;
        Ok(transferred)
    }

    async fn upload(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
        name: &str,
        contents: Vec<u8>,
    ) -> Result<ObjectHandle, MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        let size = contents.len() as u64;
        let info = mtp_rs::NewObjectInfo::file(name, size);
        let chunks = stream::iter([Ok::<_, std::io::Error>(bytes::Bytes::from(contents))]);
        let parent = optional_parent(parent);
        let upload_result = storage.upload(parent, info, chunks).await;
        match upload_result {
            Ok(handle) => Ok(handle),
            Err(error) => {
                cleanup_partial_upload(&storage, parent, name).await;
                Err(error.into())
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn upload_from(
        &self,
        storage_id: u32,
        parent: ObjectHandle,
        name: &str,
        total_size: u64,
        reader: &mut (dyn AsyncRead + Unpin + Send),
        cancel: &CancellationToken,
        on_progress: MtpProgressCallback<'_>,
    ) -> Result<ObjectHandle, MtpError> {
        let storage = self.find_storage(StorageId(storage_id)).await?;
        let info = mtp_rs::NewObjectInfo::file(name, total_size);
        let chunks = ReaderStream::new(&mut *reader);
        let upload_parent = optional_parent(parent);
        let upload_result = storage
            .upload_with_progress(
                upload_parent,
                info,
                chunks,
                move |progress: mtp_rs::Progress| {
                    if cancel.is_cancelled() {
                        return ControlFlow::Break(());
                    }
                    on_progress(progress.bytes_transferred, progress.total_bytes);
                    ControlFlow::Continue(())
                },
            )
            .await;

        match upload_result {
            Ok(handle) => Ok(handle),
            Err(error) => {
                cleanup_partial_upload(&storage, upload_parent, name).await;
                Err(error.into())
            }
        }
    }
}

#[async_trait]
trait FindNativeStorage {
    async fn find_storage(&self, id: StorageId) -> Result<mtp_rs::Storage, MtpError>;
}

#[async_trait]
impl FindNativeStorage for NativeMtpDevice {
    async fn find_storage(&self, id: StorageId) -> Result<mtp_rs::Storage, MtpError> {
        // Библиотека не даёт создать `Storage` напрямую; краткое перечисление
        // возвращает лёгкие клоны, разделяющие одну PTP-сессию.
        self.storages()
            .await?
            .into_iter()
            .find(|storage| storage.id() == id)
            .ok_or_else(|| {
                MtpError::Device(NativeMtpError::invalid_data(format!(
                    "storage {id:?} not found"
                )))
            })
    }
}

fn optional_parent(parent: ObjectHandle) -> Option<ObjectHandle> {
    if parent == ObjectHandle::ROOT {
        None
    } else {
        Some(parent)
    }
}

async fn cleanup_partial_upload(
    storage: &mtp_rs::Storage,
    parent: Option<ObjectHandle>,
    name: &str,
) {
    let Ok(objects) = storage.list_objects(parent).await else {
        return;
    };
    if let Some(partial) = objects.into_iter().find(|object| object.filename == name) {
        storage.delete(partial.handle).await.ok();
    }
}

fn non_empty(value: String) -> Option<String> {
    if value.trim().is_empty() {
        None
    } else {
        Some(value)
    }
}

impl MtpStorageRef {
    #[must_use]
    pub fn from_native(id: u32, info: &mtp_rs::ptp::StorageInfo) -> Self {
        Self {
            id,
            label: if info.description.trim().is_empty() {
                "Storage".to_owned()
            } else {
                info.description.trim().to_owned()
            },
            capacity_bytes: info.max_capacity,
            free_bytes: info.free_space_bytes,
            read_only: info.access_capability != mtp_rs::ptp::AccessCapability::ReadWrite,
        }
    }
}

impl MtpObject {
    #[must_use]
    pub fn from_native(info: &ObjectInfo) -> Self {
        Self {
            handle: info.handle,
            name: info.filename.clone(),
            kind: if info.is_folder() {
                FileKind::Directory
            } else {
                FileKind::File
            },
            size: info.size,
            mtime: info.modified.as_ref().map(datetime_to_unix),
        }
    }

    #[must_use]
    pub fn to_entry(&self) -> FileEntry {
        FileEntry {
            name: self.name.clone(),
            kind: self.kind,
            size: if self.kind == FileKind::Directory {
                None
            } else {
                Some(self.size)
            },
            uid: None,
            gid: None,
            permissions: None,
            atime: None,
            mtime: self.mtime,
            birthtime: None,
        }
    }
}

/// Преобразует наивное MTP-время в Unix-time (UTC), без паник на граничных датах.
#[must_use]
pub fn datetime_to_unix(value: &mtp_rs::ptp::DateTime) -> u32 {
    let days = days_from_civil(
        i64::from(value.year),
        i64::from(value.month),
        i64::from(value.day),
    );
    let seconds = days * 86_400
        + i64::from(value.hour) * 3_600
        + i64::from(value.minute) * 60
        + i64::from(value.second);
    seconds.clamp(0, i64::from(u32::MAX)) as u32
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let day_of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// Данные USB-устройства до открытия (без вывода серийного номера).
#[derive(Clone)]
pub struct RawMtpDevice {
    key: DeviceKey,
    manufacturer: Option<String>,
    model: Option<String>,
}

impl fmt::Debug for RawMtpDevice {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RawMtpDevice")
            .field("key", &self.key)
            .field("manufacturer", &self.manufacturer)
            .field("model", &self.model)
            .finish()
    }
}

#[async_trait]
trait MtpOpener: Send + Sync + fmt::Debug {
    async fn list(&self) -> Result<Vec<RawMtpDevice>, MtpError>;
    async fn open(&self, key: &DeviceKey) -> Result<Arc<dyn MtpDeviceOps>, MtpError>;
}

#[derive(Debug)]
struct NativeOpener;

#[async_trait]
impl MtpOpener for NativeOpener {
    async fn list(&self) -> Result<Vec<RawMtpDevice>, MtpError> {
        NativeMtpDevice::list_devices()?
            .into_iter()
            .map(|info| {
                Ok(RawMtpDevice {
                    key: DeviceKey::new(
                        info.serial_number.as_deref(),
                        info.vendor_id,
                        info.product_id,
                        info.location_id,
                    ),
                    manufacturer: info.manufacturer,
                    model: info.product,
                })
            })
            .collect()
    }

    async fn open(&self, key: &DeviceKey) -> Result<Arc<dyn MtpDeviceOps>, MtpError> {
        let device = if let Some(serial) = key.serial.as_deref() {
            NativeMtpDevice::open_by_serial(serial).await?
        } else {
            NativeMtpDevice::open_by_location(key.location_id).await?
        };
        Ok(Arc::new(device))
    }
}

pub(crate) struct PooledMtpDevice {
    device: Arc<dyn MtpDeviceOps>,
    operations: Arc<Mutex<()>>,
}

impl fmt::Debug for PooledMtpDevice {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PooledMtpDevice")
            .field("operations", &self.operations)
            .finish_non_exhaustive()
    }
}

/// Пул открытых MTP-устройств: одно соединение на физическое устройство.
#[derive(Debug)]
pub struct MtpPool {
    opener: Box<dyn MtpOpener>,
    sessions: Mutex<HashMap<DeviceKey, PooledMtpDevice>>,
    ids: Mutex<HashMap<String, DeviceKey>>,
}

impl Default for MtpPool {
    fn default() -> Self {
        Self::new()
    }
}

impl MtpPool {
    /// Создаёт пул с нативным транспортом.
    #[must_use]
    pub fn new() -> Self {
        Self {
            opener: Box::new(NativeOpener),
            sessions: Mutex::new(HashMap::new()),
            ids: Mutex::new(HashMap::new()),
        }
    }

    /// Перечисляет устройства, кратковременно открывая каждое для статистики.
    ///
    /// Устройство, которое видно по USB, но не открывается (занято другим
    /// процессом, исчезло в момент опроса), попадает в `inaccessible` с кодом
    /// причины — и НЕ роняет весь список: иначе один телефон, удерживаемый
    /// gvfs/Nautilus, делал бы перечисление бесполезным целиком. Ошибка
    /// перечисления самой USB-шины остаётся фатальной.
    ///
    /// # Errors
    /// [`MtpError`] при перечислении USB или обращении к устройству.
    pub async fn list_devices(&self) -> Result<MtpDeviceListing, MtpError> {
        let raw = self.opener.list().await?;
        let mut result = MtpDeviceListing {
            devices: Vec::with_capacity(raw.len()),
            inaccessible: Vec::new(),
        };
        for device in raw {
            self.ids
                .lock()
                .await
                .insert(device.key.id.clone(), device.key.clone());
            let existing = {
                let sessions = self.sessions.lock().await;
                sessions
                    .get(&device.key)
                    .map(|session| session.device.clone())
            };
            let device_impl = match existing {
                Some(device) => device,
                None => match self.opener.open(&device.key).await {
                    Ok(device) => device,
                    Err(error) => {
                        result
                            .inaccessible
                            .push(inaccessible_device(device, &error));
                        continue;
                    }
                },
            };
            match device_impl.storages().await {
                Ok(storages) => result.devices.push(MtpDeviceRef {
                    id: device.key.id.clone(),
                    key: device.key.clone(),
                    manufacturer: device.manufacturer,
                    model: device.model,
                    storages,
                }),
                Err(error) => {
                    self.evict_if_gone(&device.key, &error).await;
                    result
                        .inaccessible
                        .push(inaccessible_device(device, &error));
                }
            }
        }
        Ok(result)
    }

    /// Возвращает открытую сессию, переиспользуя пул.
    ///
    /// # Errors
    /// [`MtpError`] если устройство отсутствует или занято другим процессом.
    pub(crate) async fn get(&self, key: &DeviceKey) -> Result<PooledMtpDevice, MtpError> {
        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get(key) {
            return Ok(PooledMtpDevice {
                device: session.device.clone(),
                operations: session.operations.clone(),
            });
        }

        self.ids.lock().await.insert(key.id.clone(), key.clone());
        let device = self.opener.open(key).await?;
        let pooled = PooledMtpDevice {
            device,
            operations: Arc::new(Mutex::new(())),
        };
        let value = PooledMtpDevice {
            device: pooled.device.clone(),
            operations: pooled.operations.clone(),
        };
        sessions.insert(key.clone(), pooled);
        Ok(value)
    }

    /// Удаляет сессию, если транспорт сообщает о потере устройства.
    pub async fn evict_if_gone(&self, key: &DeviceKey, error: &MtpError) {
        if is_device_gone(error) {
            self.sessions.lock().await.remove(key);
            self.ids.lock().await.remove(&key.id.clone());
        }
    }

    /// Явно «извлекает» устройство из пула.
    pub async fn disconnect(&self, key: &DeviceKey) -> bool {
        let removed = self.sessions.lock().await.remove(key).is_some();
        self.ids.lock().await.remove(&key.id.clone());
        removed
    }

    /// Ищет внутренний ключ по непрозрачному идентификатору frontend.
    pub async fn find_key(&self, id: &str) -> Option<DeviceKey> {
        if let Some(key) = self.ids.lock().await.get(id) {
            return Some(key.clone());
        }
        let discovered = self
            .opener
            .list()
            .await
            .ok()?
            .into_iter()
            .map(|device| device.key)
            .find(|key| key.id == id);
        if let Some(key) = &discovered {
            self.ids.lock().await.insert(id.to_owned(), key.clone());
        }
        discovered
    }
}

/// Признак того, что сессию нужно выселить.
#[must_use]
pub fn is_device_gone(error: &MtpError) -> bool {
    matches!(
        error,
        MtpError::Device(
            NativeMtpError::NoDevice
                | NativeMtpError::Disconnected
                | NativeMtpError::SessionNotOpen
        )
    )
}

/// Проверяет абсолютный безопасный путь и разбирает его на компоненты.
///
/// # Errors
/// [`MtpError::InvalidPath`] для относительного пути, `..`, пустых/слишком
/// длинных компонентов и разделителей.
pub fn parse_mtp_path(path: &str) -> Result<Vec<String>, MtpError> {
    if !path.starts_with('/') {
        return Err(MtpError::InvalidPath("path must be absolute"));
    }
    path.split('/')
        .filter(|component| !component.is_empty())
        .map(|component| {
            if component == "." || component == ".." {
                return Err(MtpError::InvalidPath("dot components are forbidden"));
            }
            if component.contains('\\') || component.contains('\0') {
                return Err(MtpError::InvalidPath("invalid character"));
            }
            if component.chars().count() > 254 {
                return Err(MtpError::InvalidPath("component is too long"));
            }
            Ok(component.to_owned())
        })
        .collect()
}

#[must_use]
pub fn join_mtp_path(path: &[String], name: &str) -> String {
    if path.is_empty() {
        format!("/{name}")
    } else {
        format!("/{}/{}", path.join("/"), name)
    }
}

impl From<MtpError> for CommandError {
    fn from(value: MtpError) -> Self {
        CommandError::from_err(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::fs_error::FsErrorCode;
    use mtp_rs::ptp::DateTime;

    #[test]
    fn device_key_hashes_serial_and_masks_debug() {
        let key = DeviceKey::new(Some("secret-serial"), 0x1234, 0x5678, 42);
        let debug = format!("{key:?}");
        assert!(key.id().starts_with("mtp-"));
        assert!(!debug.contains("secret-serial"));

        let same = DeviceKey::new(Some("secret-serial"), 0x1234, 0x5678, 99);
        let other = DeviceKey::new(Some("other"), 0x1234, 0x5678, 42);
        assert_eq!(key, same);
        assert_ne!(key, other);
    }

    #[test]
    fn location_fallback_is_stable_without_serial() {
        assert_eq!(
            DeviceKey::new(None, 1, 2, 7).id(),
            DeviceKey::new(None, 1, 2, 7).id()
        );
    }

    #[test]
    fn maps_native_errors() {
        assert_eq!(
            error_code(&NativeMtpError::Disconnected),
            FsErrorCode::MtpDeviceGone
        );
        assert_eq!(error_code(&NativeMtpError::Timeout), FsErrorCode::Other);
        let busy = NativeMtpError::Protocol {
            code: mtp_rs::ptp::ResponseCode::DeviceBusy,
            operation: mtp_rs::ptp::OperationCode::GetObject,
        };
        assert_eq!(error_code(&busy), FsErrorCode::MtpDeviceBusy);
    }

    #[test]
    fn usb_busy_maps_to_exclusive_access() {
        // Реальный текст nusb на Linux, когда gvfs/Nautilus держит MTP-интерфейс.
        assert_eq!(
            usb_error_code("interface is busy (errno 16)"),
            FsErrorCode::MtpExclusiveAccess
        );
        assert_eq!(usb_error_code("weird usb failure"), FsErrorCode::Other);
    }

    #[tokio::test]
    async fn busy_device_is_reported_inaccessible_not_fatal() {
        #[derive(Debug)]
        struct BusyOpener;

        #[async_trait::async_trait]
        impl MtpOpener for BusyOpener {
            async fn list(&self) -> Result<Vec<RawMtpDevice>, MtpError> {
                Ok(vec![RawMtpDevice {
                    key: DeviceKey::new(Some("serial"), 0x2a70, 0x9011, 5),
                    manufacturer: Some("OnePlus".into()),
                    model: Some("Busy Phone".into()),
                }])
            }

            async fn open(&self, _key: &DeviceKey) -> Result<Arc<dyn MtpDeviceOps>, MtpError> {
                Err(MtpError::Device(NativeMtpError::Io(std::io::Error::other(
                    "Device or resource busy",
                ))))
            }
        }

        let pool = MtpPool {
            opener: Box::new(BusyOpener),
            sessions: Mutex::new(HashMap::new()),
            ids: Mutex::new(HashMap::new()),
        };
        let listing = pool.list_devices().await.unwrap();
        assert!(listing.devices.is_empty());
        assert_eq!(listing.inaccessible.len(), 1);
        let busy = &listing.inaccessible[0];
        assert_eq!(busy.model.as_deref(), Some("Busy Phone"));
        assert_eq!(busy.code, FsErrorCode::MtpExclusiveAccess);
        // Идентификатор известен и до открытия — по нему пользователь увидит
        // устройство в списке даже без доступа.
        assert!(busy.id.starts_with("mtp-"));
    }

    #[test]
    fn validates_path_components() {
        assert!(parse_mtp_path("/").unwrap().is_empty());
        assert_eq!(
            parse_mtp_path("/DCIM/Camera").unwrap(),
            vec!["DCIM".to_owned(), "Camera".to_owned()]
        );
        assert!(matches!(
            parse_mtp_path("DCIM"),
            Err(MtpError::InvalidPath(_))
        ));
        assert!(matches!(
            parse_mtp_path("/a/../b"),
            Err(MtpError::InvalidPath(_))
        ));
        assert!(matches!(
            parse_mtp_path(&format!("/{}", "a".repeat(255))),
            Err(MtpError::InvalidPath(_))
        ));
    }

    #[test]
    fn joins_paths_without_trailing_slash() {
        assert_eq!(join_mtp_path(&[], "a"), "/a");
        assert_eq!(join_mtp_path(&["DCIM".into()], "a"), "/DCIM/a");
    }

    #[test]
    fn converts_naive_datetime_to_unix() {
        let mut value = DateTime::new(1970, 1, 1, 0, 0, 0).unwrap();
        assert_eq!(datetime_to_unix(&value), 0);
        value = DateTime::new(2026, 9, 14, 0, 0, 0).unwrap();
        assert_eq!(datetime_to_unix(&value), 1_789_344_000);
    }
}
