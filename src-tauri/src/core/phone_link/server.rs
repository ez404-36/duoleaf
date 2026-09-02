//! HTTP-сервер Phone Link: axum-роутер, токен-аутентификация, песочница,
//! стриминговые upload/download/zip.
//!
//! Контракт (см. план `передача-файлов-телефон-пк-по-qr-коду.md`):
//! - `GET /` — встроенная страница телефона (без токена: секрет живёт в
//!   URL-фрагменте `#tk=`, который не уходит в запросы);
//! - `/api/*` — токен через `Authorization: Bearer` (страница) или `?tk=`
//!   (прямые ссылки `<a>`, не умеющие заголовки);
//! - upload — сырой поток тела во временный файл `.duoleaf-<id>.part` внутри
//!   корня, затем атомарный rename; конфликт имён → `name (N).ext`;
//! - download/zip — стриминг из файла каналом `mpsc` без буферизации в памяти;
//!   `DownloadDone` эмитится продюсером по факту конца потока.
//!
//! Активность авторизованных запросов пишется в `last_activity` — по ней фасад
//! принимает решение об idle-автостопе.

use std::io;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use http_body_util::BodyExt;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{mpsc, RwLock, Semaphore};
use tokio_util::sync::CancellationToken;

use super::sandbox::{self, SandboxError, TEMP_PREFIX};
use super::token::SessionToken;
use super::webui;

/// Порог накопления байт между событиями прогресса upload (128 КиБ).
const PROGRESS_CHUNK: u64 = 128 * 1024;

/// Размер буфера чтения при отдаче файла телефону.
const READ_CHUNK: usize = 64 * 1024;

/// Максимум записей в одном ZIP-запросе.
const MAX_ZIP_ENTRIES: usize = 1000;

/// Время жизни временного zip-файла после отдачи (отложенная уборка).
const ZIP_TTL: Duration = Duration::from_secs(60 * 60);

/// Приёмник событий Phone Link (в командном слое — `app.emit`).
pub type EventSink = Arc<dyn Fn(PhoneLinkEvent) + Send + Sync>;

/// Причина остановки канала (для события `stopped`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StopReason {
    /// Idle-автостоп: давно не было авторизованных запросов.
    Idle,
    /// Пользователь остановил канал вручную.
    Manual,
}

/// Событие канала (DTO события `phoneLink://event`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PhoneLinkEvent {
    /// Телефон начал загрузку файла на ПК.
    UploadStarted { id: String, name: String, size: u64 },
    /// Прогресс загрузки (троттлинг по [`PROGRESS_CHUNK`]).
    UploadProgress { id: String, bytes: u64 },
    /// Файл долетел и зафиксирован в корне.
    UploadDone { id: String, name: String, final_name: String, bytes: u64 },
    /// Загрузка сорвалась (сеть/диск/лимит).
    UploadFailed { id: String, name: String, message: String },
    /// Телефон начал скачивать файл/ZIP с ПК.
    DownloadStarted { id: String, name: String, size: u64 },
    /// Скачивание завершено (поток дочитан до конца).
    DownloadDone { id: String, name: String, bytes: u64 },
    /// Корневая директория пропала — цель нужно перепризначить.
    TargetMissing,
    /// Канал остановлен (idle-автостоп или вручную).
    Stopped { reason: StopReason },
}

/// Конфигурация сервера Phone Link.
pub struct ServerConfig {
    /// Корень песочницы (меняется на лету через [`ServerState::set_root`]).
    pub root: PathBuf,
    /// Токен сессии.
    pub token: SessionToken,
    /// Лимит размера одного upload (`None` — без лимита, LAN).
    pub max_upload_bytes: Option<u64>,
    /// Максимум одновременных upload (семафор).
    pub max_concurrent_uploads: usize,
}

/// Разделяемое состояние сервера.
pub struct ServerState {
    cfg: ServerConfig,
    events: EventSink,
    /// Мутируемый корень песочницы: смена цели не рвёт сессию телефона.
    root: RwLock<PathBuf>,
    /// Unix-время последнего авторизованного запроса (для idle-автостопа).
    last_activity: AtomicU64,
    upload_slots: Semaphore,
}

impl ServerState {
    /// Строит состояние сервера.
    #[must_use]
    pub fn new(cfg: ServerConfig, events: EventSink) -> Arc<Self> {
        Arc::new(Self {
            root: RwLock::new(cfg.root.clone()),
            last_activity: AtomicU64::new(now_secs()),
            upload_slots: Semaphore::new(cfg.max_concurrent_uploads),
            cfg,
            events,
        })
    }

    /// Текущий корень песочницы.
    #[must_use]
    pub async fn root(&self) -> PathBuf {
        self.root.read().await.clone()
    }

    /// Подменяет корень песочницы (валидация — на вызывающем: команда
    /// проверяет существование директории до вызова).
    pub async fn set_root(&self, root: PathBuf) {
        *self.root.write().await = root;
    }

    /// Отмечает активность сейчас.
    fn touch(&self) {
        self.last_activity.store(now_secs(), Ordering::Relaxed);
    }

    /// Секунд с последней активности.
    #[must_use]
    pub fn idle_secs(&self) -> u64 {
        now_secs().saturating_sub(self.last_activity.load(Ordering::Relaxed))
    }

    fn emit(&self, event: PhoneLinkEvent) {
        (self.events)(event);
    }

    /// Эмитит событие наружу (используется фасадом для `stopped`).
    pub fn emit_public(&self, event: PhoneLinkEvent) {
        self.emit(event)
    }
}

/// Unix-время в секундах (монотонность не нужна — только «давность»).
fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Случайный hex-id трансфера.
fn random_id() -> String {
    let mut bytes = [0u8; 8];
    rand::rng().fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Событие в JSON-ответе об ошибке.
fn err_json(status: StatusCode, message: &str) -> Response {
    let body = serde_json::json!({ "error": message });
    (status, Json(body)).into_response()
}

/// HTTP-статус для ошибки песочницы.
fn sandbox_status(e: &SandboxError) -> StatusCode {
    match e {
        SandboxError::UnsafePath(_) | SandboxError::UnsafeName(_) => StatusCode::FORBIDDEN,
        SandboxError::RootUnavailable(_) => StatusCode::CONFLICT,
        SandboxError::NotFound(_) => StatusCode::NOT_FOUND,
        SandboxError::NotADirectory(_) => StatusCode::BAD_REQUEST,
        SandboxError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

/// Ответ об ошибке песочницы (с `targetMissing`-событием при пропавшем корне).
fn sandbox_err(state: &ServerState, e: SandboxError) -> Response {
    if e.is_root_unavailable() {
        state.emit(PhoneLinkEvent::TargetMissing);
    }
    err_json(sandbox_status(&e), &e.to_string())
}

/// Роутер сервера.
#[must_use]
pub fn router(state: Arc<ServerState>) -> Router {
    let api = Router::new()
        .route("/api/health", get(health))
        .route("/api/upload", post(upload))
        .route("/api/list", get(list))
        .route("/api/download", get(download))
        .route("/api/zip", post(zip))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            auth_middleware,
        ));
    Router::new()
        .route("/", get(index))
        .merge(api)
        .with_state(state)
}

/// Запускает сервер на готовом слушателе до отмены `shutdown`.
///
/// Слушатель передаётся снаружи (а не создаётся здесь), чтобы порт и факт
/// bind-а были известны вызывающему до старта задачи.
///
/// # Errors
/// Ошибка ввода-вывода цикла обслуживания.
pub async fn serve(
    listener: TcpListener,
    state: Arc<ServerState>,
    shutdown: CancellationToken,
) -> io::Result<()> {
    let app = router(state);
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            shutdown.cancelled().await;
        })
        .await
}

/// Токен-аутентификация `/api/*`: `Authorization: Bearer <tk>` или `?tk=`.
async fn auth_middleware(
    State(state): State<Arc<ServerState>>,
    req: Request,
    next: Next,
) -> Response {
    let presented = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::to_owned)
        .or_else(|| query_param(req.uri().query(), "tk"));
    match presented {
        Some(tk) if state.cfg.token.verify(&tk) => {
            state.touch();
            next.run(req).await
        }
        _ => err_json(StatusCode::UNAUTHORIZED, "invalid token"),
    }
}

/// Значение параметра query-строки (первое вхождение; без percent-декодинга —
/// base64url-токен не требует кодирования).
fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    query?.split('&').find_map(|kv| {
        let (k, v) = kv.split_once('=')?;
        (k == key).then(|| v.to_string())
    })
}

async fn index() -> Html<&'static str> {
    Html(webui::PAGE)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    app: &'static str,
    version: &'static str,
    host: String,
    idle_secs: u64,
}

async fn health(State(state): State<Arc<ServerState>>) -> Json<HealthResponse> {
    Json(HealthResponse {
        app: "Duoleaf Phone Link",
        version: crate::app_version(),
        host: super::net::host_label(),
        idle_secs: state.idle_secs(),
    })
}

#[derive(Deserialize)]
struct UploadQuery {
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UploadResponse {
    final_name: String,
    bytes: u64,
}

async fn upload(
    State(state): State<Arc<ServerState>>,
    Query(q): Query<UploadQuery>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let name = match sandbox::sanitize_upload_name(&q.name) {
        Ok(n) => n,
        Err(e) => return sandbox_err(&state, e),
    };
    // Семафор живёт в состоянии до конца сервера — acquire не отказывает.
    let _permit = state
        .upload_slots
        .acquire()
        .await
        .expect("семафор upload не закрывается");

    let root = state.root().await;
    let root_c = match tokio::fs::canonicalize(&root).await {
        Ok(r) => r,
        Err(e) => return sandbox_err(&state, SandboxError::RootUnavailable(e)),
    };
    let final_path = sandbox::next_free_path(&root_c, &name);
    let final_name = final_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| name.clone());

    let id = random_id();
    let expected = headers
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    state.emit(PhoneLinkEvent::UploadStarted { id: id.clone(), name: name.clone(), size: expected });

    let temp = root_c.join(format!("{TEMP_PREFIX}{id}.part"));
    match stream_to_file(&state, &id, &name, &temp, &final_path, body).await {
        Ok(bytes) => {
            state.emit(PhoneLinkEvent::UploadDone {
                id,
                name,
                final_name: final_name.clone(),
                bytes,
            });
            Json(UploadResponse { final_name, bytes }).into_response()
        }
        Err(failure) => {
            // Лучшее усилие: не оставлять мусорный temp при ошибке.
            let _ = tokio::fs::remove_file(&temp).await;
            let (status, message) = match &failure {
                UploadFailure::Oversize(max) => {
                    (StatusCode::PAYLOAD_TOO_LARGE, format!("превышен лимит размера ({max} байт)"))
                }
                UploadFailure::Other(m) => (StatusCode::INTERNAL_SERVER_ERROR, m.clone()),
            };
            state.emit(PhoneLinkEvent::UploadFailed {
                id,
                name,
                message: message.clone(),
            });
            err_json(status, &message)
        }
    }
}

/// Сбой стриминга upload: лимит размера или прочая ошибка.
enum UploadFailure {
    /// Превышен [`ServerConfig::max_upload_bytes`] → HTTP 413.
    Oversize(u64),
    /// Прочая ошибка (сеть/диск) → HTTP 500.
    Other(String),
}

/// Стримит тело запроса во временный файл и атомарно переименовывает.
async fn stream_to_file(
    state: &ServerState,
    id: &str,
    name: &str,
    temp: &Path,
    final_path: &Path,
    mut body: Body,
) -> Result<u64, UploadFailure> {
    let other = |e: String| UploadFailure::Other(e);
    let mut file = tokio::fs::File::create(temp)
        .await
        .map_err(|e| other(format!("не удалось создать временный файл: {e}")))?;
    let mut written: u64 = 0;
    let mut since_progress: u64 = 0;
    let limit = state.cfg.max_upload_bytes;
    while let Some(frame) = body.frame().await {
        let frame = frame.map_err(|e| other(format!("обрыв тела запроса: {e}")))?;
        let Some(chunk) = frame.data_ref() else {
            continue;
        };
        written += chunk.len() as u64;
        if let Some(max) = limit {
            if written > max {
                return Err(UploadFailure::Oversize(max));
            }
        }
        file.write_all(chunk)
            .await
            .map_err(|e| other(format!("ошибка записи: {e}")))?;
        since_progress += chunk.len() as u64;
        if since_progress >= PROGRESS_CHUNK {
            since_progress = 0;
            state.emit(PhoneLinkEvent::UploadProgress { id: id.to_string(), bytes: written });
        }
    }
    file.flush().await.map_err(|e| other(format!("ошибка записи: {e}")))?;
    drop(file);
    tokio::fs::rename(temp, final_path)
        .await
        .map_err(|e| other(format!("не удалось зафиксировать файл «{name}»: {e}")))?;
    Ok(written)
}

#[derive(Deserialize)]
struct PathQuery {
    #[serde(default)]
    path: String,
}

#[derive(Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
enum SharedKind {
    File,
    Dir,
}

#[derive(Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
struct SharedEntry {
    name: String,
    kind: SharedKind,
    size: u64,
    mtime: u64,
}

async fn list(State(state): State<Arc<ServerState>>, Query(q): Query<PathQuery>) -> Response {
    let root = state.root().await;
    let dir = match sandbox::resolve_in_root(&root, &q.path).await {
        Ok(p) => p,
        Err(e) => return sandbox_err(&state, e),
    };
    let meta = match tokio::fs::metadata(&dir).await {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return sandbox_err(&state, SandboxError::NotFound(q.path))
        }
        Err(e) => return sandbox_err(&state, SandboxError::Io(e)),
    };
    if !meta.is_dir() {
        return sandbox_err(&state, SandboxError::NotADirectory(q.path));
    }
    let mut rd = match tokio::fs::read_dir(&dir).await {
        Ok(rd) => rd,
        Err(e) => return sandbox_err(&state, SandboxError::Io(e)),
    };
    let mut entries: Vec<SharedEntry> = Vec::new();
    while let Ok(Some(entry)) = rd.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(TEMP_PREFIX) {
            // Служебные temp-файлы не показываются телефону.
            continue;
        }
        let path = entry.path();
        // Метаданные со следованием по симлинку: телефону важен фактический
        // тип/размер, а не ссылка сама по себе.
        let Ok(m) = tokio::fs::metadata(&path).await else {
            continue;
        };
        let mtime = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        entries.push(SharedEntry {
            name,
            kind: if m.is_dir() { SharedKind::Dir } else { SharedKind::File },
            size: m.len(),
            mtime,
        });
    }
    entries.sort_by(|a, b| match (&a.kind, &b.kind) {
        (SharedKind::Dir, SharedKind::File) => std::cmp::Ordering::Less,
        (SharedKind::File, SharedKind::Dir) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Json(entries).into_response()
}

/// Строит `Content-Disposition: attachment` с UTF-8 именем (RFC 6266).
fn content_disposition(kind: &str, name: &str) -> HeaderValue {
    let ascii: String = name
        .chars()
        .map(|c| if c.is_ascii() && c != '"' && c != '\\' { c } else { '_' })
        .collect();
    let encoded: String = name
        .bytes()
        .map(|b| format!("%{b:02X}"))
        .collect();
    HeaderValue::from_str(&format!(
        "{kind}; filename=\"{ascii}\"; filename*=UTF-8''{encoded}"
    ))
    .unwrap_or_else(|_| HeaderValue::from_str(&format!("{kind}; filename=\"file\"")).expect("валидный fallback"))
}

/// Тело ответа из канала продюсера.
///
/// `DownloadDone` эмитится здесь, а не в задаче чтения: событие «телефон
/// получил всё» должно срабатывать в момент фактического дочитывания тела
/// ответа потребителем (обрыв связи = канал дропается = события нет).
struct ChannelBody {
    rx: mpsc::Receiver<Result<Vec<u8>, io::Error>>,
    sent: u64,
    done: Option<(EventSink, String, String)>,
}

impl http_body::Body for ChannelBody {
    type Data = axum::body::Bytes;
    type Error = io::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<http_body::Frame<Self::Data>, Self::Error>>> {
        match self.rx.poll_recv(cx) {
            Poll::Ready(Some(Ok(buf))) => {
                self.sent += buf.len() as u64;
                let data = axum::body::Bytes::from(buf);
                Poll::Ready(Some(Ok(http_body::Frame::data(data))))
            }
            Poll::Ready(Some(Err(e))) => Poll::Ready(Some(Err(e))),
            Poll::Ready(None) => {
                if let Some((sink, id, name)) = self.done.take() {
                    sink(PhoneLinkEvent::DownloadDone { id, name, bytes: self.sent });
                }
                Poll::Ready(None)
            }
            Poll::Pending => Poll::Pending,
        }
    }
}

/// Отдаёт файл телефону стримом без буферизации в памяти.
async fn serve_file_stream(
    state: Arc<ServerState>,
    path: PathBuf,
    name: String,
    cleanup: Option<PathBuf>,
) -> Response {
    let file = match tokio::fs::File::open(&path).await {
        Ok(f) => f,
        Err(e) => return err_json(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    };
    let size = file.metadata().await.map(|m| m.len()).unwrap_or(0);
    let id = random_id();
    state.emit(PhoneLinkEvent::DownloadStarted { id: id.clone(), name: name.clone(), size });

    let (tx, rx) = mpsc::channel::<Result<Vec<u8>, io::Error>>(8);
    tokio::spawn(async move {
        let mut file = file;
        let mut buf = vec![0u8; READ_CHUNK];
        loop {
            match file.read(&mut buf).await {
                Ok(0) => break,
                Ok(n) => {
                    if tx.send(Ok(buf[..n].to_vec())).await.is_err() {
                        // Телефон оборвал скачивание — прекращаем чтение.
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        // Канал закрывается ДО отложенной уборки: пока `tx` жив, тело ответа
        // не завершится и потребитель (телефон/тест) будет ждать.
        drop(tx);
        if let Some(stale) = cleanup {
            // Отложенная уборка temp-zip после отдачи (стрим дочитан/оборван).
            tokio::time::sleep(ZIP_TTL).await;
            let _ = tokio::fs::remove_file(stale).await;
        }
    });

    let body = ChannelBody {
        rx,
        sent: 0,
        done: Some((state.events.clone(), id, name.clone())),
    };
    let mut response = Response::new(Body::new(body));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    response
        .headers_mut()
        .insert(header::CONTENT_DISPOSITION, content_disposition("attachment", &name));
    response
}

async fn download(
    State(state): State<Arc<ServerState>>,
    Query(q): Query<PathQuery>,
) -> Response {
    let root = state.root().await;
    let path = match sandbox::resolve_in_root(&root, &q.path).await {
        Ok(p) => p,
        Err(e) => return sandbox_err(&state, e),
    };
    match tokio::fs::metadata(&path).await {
        Ok(m) if m.is_file() => {}
        Ok(_) => {
            return err_json(StatusCode::BAD_REQUEST, "скачивание доступно только для файлов")
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return sandbox_err(&state, SandboxError::NotFound(q.path))
        }
        Err(e) => return sandbox_err(&state, SandboxError::Io(e)),
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    serve_file_stream(state, path, name, None).await
}

#[derive(Deserialize)]
struct ZipRequest {
    paths: Vec<String>,
}

async fn zip(State(state): State<Arc<ServerState>>, Json(req): Json<ZipRequest>) -> Response {
    if req.paths.is_empty() {
        return err_json(StatusCode::BAD_REQUEST, "пустой список путей");
    }
    if req.paths.len() > MAX_ZIP_ENTRIES {
        return err_json(StatusCode::BAD_REQUEST, "слишком много путей");
    }
    let root = state.root().await;
    let root_c = match tokio::fs::canonicalize(&root).await {
        Ok(r) => r,
        Err(e) => return sandbox_err(&state, SandboxError::RootUnavailable(e)),
    };
    let mut entries = Vec::with_capacity(req.paths.len());
    for rel in &req.paths {
        match sandbox::resolve_in_root(&root_c, rel).await {
            Ok(p) if p.exists() => entries.push(crate::core::archive::ArchiveEntry {
                name: rel.clone(),
                path: p,
            }),
            Ok(_) => return sandbox_err(&state, SandboxError::NotFound(rel.clone())),
            Err(e) => return sandbox_err(&state, e),
        }
    }
    let id = random_id();
    let dest = std::env::temp_dir().join(format!("{TEMP_PREFIX}zip-{id}.zip"));
    let dest_clone = dest.clone();
    let packed = tokio::task::spawn_blocking(move || {
        crate::core::archive::create_local(&dest_clone, &entries)
    })
    .await
    .unwrap_or_else(|e| Err(crate::core::archive::ArchiveError::Zip(e.to_string())));
    if let Err(e) = packed {
        return err_json(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string());
    }
    let name = format!("duoleaf-{id}.zip");
    // Файл удаляется отложенно, после отдачи (см. ZIP_TTL).
    let remove_after = dest.clone();
    serve_file_stream(state, dest, name, Some(remove_after)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::collections::HashMap;
    use std::sync::Mutex as StdMutex;

    use axum::http::Request as HttpRequest;
    use tower::ServiceExt;

    type EventLog = Arc<StdMutex<Vec<PhoneLinkEvent>>>;

    fn make_state(
        root: &Path,
        max_upload: Option<u64>,
    ) -> (Arc<ServerState>, SessionToken, EventLog) {
        let log: EventLog = Arc::new(StdMutex::new(Vec::new()));
        let sink_log = log.clone();
        let events: EventSink =
            Arc::new(move |e| sink_log.lock().expect("лог событий").push(e));
        let token = SessionToken::generate();
        let state = ServerState::new(
            ServerConfig {
                root: root.to_path_buf(),
                token: token.clone(),
                max_upload_bytes: max_upload,
                max_concurrent_uploads: 4,
            },
            events,
        );
        (state, token, log)
    }

    fn authed(
        builder: axum::http::request::Builder,
        token: &SessionToken,
    ) -> axum::http::request::Builder {
        builder.header(
            header::AUTHORIZATION,
            format!("Bearer {}", token.as_str()),
        )
    }

    async fn body_bytes(resp: Response) -> Vec<u8> {
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        bytes.to_vec()
    }

    fn kind_of(e: &PhoneLinkEvent) -> &'static str {
        match e {
            PhoneLinkEvent::UploadStarted { .. } => "uploadStarted",
            PhoneLinkEvent::UploadProgress { .. } => "uploadProgress",
            PhoneLinkEvent::UploadDone { .. } => "uploadDone",
            PhoneLinkEvent::UploadFailed { .. } => "uploadFailed",
            PhoneLinkEvent::DownloadStarted { .. } => "downloadStarted",
            PhoneLinkEvent::DownloadDone { .. } => "downloadDone",
            PhoneLinkEvent::TargetMissing => "targetMissing",
            PhoneLinkEvent::Stopped { .. } => "stopped",
        }
    }

    fn event_kinds(events: &[PhoneLinkEvent]) -> HashMap<String, usize> {
        let mut out: HashMap<String, usize> = HashMap::new();
        for e in events {
            *out.entry(kind_of(e).to_string()).or_default() += 1;
        }
        out
    }

    /// Ждёт появления события с заданным `kind` до 2 с (продюсер потока
    /// эмитит `DownloadDone` асинхронно относительно чтения тела ответа).
    async fn wait_for_kind(log: &EventLog, kind: &str) -> bool {
        for _ in 0..100 {
            if log.lock().expect("лог событий").iter().any(|e| kind_of(e) == kind) {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        false
    }

    #[tokio::test]
    async fn page_served_without_token() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, _token, _log) = make_state(tmp.path(), None);
        let resp = router(state)
            .oneshot(HttpRequest::get("/").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert!(resp.headers().get(header::CONTENT_TYPE).is_some());
        let bytes = body_bytes(resp).await;
        assert!(!bytes.is_empty());
    }

    #[tokio::test]
    async fn api_requires_token() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let app = router(state);

        let resp = app
            .clone()
            .oneshot(HttpRequest::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

        let resp = app
            .clone()
            .oneshot(
                HttpRequest::get("/api/health")
                    .header(header::AUTHORIZATION, "Bearer wrong-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

        let resp = app
            .clone()
            .oneshot(
                authed(HttpRequest::get("/api/health"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);

        // Прямая ссылка с `?tk=` (те же ворота).
        let resp = app
            .oneshot(
                HttpRequest::get(format!("/api/health?tk={}", token.as_str()))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn upload_roundtrip_and_events() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, token, log) = make_state(tmp.path(), None);
        let payload = vec![7u8; 300 * 1024]; // > 2×PROGRESS_CHUNK

        let resp = router(state.clone())
            .oneshot(
                authed(
                    HttpRequest::post("/api/upload?name=big.bin")
                        .header(header::CONTENT_LENGTH, payload.len()),
                    &token,
                )
                .body(Body::from(payload.clone()))
                .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = body_bytes(resp).await;
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["finalName"], "big.bin");
        assert_eq!(json["bytes"], (300 * 1024) as u64);

        let written = std::fs::read(tmp.path().join("big.bin")).unwrap();
        assert_eq!(written, payload);

        let log = log.lock().expect("лог событий");
        let kinds = event_kinds(&log);
        assert_eq!(kinds.get("uploadStarted"), Some(&1));
        assert_eq!(kinds.get("uploadDone"), Some(&1));
        assert!(
            kinds.get("uploadProgress").copied().unwrap_or(0) >= 1,
            "прогресс троттлится по {PROGRESS_CHUNK}, но эмитится: {kinds:?}"
        );
        // Temp-файл убран.
        assert!(!tmp.path().join(hidden_temp_marker(&log)).exists());
    }

    fn hidden_temp_marker(log: &[PhoneLinkEvent]) -> String {
        log.iter()
            .find_map(|e| match e {
                PhoneLinkEvent::UploadDone { id, .. } => Some(format!("{TEMP_PREFIX}{id}.part")),
                _ => None,
            })
            .unwrap_or_default()
    }

    #[tokio::test]
    async fn upload_conflict_gets_numbered_name() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("doc.txt"), b"old").unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let resp = router(state)
            .oneshot(
                authed(HttpRequest::post("/api/upload?name=doc.txt"), &token)
                    .body(Body::from(b"new".to_vec()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = body_bytes(resp).await;
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["finalName"], "doc (1).txt");
        assert_eq!(std::fs::read(tmp.path().join("doc.txt")).unwrap(), b"old");
        assert_eq!(std::fs::read(tmp.path().join("doc (1).txt")).unwrap(), b"new");
    }

    #[tokio::test]
    async fn upload_rejects_unsafe_names() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        for name in ["..", "a/b", ".duoleaf-x", "C:", ""] {
            let resp = router(state.clone())
                .oneshot(
                    authed(
                        HttpRequest::post(format!("/api/upload?name={}", urlencode(name))),
                        &token,
                    )
                    .body(Body::from(b"x".to_vec()))
                    .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::FORBIDDEN, "name={name:?}");
        }
    }

    fn urlencode(s: &str) -> String {
        s.bytes().map(|b| format!("%{b:02X}")).collect()
    }

    #[tokio::test]
    async fn upload_enforces_size_limit() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, token, log) = make_state(tmp.path(), Some(10));
        let resp = router(state.clone())
            .oneshot(
                authed(HttpRequest::post("/api/upload?name=huge.bin"), &token)
                    .body(Body::from(vec![0u8; 32]))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let body = String::from_utf8(body_bytes(resp).await).unwrap();
        assert!(body.contains("лимит"), "{body}");
        assert!(!tmp.path().join("huge.bin").exists());
        let leftovers: Vec<_> = std::fs::read_dir(tmp.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name())
            .collect();
        assert!(leftovers.is_empty(), "temp убран: {leftovers:?}");
        assert!(
            wait_for_kind(&log, "uploadFailed").await,
            "лимит отражается событием uploadFailed"
        );
    }

    #[tokio::test]
    async fn upload_reports_target_missing() {
        let inner = tempfile::tempdir().unwrap();
        let root = inner.path().join("root");
        std::fs::create_dir(&root).unwrap();
        let (state, token, log) = make_state(&root, None);
        std::fs::remove_dir_all(&root).unwrap();

        let resp = router(state)
            .oneshot(
                authed(HttpRequest::post("/api/upload?name=x.txt"), &token)
                    .body(Body::from(b"x".to_vec()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::CONFLICT);
        let log = log.lock().expect("лог событий");
        assert!(log.iter().any(|e| matches!(e, PhoneLinkEvent::TargetMissing)));
    }

    #[tokio::test]
    async fn list_dir_entries_sorted_and_temp_hidden() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("b.txt"), b"12").unwrap();
        std::fs::write(tmp.path().join("A.txt"), b"1").unwrap();
        std::fs::create_dir(tmp.path().join("sub")).unwrap();
        std::fs::write(tmp.path().join(".duoleaf-tmp.part"), b"").unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);

        let resp = router(state)
            .oneshot(authed(HttpRequest::get("/api/list"), &token).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let entries: Vec<SharedEntry> =
            serde_json::from_slice(&body_bytes(resp).await).unwrap();
        let names: Vec<&str> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["sub", "A.txt", "b.txt"]);
        assert_eq!(entries[0].kind, SharedKind::Dir);
        assert_eq!(entries[1].kind, SharedKind::File);
        assert_eq!(entries[2].size, 2);
    }

    #[tokio::test]
    async fn list_rejects_traversal() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let resp = router(state)
            .oneshot(
                authed(HttpRequest::get("/api/list?path=../.."), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn list_subdir_and_missing() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir(tmp.path().join("sub")).unwrap();
        std::fs::write(tmp.path().join("sub/inner.txt"), b"deep").unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let app = router(state);

        let resp = app
            .clone()
            .oneshot(
                authed(HttpRequest::get("/api/list?path=sub"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let entries: Vec<SharedEntry> =
            serde_json::from_slice(&body_bytes(resp).await).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "inner.txt");

        let resp = app
            .oneshot(
                authed(HttpRequest::get("/api/list?path=nope"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn download_streams_file_with_disposition_and_events() {
        let tmp = tempfile::tempdir().unwrap();
        let payload = b"hello from desktop".to_vec();
        std::fs::write(tmp.path().join("файл.txt"), &payload).unwrap();
        let (state, token, log) = make_state(tmp.path(), None);

        let resp = router(state)
            .oneshot(
                authed(HttpRequest::get("/api/download?path=%D1%84%D0%B0%D0%B9%D0%BB.txt"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let disposition = resp
            .headers()
            .get(header::CONTENT_DISPOSITION)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert!(disposition.contains("attachment"), "{disposition}");
        assert!(disposition.contains("filename*=UTF-8''"), "{disposition}");
        assert_eq!(body_bytes(resp).await, payload);

        assert!(wait_for_kind(&log, "downloadStarted").await);
        assert!(
            wait_for_kind(&log, "downloadDone").await,
            "downloadDone эмитится по концу потока"
        );
    }

    #[tokio::test]
    async fn download_rejects_directory_and_traversal() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir(tmp.path().join("sub")).unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let app = router(state);

        let resp = app
            .clone()
            .oneshot(
                authed(HttpRequest::get("/api/download?path=sub"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

        let resp = app
            .oneshot(
                authed(HttpRequest::get("/api/download?path=../x"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn zip_packs_selected_files() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("a.txt"), b"AAA").unwrap();
        std::fs::write(tmp.path().join("b.log"), b"BBBB").unwrap();
        std::fs::create_dir(tmp.path().join("d")).unwrap();
        std::fs::write(tmp.path().join("d/c.txt"), b"CC").unwrap();
        let (state, token, log) = make_state(tmp.path(), None);

        let body = serde_json::json!({ "paths": ["a.txt", "b.log", "d"] }).to_string();
        let resp = router(state)
            .oneshot(
                authed(HttpRequest::post("/api/zip"), &token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let zip_bytes = body_bytes(resp).await;
        let cursor = std::io::Cursor::new(&zip_bytes);
        let archive = zip::ZipArchive::new(cursor).unwrap();
        let mut names: Vec<String> = archive.file_names().map(str::to_string).collect();
        names.sort();
        assert_eq!(
            names,
            vec![
                "a.txt".to_string(),
                "b.log".to_string(),
                // `archive::create_local` добавляет запись самой директории
                // (с `/`) перед её содержимым — корректная структура zip.
                "d/".to_string(),
                "d/c.txt".to_string()
            ]
        );

        let log = log.lock().expect("лог событий");
        assert!(log.iter().any(|e| matches!(e, PhoneLinkEvent::DownloadStarted { .. })));
    }

    #[tokio::test]
    async fn zip_rejects_empty_and_missing() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("a.txt"), b"A").unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let app = router(state);

        let resp = app
            .clone()
            .oneshot(
                authed(HttpRequest::post("/api/zip"), &token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"paths":[]}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

        let resp = app
            .oneshot(
                authed(HttpRequest::post("/api/zip"), &token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"paths":["ghost.txt"]}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn activity_tracked_on_authorized_request() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, token, _log) = make_state(tmp.path(), None);
        let before = state.idle_secs();
        let _ = router(state.clone())
            .oneshot(
                authed(HttpRequest::get("/api/health"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(state.idle_secs() <= before);
    }

    #[tokio::test]
    async fn set_root_swaps_sandbox_live() {
        let tmp_a = tempfile::tempdir().unwrap();
        let tmp_b = tempfile::tempdir().unwrap();
        std::fs::write(tmp_a.path().join("from-a.txt"), b"a").unwrap();
        std::fs::write(tmp_b.path().join("from-b.txt"), b"b").unwrap();
        let (state, token, _log) = make_state(tmp_a.path(), None);
        let app = router(state.clone());

        let resp = app
            .clone()
            .oneshot(
                authed(HttpRequest::get("/api/list"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let entries: Vec<SharedEntry> =
            serde_json::from_slice(&body_bytes(resp).await).unwrap();
        assert_eq!(entries[0].name, "from-a.txt");

        state.set_root(tmp_b.path().to_path_buf()).await;
        let resp = app
            .oneshot(
                authed(HttpRequest::get("/api/list"), &token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let entries: Vec<SharedEntry> =
            serde_json::from_slice(&body_bytes(resp).await).unwrap();
        assert_eq!(entries[0].name, "from-b.txt");
    }

    #[tokio::test]
    async fn serve_shuts_down_on_cancel() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, _token, _log) = make_state(tmp.path(), None);
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let shutdown = CancellationToken::new();
        let task = tokio::spawn(serve(listener, state, shutdown.clone()));
        shutdown.cancel();
        // Graceful shutdown без соединений завершается быстро.
        tokio::time::timeout(Duration::from_secs(5), task)
            .await
            .expect("сервер завершился")
            .expect("join ok")
            .expect("serve ok");
    }
}
