//! Фасад Duoleaf Link: жизненный цикл HTTP-сервера канала.
//!
//! Владеет единственной активной сессией канала ([`Running`]): биндит
//! слушатель (один порт на все LAN-кандидаты — QR различаются только хостом),
//! генерирует свежий токен на каждый старт, поднимает idle-часы для автостопа
//! и строит [`DuoleafLinkStatus`] с эндпоинтами и QR-SVG для UI.
//!
//! Сервис никогда не стартует сам — только явным вызовом `start` из команды
//! `duoleaf_link_start` (opt-in, см. план «передача-файлов-устройство-пк»).

use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use super::mdns;
use super::net;
use super::server::{self, DuoleafLinkEvent, EventSink, ServerConfig, ServerState, StopReason};
use super::token::SessionToken;

/// Idle-автостоп: 15 минут без авторизованных запросов закрывают канал.
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(15 * 60);

/// Период опроса idle-часов.
const IDLE_CHECK_INTERVAL: Duration = Duration::from_secs(30);

/// Максимум одновременных upload устройства (семафор сервера).
const MAX_CONCURRENT_UPLOADS: usize = 4;

/// Сторона QR-изображения в пикселях (тёмный на белом всегда — сканируемость
/// камерой не должна зависеть от темы ПК).
const QR_SIZE: u32 = 256;

/// Один адрес подключения устройства: `http://<ip>:<порт>/#tk=<токен>` + QR.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DuoleafLinkEndpoint {
    /// IPv4-адрес машины в LAN.
    pub ip: String,
    /// Порт слушателя.
    pub port: u16,
    /// Полный URL для устройства (токен — в фрагменте, не уходит в запросы).
    pub url: String,
    /// QR-код URL как inline-SVG.
    pub qr_svg: String,
}

/// Статус канала для UI (команда `duoleaf_link_status`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DuoleafLinkStatus {
    /// Запущен ли сервер канала.
    pub running: bool,
    /// Порт слушателя (при запущенном канале).
    pub port: Option<u16>,
    /// Метка машины для страницы устройства.
    pub host: String,
    /// Текущий корень песочницы (при запущенном канале).
    pub root: Option<String>,
    /// Короткий код сопряжения телевизора (при запущенном канале).
    pub tv_pairing_code: Option<String>,
    /// Секунд с последнего авторизованного запроса устройства.
    pub idle_secs: u64,
    /// Кандидаты подключения (основной первым; QR у каждого свой).
    pub endpoints: Vec<DuoleafLinkEndpoint>,
    /// SHA-256 fingerprint leaf-сертификата канала (при запущенном канале).
    /// Показывается пользователю для step-up подтверждения на устройствое.
    pub tls_fingerprint: Option<String>,
}

/// Ошибка запуска канала.
#[derive(Debug, Clone, PartialEq)]
pub enum DuoleafLinkStartError {
    /// Канал уже запущен — сначала остановите.
    AlreadyRunning,
    /// Не найдено ни одного пригодного LAN-адреса для QR.
    NoNetwork,
    /// Указанный пользователем порт занят другим приложением.
    /// Типизированная (вместо общей `StartFailed`), чтобы фронт показал
    /// точную подсказку «очистите поле порта» — паттерн `PORT_IN_USE`
    /// из proc_mix `http_server`.
    PortInUse { port: u16 },
    /// Фиксированный порт вне допустимого пользовательского диапазона.
    /// `None`/0 (авто) не попадает сюда.
    InvalidPort { port: u16 },
    /// Не удалось забиндить слушателя (порт занят и т.п.).
    StartFailed(String),
}

impl std::fmt::Display for DuoleafLinkStartError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DuoleafLinkStartError::AlreadyRunning => f.write_str("канал Duoleaf Link уже запущен"),
            DuoleafLinkStartError::NoNetwork => f.write_str("не найден LAN-адрес для QR-кода"),
            DuoleafLinkStartError::PortInUse { port } => write!(
                f,
                "порт {port} занят другим приложением — очистите поле порта, чтобы ОС выбрала свободный"
            ),
            DuoleafLinkStartError::InvalidPort { port } => write!(
                f,
                "порт {port} вне диапазона 1024–65535; очистите поле для авто-порта"
            ),
            DuoleafLinkStartError::StartFailed(m) => write!(f, "не удалось запустить сервер: {m}"),
        }
    }
}

impl std::error::Error for DuoleafLinkStartError {}

/// Активная сессия канала.
struct Running {
    state: Arc<ServerState>,
    shutdown: CancellationToken,
    port: u16,
    endpoints: Vec<DuoleafLinkEndpoint>,
    /// SHA-256 fingerprint leaf-сертификата текущего канала.
    tls_fingerprint: String,
    /// Код сопряжения телевизора текущего канала.
    tv_pairing_code: String,
    /// Задача сервера: `stop()` ждёт её завершения — к моменту возврата порт
    /// уже освобождён, и повторный старт на тот же порт не гоняется с
    /// умирающим слушателем (заимствовано из proc_mix `http_server`).
    serve: tokio::task::JoinHandle<std::io::Result<()>>,
    /// Живой mDNS-анонс (`duoleaf.local` + `_duoleaf._tcp`); `None` —
    /// респондер недоступен (best-effort).
    mdns: Option<mdns::MdnsAnnouncer>,
}

/// Управляемое состояние канала Duoleaf Link (одна активная сессия максимум).
///
/// `Arc<Mutex<…>>`, а не `&mut self`: idle-часы асинхронно очищают сессию по
/// автостопу, concurrently с командами `start`/`stop`/`status`.
#[derive(Default)]
pub struct DuoleafLinkService {
    inner: Arc<Mutex<Option<Running>>>,
}

impl DuoleafLinkService {
    /// Строит сервис без активной сессии.
    #[must_use]
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
        }
    }

    /// Запускает канал с реальными LAN-кандидатами и штатным idle-таймаутом.
    ///
    /// `port` — фиксированный порт слушателя (`None`/0 — ОС выбирает свободный
    /// сама; см. frontend `DEFAULT_DUOLEAF_LINK_PORT`).
    ///
    /// # Errors
    /// См. [`DuoleafLinkStartError`] (`StartFailed` — в т.ч. порт занят).
    pub async fn start(
        &self,
        root: PathBuf,
        events: EventSink,
        port: Option<u16>,
    ) -> Result<DuoleafLinkStatus, DuoleafLinkStartError> {
        self.start_with(
            root,
            events,
            port,
            &net::lan_ipv4_candidates(),
            IDLE_TIMEOUT,
            IDLE_CHECK_INTERVAL,
        )
        .await
    }

    /// Запуск с фиксированными кандидатами и таймаутами (изолированность
    /// тестов: без реальной сети и без 15-минутного ожидания автостопа).
    ///
    /// # Errors
    /// См. [`DuoleafLinkStartError`].
    // Внутренний test-seam: параметры образуют один договор старта; struct
    // не добавил бы гарантий, но усложнил бы все сценарии интеграционных тестов.
    #[allow(clippy::too_many_arguments)]
    async fn start_with(
        &self,
        root: PathBuf,
        events: EventSink,
        port: Option<u16>,
        candidates: &[IpAddr],
        idle_timeout: Duration,
        idle_check: Duration,
    ) -> Result<DuoleafLinkStatus, DuoleafLinkStartError> {
        let mut guard = self.inner.lock().await;
        if guard.is_some() {
            return Err(DuoleafLinkStartError::AlreadyRunning);
        }
        if candidates.is_empty() {
            return Err(DuoleafLinkStartError::NoNetwork);
        }
        // `None`/0 = auto. Фиксированный пользовательский порт обязан быть
        // непривилегированным — паттерн `INVALID_PORT` из proc_mix.
        if let Some(p) = port {
            if p != 0 && p < 1024 {
                return Err(DuoleafLinkStartError::InvalidPort { port: p });
            }
        }
        // Один слушатель на 0.0.0.0 обслуживает все кандидаты: порт общий,
        // QR различаются только IP-хостом. Порт 0 = ОС выбирает свободный.
        let listener = TcpListener::bind(("0.0.0.0", port.unwrap_or(0)))
            .await
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::AddrInUse {
                    DuoleafLinkStartError::PortInUse {
                        port: port.unwrap_or(0),
                    }
                } else {
                    DuoleafLinkStartError::StartFailed(format!("порт {:#?}: {e}", port))
                }
            })?;
        let port = listener
            .local_addr()
            .map_err(|e| DuoleafLinkStartError::StartFailed(e.to_string()))?
            .port();

        // Токен ротируется на каждый старт: прошедшая сессия не переживает рестарт.
        let token = SessionToken::generate();
        let endpoints = build_endpoints(candidates, port, &token)?;
        let tv_pairing_code = token.tv_pairing_code();

        let state = ServerState::new(
            ServerConfig {
                root,
                token,
                max_upload_bytes: None,
                max_concurrent_uploads: MAX_CONCURRENT_UPLOADS,
                // Host-gate (DNS-rebinding): разрешены только адреса, на
                // которых сервер анонсирован; loopback дописывается в
                // `ServerState::new`.
                allowed_hosts: candidates.iter().map(ToString::to_string).collect(),
                // Журнал запросов (рядом с CA-файлами); недоступный home —
                // без журнала, каналу он не нужен для работы.
                request_log: dirs::home_dir()
                    .map(|h| h.join(".config/duoleaf/duoleaf-link-requests.log")),
            },
            events,
        );
        let shutdown = CancellationToken::new();

        let serve_state = state.clone();
        let serve_shutdown = shutdown.clone();
        // TLS-материал: CA на машину + leaf на старт, SAN=локальные LAN-IP.
        let tls = match crate::core::duoleaf_link::tls::load_or_create_ca() {
            Ok(ca) => ca
                .issue_leaf(candidates)
                .map_err(|e| DuoleafLinkStartError::StartFailed(format!("TLS: {e}")))?,
            Err(e) => {
                return Err(DuoleafLinkStartError::StartFailed(format!("TLS CA: {e}")));
            }
        };
        let tls_fingerprint = tls.leaf_fingerprint_sha256.clone();
        let serve_task: tokio::task::JoinHandle<std::io::Result<()>> =
            tokio::spawn(server::serve(listener, serve_state, serve_shutdown, tls));

        // mDNS-анонс (best-effort): `duoleaf.local` → LAN IPv4 + сервис
        // `_duoleaf._tcp`. Недоступный респондер не мешает каналу.
        let mdns_announcer =
            mdns::routable_lan_v4(candidates).and_then(|v4| mdns::MdnsAnnouncer::start(v4, port));

        // Idle-часы: закрывают канал по длительному отсутствию активности
        // устройства и очищают сессию — окно открытого HTTP в LAN сокращается.
        let idle_inner = self.inner.clone();
        let idle_state = state.clone();
        let idle_shutdown = shutdown.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = tokio::time::sleep(idle_check) => {}
                    _ = idle_shutdown.cancelled() => break,
                }
                if idle_state.idle_secs() >= idle_timeout.as_secs() {
                    idle_state.emit_public(DuoleafLinkEvent::Stopped {
                        reason: StopReason::Idle,
                    });
                    // Как и в `stop()`: goodbye до закрытия сокета, затем ждём
                    // фактического завершения сервера.
                    if let Some(r) = idle_inner.lock().await.take() {
                        if let Some(m) = r.mdns {
                            m.stop();
                        }
                        r.shutdown.cancel();
                        let _ = r.serve.await;
                    }
                    break;
                }
            }
        });

        let status = DuoleafLinkStatus {
            running: true,
            port: Some(port),
            host: net::host_label(),
            root: Some(state.root().await.to_string_lossy().into_owned()),
            tv_pairing_code: Some(tv_pairing_code.clone()),
            idle_secs: state.idle_secs(),
            endpoints: endpoints.clone(),
            tls_fingerprint: Some(tls_fingerprint.clone()),
        };
        *guard = Some(Running {
            state,
            shutdown,
            port,
            endpoints,
            tls_fingerprint,
            tv_pairing_code,
            serve: serve_task,
            mdns: mdns_announcer,
        });
        Ok(status)
    }

    /// Останавливает канал вручную. `false` — канал и так не был запущен
    /// (идемпотентность: повторный стоп не ошибка).
    pub async fn stop(&self) -> bool {
        let mut guard = self.inner.lock().await;
        match guard.take() {
            Some(r) => {
                r.state.clear_device_dir().await;
                r.state.emit_public(DuoleafLinkEvent::Stopped {
                    reason: StopReason::Manual,
                });
                // Goodbye-анонс уходит ДО закрытия сокета — кэши соседей
                // истекают сразу (порядок proc_mix `http_server`).
                if let Some(m) = r.mdns {
                    m.stop();
                }
                r.shutdown.cancel();
                // Ждём фактического завершения сервера: после возврата stop()
                // порт гарантированно свободен (см. `Running.serve`).
                let _ = r.serve.await;
                true
            }
            None => false,
        }
    }

    /// Последний снимок листинга расшаренной папки устройства.
    /// `None` — устройство ещё не расшарил папку (или канал остановлен).
    #[must_use]
    pub async fn device_dir(&self) -> Option<server::DeviceDirSnapshot> {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(r) => r.state.device_dir().await,
            None => None,
        }
    }

    /// Запрашивает файл у устройства и ждёт его стрим обратно.
    ///
    /// `path` — относительный путь внутри расшаренного дерева (`sub/file.txt`
    /// или `file.txt`). Проверка пути локальная (без `..`, абсолютных,
    /// backslash); факт существования файла проверяет устройство: если файл
    /// не найден, ответ не придёт и сработает таймаут
    /// [`server::DEVICE_FETCH_TIMEOUT`].
    ///
    /// # Errors
    /// Строка-сообщение: канал не запущен, путь небезопасен, устройство не
    /// расшарил папку, таймаут ответа.
    pub async fn fetch_device_file(&self, path: &str) -> Result<Vec<u8>, String> {
        // Локальная санитизация пути: относительный, без `..`, backslash.
        let trimmed = path.trim().trim_start_matches('/');
        if trimmed.is_empty()
            || trimmed.split('/').any(|seg| seg == ".." || seg.is_empty())
            || trimmed.contains('\\')
        {
            return Err(format!("недопустимый путь: {path}"));
        }
        let guard = self.inner.lock().await;
        let state = match guard.as_ref() {
            Some(r) => r.state.clone(),
            None => return Err("канал Duoleaf Link не запущен".into()),
        };
        drop(guard);

        if state.device_dir().await.is_none() {
            return Err("устройство не расшарил папку".into());
        }

        let request_id = server::random_id_public();
        let rx = state.register_fetch(request_id.clone());
        // Устройство не получает Tauri-события ПК — задание доставляется через
        // poll-очередь (`GET /api/device/poll`); событие эмитится только для
        // UI ПК (список трансферов).
        state.queue_device_job(server::DeviceJob {
            request_id: request_id.clone(),
            path: trimmed.to_string(),
        });
        state.emit(DuoleafLinkEvent::DeviceFileRequested {
            request_id,
            path: trimmed.to_string(),
        });
        match tokio::time::timeout(server::DEVICE_FETCH_TIMEOUT, rx).await {
            Ok(Ok(bytes)) => Ok(bytes),
            Ok(Err(_)) => Err("устройство сбросил канал при передаче файла".into()),
            Err(_) => Err("устройство не ответил на запрос файла (таймаут)".into()),
        }
    }

    /// Текущий статус канала.
    #[must_use]
    pub async fn status(&self) -> DuoleafLinkStatus {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            None => DuoleafLinkStatus {
                running: false,
                port: None,
                host: net::host_label(),
                root: None,
                tv_pairing_code: None,
                idle_secs: 0,
                endpoints: Vec::new(),
                tls_fingerprint: None,
            },
            Some(r) => DuoleafLinkStatus {
                running: true,
                port: Some(r.port),
                host: net::host_label(),
                root: Some(r.state.root().await.to_string_lossy().into_owned()),
                tv_pairing_code: Some(r.tv_pairing_code.clone()),
                idle_secs: r.state.idle_secs(),
                endpoints: r.endpoints.clone(),
                tls_fingerprint: Some(r.tls_fingerprint.clone()),
            },
        }
    }

    /// Подменяет корень песочницы на лету (QR/токен/порт не меняются).
    /// Валидация существования директории — на вызывающем (команда).
    /// `false` — канал не запущен.
    pub async fn set_root(&self, root: PathBuf) -> bool {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(r) => {
                r.state.set_root(root).await;
                true
            }
            None => false,
        }
    }
}

/// Строит эндпоинты с URL и QR для каждого кандидата + mDNS-имя
/// `duoleaf.local` последним (SAN `duoleaf.local` есть в leaf, см. `tls.rs`;
/// анонс A-записи — `mdns::MdnsAnnouncer`).
fn build_endpoints(
    candidates: &[IpAddr],
    port: u16,
    token: &SessionToken,
) -> Result<Vec<DuoleafLinkEndpoint>, DuoleafLinkStartError> {
    let mut endpoints = candidates
        .iter()
        .map(|ip| {
            let url = format!("https://{ip}:{port}/#tk={}", token.as_str());
            let qr_svg =
                qr_svg(&url).map_err(|e| DuoleafLinkStartError::StartFailed(format!("QR: {e}")))?;
            Ok(DuoleafLinkEndpoint {
                ip: ip.to_string(),
                port,
                url,
                qr_svg,
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    let url = format!(
        "https://{}:{port}/#tk={}",
        mdns::MDNS_HOST_LABEL,
        token.as_str()
    );
    let qr_svg =
        qr_svg(&url).map_err(|e| DuoleafLinkStartError::StartFailed(format!("QR: {e}")))?;
    endpoints.push(DuoleafLinkEndpoint {
        ip: mdns::MDNS_HOST_LABEL.to_string(),
        port,
        url,
        qr_svg,
    });
    Ok(endpoints)
}

/// Рендерит QR-код URL как inline-SVG (тёмные модули на белом).
///
/// XML-декларация крейта отрезается: строка встраивается в HTML напрямую
/// (`<?xml …>` внутри HTML-документа — bogus-comment, работать будет, но
/// мусорный узел не нужен).
fn qr_svg(url: &str) -> Result<String, qrcode::types::QrError> {
    const XML_DECL: &str = r#"<?xml version="1.0" standalone="yes"?>"#;
    let code = qrcode::QrCode::new(url.as_bytes())?;
    let full = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(QR_SIZE, QR_SIZE)
        .dark_color(qrcode::render::svg::Color("#000000"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .build();
    Ok(full.strip_prefix(XML_DECL).unwrap_or(&full).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::collections::HashMap;
    use std::sync::Mutex as StdMutex;
    use std::time::Instant;

    use crate::core::duoleaf_link::server::DuoleafLinkEvent;

    type EventLog = Arc<StdMutex<Vec<DuoleafLinkEvent>>>;

    fn log_sink() -> (EventSink, EventLog) {
        let log: EventLog = Arc::new(StdMutex::new(Vec::new()));
        let sink_log = log.clone();
        (
            Arc::new(move |e| sink_log.lock().expect("лог событий").push(e)),
            log,
        )
    }

    /// Пытается прочитать `GET https://127.0.0.1:{port}/` — страница
    /// отдаётся без токена.
    ///
    /// HTTPS: канал работает только по TLS (self-signed сертификат), поэтому
    /// клиент обязан принимать невалидный сертификат
    /// (`danger_accept_invalid_certs`).
    async fn fetch_page(port: u16) -> reqwest::Result<String> {
        let client = reqwest::Client::builder()
            .danger_accept_invalid_certs(true)
            .build()?;
        client
            .get(format!("https://127.0.0.1:{port}/"))
            .send()
            .await?
            .text()
            .await
    }

    /// Поллинг async-пробы до истинности (5 с, шаг 20 мс): события канала
    /// приходят асинхронно относительно действий вызывающего.
    async fn wait_until<F, Fut>(mut probe: F) -> bool
    where
        F: FnMut() -> Fut,
        Fut: std::future::Future<Output = bool>,
    {
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if probe().await {
                return true;
            }
            if Instant::now() >= deadline {
                return false;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    const TEST_IPS: &[IpAddr] = &[IpAddr::V4(std::net::Ipv4Addr::new(192, 168, 1, 42))];

    #[tokio::test]
    async fn start_reports_running_with_endpoints_and_qr() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        let status = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                None,
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect("старт с валидными кандидатами");
        assert!(status.running);
        // Кандидат LAN IP + mDNS-имя duoleaf.local последним.
        assert_eq!(status.endpoints.len(), 2);
        let ep = &status.endpoints[0];
        assert_eq!(ep.ip, "192.168.1.42");
        assert_eq!(ep.port, status.port.expect("порт задан"));
        assert!(ep
            .url
            .starts_with(&format!("https://192.168.1.42:{}/#tk=", ep.port)));
        assert!(
            ep.url
                .ends_with(|c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_'),
            "токен base64url в фрагменте: {}",
            ep.url
        );
        assert!(ep.qr_svg.starts_with("<svg"), "QR — inline SVG");
        // mDNS-endpoint: то же имя, что анонсируется и в SAN leaf.
        let mdns_ep = status.endpoints.last().expect("duoleaf.local endpoint");
        assert_eq!(mdns_ep.ip, "duoleaf.local");
        assert!(mdns_ep
            .url
            .starts_with(&format!("https://duoleaf.local:{}/#tk=", ep.port)));
        let root = status.root.expect("корень в статусе");
        assert!(
            PathBuf::from(&root).file_name() == tmp.path().file_name(),
            "корень песочницы в статусе: {root}"
        );
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn second_start_is_already_running() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        svc.start_with(
            tmp.path().to_path_buf(),
            events.clone(),
            None,
            TEST_IPS,
            IDLE_TIMEOUT,
            IDLE_CHECK_INTERVAL,
        )
        .await
        .expect("первый старт");
        let err = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                None,
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect_err("повторный старт отклонён");
        assert_eq!(err, DuoleafLinkStartError::AlreadyRunning);
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn no_candidates_is_no_network() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        let err = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                Some(46000),
                &[],
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect_err("пустые кандидаты");
        assert_eq!(err, DuoleafLinkStartError::NoNetwork);
        assert!(!svc.status().await.running);
    }

    #[tokio::test]
    async fn invalid_fixed_port_is_typed_error() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        let err = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                Some(80),
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect_err("порт 80 обязан быть отклонён");
        assert_eq!(err, DuoleafLinkStartError::InvalidPort { port: 80 });
        assert!(!svc.status().await.running);
    }

    #[tokio::test]
    async fn stop_closes_port_and_emits_manual_event() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, log) = log_sink();
        let svc = DuoleafLinkService::new();
        let status = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                None,
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect("старт");
        let port = status.port.expect("порт");

        let page = fetch_page(port).await.expect("порт слушает до стопа");
        assert!(
            page.contains("Duoleaf Link"),
            "страница отдаётся: {page:.60}"
        );

        assert!(svc.stop().await, "первый стоп действителен");
        assert!(!svc.stop().await, "повторный стоп идемпотентен");
        assert!(!svc.status().await.running);

        let closed = wait_until(|| async { fetch_page(port).await.is_err() }).await;
        assert!(closed, "порт закрыт после стопа");

        let log = log.lock().expect("лог событий");
        assert!(
            log.iter().any(|e| matches!(
                e,
                DuoleafLinkEvent::Stopped {
                    reason: StopReason::Manual
                }
            )),
            "событие stopped(manual): {log:?}"
        );
    }

    #[tokio::test]
    async fn restart_rotates_token_and_port() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        let first = svc
            .start_with(
                tmp.path().to_path_buf(),
                events.clone(),
                None,
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect("первый старт");
        let _ = svc.stop().await;
        let second = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                None,
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect("рестарт после стопа");
        assert_ne!(
            first.endpoints[0].url, second.endpoints[0].url,
            "токен ротирован"
        );
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn explicit_port_is_bound_and_busy_port_fails_start() {
        // Пользовательский порт из диалога: слушатель обязан биндиться именно
        // на него; если порт занят чем-то другим — честная ошибка старта,
        // а не молчаливый откат на случайный порт. Свободный порт получаем от
        // ОС (bind 0) и сразу отпускаем: соединений на нём не было, значит
        // TIME_WAIT невозможен и порт гарантированно свободен.
        let probe = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = probe.local_addr().unwrap().port();
        drop(probe);

        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        let status = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                Some(port),
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect("старт на указанном порту");
        assert_eq!(status.port, Some(port), "биндится указанный порт");
        assert!(
            status.endpoints.iter().all(|ep| ep.port == port),
            "все эндпоинты на указанном порту"
        );

        // Второй сервис на тот же порт — типизированная PortInUse, не success.
        let (events2, _log2) = log_sink();
        let svc2 = DuoleafLinkService::new();
        let err = svc2
            .start_with(
                tmp.path().to_path_buf(),
                events2,
                Some(port),
                TEST_IPS,
                IDLE_TIMEOUT,
                IDLE_CHECK_INTERVAL,
            )
            .await
            .expect_err("занятый порт — ошибка старта");
        assert_eq!(
            err,
            DuoleafLinkStartError::PortInUse { port },
            "занятый порт — типизированная ошибка с портом"
        );
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn set_root_changes_status_root_live() {
        let tmp_a = tempfile::tempdir().unwrap();
        let tmp_b = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = DuoleafLinkService::new();
        svc.start_with(
            tmp_a.path().to_path_buf(),
            events,
            None,
            TEST_IPS,
            IDLE_TIMEOUT,
            IDLE_CHECK_INTERVAL,
        )
        .await
        .expect("старт");
        assert!(svc.set_root(tmp_b.path().to_path_buf()).await);
        let root = svc.status().await.root.expect("корень задан");
        assert!(
            root.contains(tmp_b.path().file_name().unwrap().to_string_lossy().as_ref()),
            "корень подменён: {root}"
        );
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn set_root_without_running_session_is_noop() {
        let tmp = tempfile::tempdir().unwrap();
        let svc = DuoleafLinkService::new();
        assert!(!svc.set_root(tmp.path().to_path_buf()).await);
    }

    #[tokio::test]
    async fn idle_autostop_closes_channel_and_emits_idle_event() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, log) = log_sink();
        let svc = DuoleafLinkService::new();
        let status = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
                None,
                TEST_IPS,
                Duration::from_millis(50),
                Duration::from_millis(10),
            )
            .await
            .expect("старт");
        let port = status.port.expect("порт");

        assert!(
            wait_until(|| async { !svc.status().await.running }).await,
            "канал остановлен idle-часами"
        );
        assert!(
            wait_until(|| async { fetch_page(port).await.is_err() }).await,
            "порт закрыт автостопом"
        );
        assert!(
            wait_until(|| async {
                log.lock().expect("лог событий").iter().any(|e| {
                    matches!(
                        e,
                        DuoleafLinkEvent::Stopped {
                            reason: StopReason::Idle
                        }
                    )
                })
            })
            .await,
            "событие stopped(idle)"
        );
    }

    #[tokio::test]
    async fn status_serializes_camel_case() {
        let status = DuoleafLinkStatus {
            running: true,
            port: Some(8080),
            host: "pc".into(),
            root: Some("/tmp/x".into()),
            tv_pairing_code: Some("ABCD-EFGH".into()),
            idle_secs: 3,
            endpoints: vec![DuoleafLinkEndpoint {
                ip: "192.168.0.2".into(),
                port: 8080,
                url: "https://192.168.0.2:8080/#tk=abc".into(),
                qr_svg: "<svg/>".into(),
            }],
            tls_fingerprint: Some("a".repeat(64)),
        };
        let json = serde_json::to_string(&status).unwrap();
        for key in [
            "\"running\":true",
            "\"port\":8080",
            "\"idleSecs\":3",
            "\"tvPairingCode\":\"ABCD-EFGH\"",
            "\"qrSvg\":\"<svg/>\"",
        ] {
            assert!(json.contains(key), "нет {key} в {json}");
        }
        // camelCase проверяется точным разбором, а не подстроками.
        let parsed: HashMap<String, serde_json::Value> = serde_json::from_str(&json).unwrap();
        assert!(parsed.contains_key("endpoints"));
    }
}
