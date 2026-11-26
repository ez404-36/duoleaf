//! Пул переиспользуемых SSH-сессий, keyed по alias.
//!
//! Обеспечивает: открытие/переиспользование/закрытие сессий, idle-timeout,
//! ограничение конкурентных SFTP-каналов через семафор. Reconnect выполняется
//! лениво: протухшую по idle сессию пул удаляет, следующий запрос открывает
//! новую через переданную фабрику.
//!
//! Логика тайм-аутов и переиспользования тестируется юнитами с фейковой
//! фабрикой; реальные russh-сессии — в интеграционных тестах.

use std::collections::HashMap;
use std::fmt;
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::{Mutex, Semaphore};

/// Конфигурация пула.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PoolConfig {
    /// Время простоя, после которого сессия считается протухшей.
    pub idle_timeout: Duration,
    /// Максимум одновременных SFTP-каналов на всю программу.
    pub max_concurrent_channels: usize,
}

impl Default for PoolConfig {
    fn default() -> Self {
        Self {
            idle_timeout: Duration::from_secs(300),
            max_concurrent_channels: 8,
        }
    }
}

/// Ошибка пула.
#[derive(Debug)]
pub enum PoolError {
    /// Фабрика не смогла открыть сессию.
    Open(String),
    /// Семафор закрыт (пул завершается).
    SemaphoreClosed,
}

impl fmt::Display for PoolError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PoolError::Open(msg) => write!(f, "не удалось открыть сессию: {msg}"),
            PoolError::SemaphoreClosed => write!(f, "пул завершается"),
        }
    }
}

impl std::error::Error for PoolError {}

/// Запись пула: сессия + время последнего использования.
struct Entry<S> {
    session: Arc<S>,
    last_used: Instant,
}

/// Пул сессий, обобщённый по типу сессии `S` для тестируемости.
///
/// В продакшне `S = SshConnection`. Фабрика `F` открывает новую сессию по
/// alias асинхронно.
pub struct SessionPool<S> {
    config: PoolConfig,
    sessions: Mutex<HashMap<String, Entry<S>>>,
    channel_semaphore: Arc<Semaphore>,
}

impl<S> fmt::Debug for SessionPool<S> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SessionPool")
            .field("config", &self.config)
            .field(
                "available_permits",
                &self.channel_semaphore.available_permits(),
            )
            .finish_non_exhaustive()
    }
}

impl<S> SessionPool<S> {
    /// Создаёт пул с указанной конфигурацией.
    #[must_use]
    pub fn new(config: PoolConfig) -> Self {
        Self {
            config,
            sessions: Mutex::new(HashMap::new()),
            channel_semaphore: Arc::new(Semaphore::new(config.max_concurrent_channels)),
        }
    }

    /// Возвращает существующую живую сессию или открывает новую через `factory`.
    ///
    /// Протухшие по idle сессии удаляются до попытки переиспользования
    /// (ленивый reconnect). `factory` вызывается только при отсутствии живой
    /// сессии.
    ///
    /// # Errors
    /// [`PoolError::Open`] если фабрика вернула ошибку.
    pub async fn get_or_connect<F, Fut, E>(
        &self,
        alias: &str,
        factory: F,
    ) -> Result<Arc<S>, PoolError>
    where
        F: FnOnce() -> Fut,
        Fut: std::future::Future<Output = Result<S, E>>,
        E: fmt::Display,
    {
        let now = Instant::now();
        {
            let mut guard = self.sessions.lock().await;
            // Удаляем протухшую запись, если есть.
            if let Some(entry) = guard.get(alias) {
                if now.duration_since(entry.last_used) >= self.config.idle_timeout {
                    guard.remove(alias);
                } else {
                    let entry = guard.get_mut(alias).expect("проверено выше");
                    entry.last_used = now;
                    return Ok(Arc::clone(&entry.session));
                }
            }
        }

        // Открываем новую сессию вне блокировки, чтобы не держать mutex во время I/O.
        let session = factory()
            .await
            .map_err(|e| PoolError::Open(e.to_string()))?;
        let session = Arc::new(session);

        let mut guard = self.sessions.lock().await;
        guard.insert(
            alias.to_string(),
            Entry {
                session: Arc::clone(&session),
                last_used: Instant::now(),
            },
        );
        Ok(session)
    }

    /// Возвращает уже открытую сессию, если она есть и не протухла.
    pub async fn get(&self, alias: &str) -> Option<Arc<S>> {
        let now = Instant::now();
        let mut guard = self.sessions.lock().await;
        match guard.get_mut(alias) {
            Some(entry) if now.duration_since(entry.last_used) < self.config.idle_timeout => {
                entry.last_used = now;
                Some(Arc::clone(&entry.session))
            }
            _ => None,
        }
    }

    /// Закрывает (удаляет из пула) сессию по alias. Возвращает `true`, если была.
    pub async fn close(&self, alias: &str) -> bool {
        self.sessions.lock().await.remove(alias).is_some()
    }

    /// Удаляет все протухшие по idle сессии, возвращает их количество.
    pub async fn evict_idle(&self) -> usize {
        let now = Instant::now();
        let mut guard = self.sessions.lock().await;
        let before = guard.len();
        guard.retain(|_, e| now.duration_since(e.last_used) < self.config.idle_timeout);
        before - guard.len()
    }

    /// Количество сессий в пуле (включая ещё не вытесненные протухшие).
    pub async fn len(&self) -> usize {
        self.sessions.lock().await.len()
    }

    /// Пуст ли пул.
    pub async fn is_empty(&self) -> bool {
        self.sessions.lock().await.is_empty()
    }

    /// Захватывает разрешение на открытие SFTP-канала (ограничение
    /// конкурентности). Держите permit на время операции.
    ///
    /// # Errors
    /// [`PoolError::SemaphoreClosed`] если пул завершается.
    pub async fn acquire_channel_permit(
        &self,
    ) -> Result<tokio::sync::OwnedSemaphorePermit, PoolError> {
        Arc::clone(&self.channel_semaphore)
            .acquire_owned()
            .await
            .map_err(|_| PoolError::SemaphoreClosed)
    }

    /// Текущее число доступных разрешений на каналы.
    #[must_use]
    pub fn available_channel_permits(&self) -> usize {
        self.channel_semaphore.available_permits()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Фейковая сессия для юнит-тестов пула.
    #[derive(Debug, PartialEq, Eq)]
    struct FakeSession {
        id: usize,
    }

    fn short_idle() -> PoolConfig {
        PoolConfig {
            idle_timeout: Duration::from_millis(50),
            max_concurrent_channels: 2,
        }
    }

    #[tokio::test]
    async fn opens_new_session_on_first_request() {
        let pool = SessionPool::new(PoolConfig::default());
        let session = pool
            .get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 1 }) })
            .await
            .unwrap();
        assert_eq!(session.id, 1);
        assert_eq!(pool.len().await, 1);
    }

    #[tokio::test]
    async fn reuses_existing_session() {
        let pool = SessionPool::new(PoolConfig::default());
        let calls = AtomicUsize::new(0);
        let factory = || async {
            calls.fetch_add(1, Ordering::SeqCst);
            Ok::<_, String>(FakeSession { id: 1 })
        };
        let a = pool.get_or_connect("web", factory).await.unwrap();
        let b = pool
            .get_or_connect("web", || async {
                calls.fetch_add(1, Ordering::SeqCst);
                Ok::<_, String>(FakeSession { id: 2 })
            })
            .await
            .unwrap();
        // Второй вызов переиспользовал сессию (id=1), фабрика не вызвана повторно.
        assert!(Arc::ptr_eq(&a, &b));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn different_aliases_are_separate() {
        let pool = SessionPool::new(PoolConfig::default());
        let web = pool
            .get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 1 }) })
            .await
            .unwrap();
        let db = pool
            .get_or_connect("db", || async { Ok::<_, String>(FakeSession { id: 2 }) })
            .await
            .unwrap();
        assert_ne!(web.id, db.id);
        assert_eq!(pool.len().await, 2);
    }

    #[tokio::test]
    async fn factory_error_is_propagated() {
        let pool: SessionPool<FakeSession> = SessionPool::new(PoolConfig::default());
        let err = pool
            .get_or_connect("web", || async {
                Err::<FakeSession, _>("boom".to_string())
            })
            .await
            .unwrap_err();
        assert!(matches!(err, PoolError::Open(_)));
        assert!(err.to_string().contains("boom"));
        assert!(pool.is_empty().await);
    }

    #[tokio::test]
    async fn idle_session_is_reconnected() {
        let pool = SessionPool::new(short_idle());
        pool.get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 1 }) })
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(80)).await;
        // Протухла → фабрика вызывается снова, новый id.
        let session = pool
            .get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 2 }) })
            .await
            .unwrap();
        assert_eq!(session.id, 2);
    }

    #[tokio::test]
    async fn get_returns_none_for_missing() {
        let pool: SessionPool<FakeSession> = SessionPool::new(PoolConfig::default());
        assert!(pool.get("web").await.is_none());
    }

    #[tokio::test]
    async fn get_returns_none_for_idle() {
        let pool = SessionPool::new(short_idle());
        pool.get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 1 }) })
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(80)).await;
        assert!(pool.get("web").await.is_none());
    }

    #[tokio::test]
    async fn get_returns_live_session() {
        let pool = SessionPool::new(PoolConfig::default());
        pool.get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 7 }) })
            .await
            .unwrap();
        assert_eq!(pool.get("web").await.unwrap().id, 7);
    }

    #[tokio::test]
    async fn close_removes_session() {
        let pool = SessionPool::new(PoolConfig::default());
        pool.get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 1 }) })
            .await
            .unwrap();
        assert!(pool.close("web").await);
        assert!(!pool.close("web").await);
        assert!(pool.is_empty().await);
    }

    #[tokio::test]
    async fn evict_idle_removes_only_stale() {
        let pool = SessionPool::new(short_idle());
        pool.get_or_connect("old", || async { Ok::<_, String>(FakeSession { id: 1 }) })
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(80)).await;
        pool.get_or_connect("fresh", || async { Ok::<_, String>(FakeSession { id: 2 }) })
            .await
            .unwrap();
        let evicted = pool.evict_idle().await;
        assert_eq!(evicted, 1);
        assert!(pool.get("fresh").await.is_some());
    }

    #[tokio::test]
    async fn channel_semaphore_limits_concurrency() {
        let pool: SessionPool<FakeSession> = SessionPool::new(short_idle());
        assert_eq!(pool.available_channel_permits(), 2);
        let p1 = pool.acquire_channel_permit().await.unwrap();
        let p2 = pool.acquire_channel_permit().await.unwrap();
        assert_eq!(pool.available_channel_permits(), 0);
        drop(p1);
        assert_eq!(pool.available_channel_permits(), 1);
        drop(p2);
        assert_eq!(pool.available_channel_permits(), 2);
    }

    #[tokio::test]
    async fn concurrent_get_or_connect_is_safe() {
        let pool = Arc::new(SessionPool::new(PoolConfig::default()));
        let mut handles = Vec::new();
        for _ in 0..16 {
            let pool = Arc::clone(&pool);
            handles.push(tokio::spawn(async move {
                pool.get_or_connect("web", || async { Ok::<_, String>(FakeSession { id: 1 }) })
                    .await
                    .unwrap();
            }));
        }
        for h in handles {
            h.await.unwrap();
        }
        // Может быть >1, если гонка открыла несколько до вставки, но итоговая
        // запись одна на alias.
        assert_eq!(pool.len().await, 1);
    }

    #[test]
    fn default_config_values() {
        let cfg = PoolConfig::default();
        assert_eq!(cfg.idle_timeout, Duration::from_secs(300));
        assert_eq!(cfg.max_concurrent_channels, 8);
    }

    #[test]
    fn error_display() {
        assert!(PoolError::Open("x".into()).to_string().contains("сессию"));
        assert!(PoolError::SemaphoreClosed
            .to_string()
            .contains("завершается"));
        let _: &dyn std::error::Error = &PoolError::SemaphoreClosed;
    }
}
