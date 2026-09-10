//! Фасад Phone Link: жизненный цикл HTTP-сервера канала.
//!
//! Владеет единственной активной сессией канала ([`Running`]): биндит
//! слушатель (один порт на все LAN-кандидаты — QR различаются только хостом),
//! генерирует свежий токен на каждый старт, поднимает idle-часы для автостопа
//! и строит [`PhoneLinkStatus`] с эндпоинтами и QR-SVG для UI.
//!
//! Сервис никогда не стартует сам — только явным вызовом `start` из команды
//! `phone_link_start` (opt-in, см. план «передача-файлов-телефон-пк»).

use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use super::net;
use super::server::{self, EventSink, PhoneLinkEvent, ServerConfig, ServerState, StopReason};
use super::token::SessionToken;

/// Idle-автостоп: 15 минут без авторизованных запросов закрывают канал.
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(15 * 60);

/// Период опроса idle-часов.
const IDLE_CHECK_INTERVAL: Duration = Duration::from_secs(30);

/// Максимум одновременных upload телефона (семафор сервера).
const MAX_CONCURRENT_UPLOADS: usize = 4;

/// Сторона QR-изображения в пикселях (тёмный на белом всегда — сканируемость
/// камерой не должна зависеть от темы ПК).
const QR_SIZE: u32 = 256;

/// Один адрес подключения телефона: `http://<ip>:<порт>/#tk=<токен>` + QR.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PhoneLinkEndpoint {
    /// IPv4-адрес машины в LAN.
    pub ip: String,
    /// Порт слушателя.
    pub port: u16,
    /// Полный URL для телефона (токен — в фрагменте, не уходит в запросы).
    pub url: String,
    /// QR-код URL как inline-SVG.
    pub qr_svg: String,
}

/// Статус канала для UI (команда `phone_link_status`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PhoneLinkStatus {
    /// Запущен ли сервер канала.
    pub running: bool,
    /// Порт слушателя (при запущенном канале).
    pub port: Option<u16>,
    /// Метка машины для страницы телефона.
    pub host: String,
    /// Текущий корень песочницы (при запущенном канале).
    pub root: Option<String>,
    /// Секунд с последнего авторизованного запроса телефона.
    pub idle_secs: u64,
    /// Кандидаты подключения (основной первым; QR у каждого свой).
    pub endpoints: Vec<PhoneLinkEndpoint>,
    /// SHA-256 fingerprint leaf-сертификата канала (при запущенном канале).
    /// Показывается пользователю для step-up подтверждения на телефоне.
    pub tls_fingerprint: Option<String>,
}

/// Ошибка запуска канала.
#[derive(Debug, Clone, PartialEq)]
pub enum PhoneLinkStartError {
    /// Канал уже запущен — сначала остановите.
    AlreadyRunning,
    /// Не найдено ни одного пригодного LAN-адреса для QR.
    NoNetwork,
    /// Не удалось забиндить слушателя (порт занят и т.п.).
    StartFailed(String),
}

impl std::fmt::Display for PhoneLinkStartError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PhoneLinkStartError::AlreadyRunning => f.write_str("канал Phone Link уже запущен"),
            PhoneLinkStartError::NoNetwork => f.write_str("не найден LAN-адрес для QR-кода"),
            PhoneLinkStartError::StartFailed(m) => write!(f, "не удалось запустить сервер: {m}"),
        }
    }
}

impl std::error::Error for PhoneLinkStartError {}

/// Активная сессия канала.
struct Running {
    state: Arc<ServerState>,
    shutdown: CancellationToken,
    port: u16,
    endpoints: Vec<PhoneLinkEndpoint>,
    /// SHA-256 fingerprint leaf-сертификата текущего канала.
    tls_fingerprint: String,
}

/// Управляемое состояние канала Phone Link (одна активная сессия максимум).
///
/// `Arc<Mutex<…>>`, а не `&mut self`: idle-часы асинхронно очищают сессию по
/// автостопу, concurrently с командами `start`/`stop`/`status`.
#[derive(Default)]
pub struct PhoneLinkService {
    inner: Arc<Mutex<Option<Running>>>,
}

impl PhoneLinkService {
    /// Строит сервис без активной сессии.
    #[must_use]
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
        }
    }

    /// Запускает канал с реальными LAN-кандидатами и штатным idle-таймаутом.
    ///
    /// # Errors
    /// См. [`PhoneLinkStartError`].
    pub async fn start(
        &self,
        root: PathBuf,
        events: EventSink,
    ) -> Result<PhoneLinkStatus, PhoneLinkStartError> {
        self.start_with(root, events, &net::lan_ipv4_candidates(), IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
    }

    /// Запуск с фиксированными кандидатами и таймаутами (изолированность
    /// тестов: без реальной сети и без 15-минутного ожидания автостопа).
    ///
    /// # Errors
    /// См. [`PhoneLinkStartError`].
    async fn start_with(
        &self,
        root: PathBuf,
        events: EventSink,
        candidates: &[IpAddr],
        idle_timeout: Duration,
        idle_check: Duration,
    ) -> Result<PhoneLinkStatus, PhoneLinkStartError> {
        let mut guard = self.inner.lock().await;
        if guard.is_some() {
            return Err(PhoneLinkStartError::AlreadyRunning);
        }
        if candidates.is_empty() {
            return Err(PhoneLinkStartError::NoNetwork);
        }
        // Один слушатель на 0.0.0.0 обслуживает все кандидаты: порт общий,
        // QR различаются только IP-хостом.
        let listener = TcpListener::bind(("0.0.0.0", 0))
            .await
            .map_err(|e| PhoneLinkStartError::StartFailed(e.to_string()))?;
        let port = listener
            .local_addr()
            .map_err(|e| PhoneLinkStartError::StartFailed(e.to_string()))?
            .port();

        // Токен ротируется на каждый старт: прошедшая сессия не переживает рестарт.
        let token = SessionToken::generate();
        let endpoints = build_endpoints(candidates, port, &token)?;

        let state = ServerState::new(
            ServerConfig {
                root,
                token,
                max_upload_bytes: None,
                max_concurrent_uploads: MAX_CONCURRENT_UPLOADS,
            },
            events,
        );
        let shutdown = CancellationToken::new();

        let serve_state = state.clone();
        let serve_shutdown = shutdown.clone();
        // TLS-материал: CA на машину + leaf на старт, SAN=локальные LAN-IP.
        let tls = match crate::core::phone_link::tls::load_or_create_ca() {
            Ok(ca) => ca
                    .issue_leaf(candidates)
                    .map_err(|e| PhoneLinkStartError::StartFailed(format!("TLS: {e}")))?,
            Err(e) => {
                return Err(PhoneLinkStartError::StartFailed(format!(
                    "TLS CA: {e}"
                )));
            }
        };
        let tls_fingerprint = tls.leaf_fingerprint_sha256.clone();
        tokio::spawn(async move {
            // Сбой цикла обслуживания не роняет приложение; канал молча
            // завершается (UI видит это по статусу/событию stopped).
            let _ = server::serve(listener, serve_state, serve_shutdown, tls).await;
        });

        // Idle-часы: закрывают канал по длительному отсутствию активности
        // телефона и очищают сессию — окно открытого HTTP в LAN сокращается.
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
                    idle_state.emit_public(PhoneLinkEvent::Stopped { reason: StopReason::Idle });
                    idle_shutdown.cancel();
                    *idle_inner.lock().await = None;
                    break;
                }
            }
        });

        let status = PhoneLinkStatus {
            running: true,
            port: Some(port),
            host: net::host_label(),
            root: Some(state.root().await.to_string_lossy().into_owned()),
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
        });
        Ok(status)
    }

    /// Останавливает канал вручную. `false` — канал и так не был запущен
    /// (идемпотентность: повторный стоп не ошибка).
    pub async fn stop(&self) -> bool {
        let mut guard = self.inner.lock().await;
        match guard.take() {
            Some(r) => {
                r.state.clear_phone_dir().await;
                r.state
                    .emit_public(PhoneLinkEvent::Stopped { reason: StopReason::Manual });
                r.shutdown.cancel();
                true
            }
            None => false,
        }
    }

    /// Последний снимок листинга расшаренной папки телефона.
    /// `None` — телефон ещё не расшарил папку (или канал остановлен).
    #[must_use]
    pub async fn phone_dir(&self) -> Option<server::PhoneDirSnapshot> {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(r) => r.state.phone_dir().await,
            None => None,
        }
    }

    /// Запрашивает файл у телефона и ждёт его стрим обратно.
    ///
    /// `path` — относительный путь внутри расшаренного дерева (`sub/file.txt`
    /// или `file.txt`). Проверка пути локальная (без `..`, абсолютных,
    /// backslash); факт существования файла проверяет телефон: если файл
    /// не найден, ответ не придёт и сработает таймаут
    /// [`server::PHONE_FETCH_TIMEOUT`].
    ///
    /// # Errors
    /// Строка-сообщение: канал не запущен, путь небезопасен, телефон не
    /// расшарил папку, таймаут ответа.
    pub async fn fetch_phone_file(&self, path: &str) -> Result<Vec<u8>, String> {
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
            None => return Err("канал Phone Link не запущен".into()),
        };
        drop(guard);

        if state.phone_dir().await.is_none() {
            return Err("телефон не расшарил папку".into());
        }

        let request_id = server::random_id_public();
        let rx = state.register_fetch(request_id.clone());
        // Телефон не получает Tauri-события ПК — задание доставляется через
        // poll-очередь (`GET /api/phone/poll`); событие эмитится только для
        // UI ПК (список трансферов).
        state.queue_phone_job(server::PhoneJob {
            request_id: request_id.clone(),
            path: trimmed.to_string(),
        });
        state.emit(PhoneLinkEvent::PhoneFileRequested {
            request_id,
            path: trimmed.to_string(),
        });
        match tokio::time::timeout(server::PHONE_FETCH_TIMEOUT, rx).await {
            Ok(Ok(bytes)) => Ok(bytes),
            Ok(Err(_)) => Err("телефон сбросил канал при передаче файла".into()),
            Err(_) => Err("телефон не ответил на запрос файла (таймаут)".into()),
        }
    }

    /// Текущий статус канала.
    #[must_use]
    pub async fn status(&self) -> PhoneLinkStatus {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            None => PhoneLinkStatus {
                running: false,
                port: None,
                host: net::host_label(),
                root: None,
                idle_secs: 0,
                endpoints: Vec::new(),
                tls_fingerprint: None,
            },
            Some(r) => PhoneLinkStatus {
                running: true,
                port: Some(r.port),
                host: net::host_label(),
                root: Some(r.state.root().await.to_string_lossy().into_owned()),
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

/// Строит эндпоинты с URL и QR для каждого кандидата.
fn build_endpoints(
    candidates: &[IpAddr],
    port: u16,
    token: &SessionToken,
) -> Result<Vec<PhoneLinkEndpoint>, PhoneLinkStartError> {
    candidates
        .iter()
        .map(|ip| {
            let url = format!("https://{ip}:{port}/#tk={}", token.as_str());
            let qr_svg = qr_svg(&url)
                .map_err(|e| PhoneLinkStartError::StartFailed(format!("QR: {e}")))?;
            Ok(PhoneLinkEndpoint {
                ip: ip.to_string(),
                port,
                url,
                qr_svg,
            })
        })
        .collect()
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

    use crate::core::phone_link::server::PhoneLinkEvent;

    type EventLog = Arc<StdMutex<Vec<PhoneLinkEvent>>>;

    fn log_sink() -> (EventSink, EventLog) {
        let log: EventLog = Arc::new(StdMutex::new(Vec::new()));
        let sink_log = log.clone();
        (Arc::new(move |e| sink_log.lock().expect("лог событий").push(e)), log)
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
        let svc = PhoneLinkService::new();
        let status = svc
            .start_with(tmp.path().to_path_buf(), events, TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect("старт с валидными кандидатами");
        assert!(status.running);
        assert_eq!(status.endpoints.len(), 1);
        let ep = &status.endpoints[0];
        assert_eq!(ep.ip, "192.168.1.42");
        assert_eq!(ep.port, status.port.expect("порт задан"));
        assert!(ep.url.starts_with(&format!("https://192.168.1.42:{}/#tk=", ep.port)));
        assert!(
            ep.url.ends_with(|c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_'),
            "токен base64url в фрагменте: {}",
            ep.url
        );
        assert!(ep.qr_svg.starts_with("<svg"), "QR — inline SVG");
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
        let svc = PhoneLinkService::new();
        svc.start_with(tmp.path().to_path_buf(), events.clone(), TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect("первый старт");
        let err = svc
            .start_with(tmp.path().to_path_buf(), events, TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect_err("повторный старт отклонён");
        assert_eq!(err, PhoneLinkStartError::AlreadyRunning);
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn no_candidates_is_no_network() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = PhoneLinkService::new();
        let err = svc
            .start_with(tmp.path().to_path_buf(), events, &[], IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect_err("пустые кандидаты");
        assert_eq!(err, PhoneLinkStartError::NoNetwork);
        assert!(!svc.status().await.running);
    }

    #[tokio::test]
    async fn stop_closes_port_and_emits_manual_event() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, log) = log_sink();
        let svc = PhoneLinkService::new();
        let status = svc
            .start_with(tmp.path().to_path_buf(), events, TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect("старт");
        let port = status.port.expect("порт");

        let page = fetch_page(port).await.expect("порт слушает до стопа");
        assert!(
            page.contains("Duoleaf Phone Link"),
            "страница отдаётся: {page:.60}"
        );

        assert!(svc.stop().await, "первый стоп действителен");
        assert!(!svc.stop().await, "повторный стоп идемпотентен");
        assert!(!svc.status().await.running);

        let closed = wait_until(|| async { fetch_page(port).await.is_err() }).await;
        assert!(closed, "порт закрыт после стопа");

        let log = log.lock().expect("лог событий");
        assert!(
            log.iter()
                .any(|e| matches!(e, PhoneLinkEvent::Stopped { reason: StopReason::Manual })),
            "событие stopped(manual): {log:?}"
        );
    }

    #[tokio::test]
    async fn restart_rotates_token_and_port() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = PhoneLinkService::new();
        let first = svc
            .start_with(tmp.path().to_path_buf(), events.clone(), TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect("первый старт");
        let _ = svc.stop().await;
        let second = svc
            .start_with(tmp.path().to_path_buf(), events, TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
            .await
            .expect("рестарт после стопа");
        assert_ne!(first.endpoints[0].url, second.endpoints[0].url, "токен ротирован");
        let _ = svc.stop().await;
    }

    #[tokio::test]
    async fn set_root_changes_status_root_live() {
        let tmp_a = tempfile::tempdir().unwrap();
        let tmp_b = tempfile::tempdir().unwrap();
        let (events, _log) = log_sink();
        let svc = PhoneLinkService::new();
        svc.start_with(tmp_a.path().to_path_buf(), events, TEST_IPS, IDLE_TIMEOUT, IDLE_CHECK_INTERVAL)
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
        let svc = PhoneLinkService::new();
        assert!(!svc.set_root(tmp.path().to_path_buf()).await);
    }

    #[tokio::test]
    async fn idle_autostop_closes_channel_and_emits_idle_event() {
        let tmp = tempfile::tempdir().unwrap();
        let (events, log) = log_sink();
        let svc = PhoneLinkService::new();
        let status = svc
            .start_with(
                tmp.path().to_path_buf(),
                events,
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
                log.lock()
                    .expect("лог событий")
                    .iter()
                    .any(|e| matches!(e, PhoneLinkEvent::Stopped { reason: StopReason::Idle }))
            })
            .await,
            "событие stopped(idle)"
        );
    }

    #[tokio::test]
    async fn status_serializes_camel_case() {
        let status = PhoneLinkStatus {
            running: true,
            port: Some(8080),
            host: "pc".into(),
            root: Some("/tmp/x".into()),
            idle_secs: 3,
            endpoints: vec![PhoneLinkEndpoint {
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
            "\"qrSvg\":\"<svg/>\"",
        ] {
            assert!(json.contains(key), "нет {key} в {json}");
        }
        // camelCase проверяется точным разбором, а не подстроками.
        let parsed: HashMap<String, serde_json::Value> = serde_json::from_str(&json).unwrap();
        assert!(parsed.contains_key("endpoints"));
    }
}
