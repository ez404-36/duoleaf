//! Проверка доступности хоста: TCP-connect на SSH-порт с таймаутом.
//!
//! Это НЕ полноценное SSH-рукопожатие (оно — в Фазе 2), а быстрая проверка
//! «слушает ли порт», как reachability-check в инвентаре.

use std::io;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use serde::{Deserialize, Serialize};

/// Таймаут по умолчанию для reachability-проверки.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(3);

/// Результат проверки доступности.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum Reachability {
    /// Порт принимает соединения.
    Reachable,
    /// Соединение не удалось (порт закрыт, таймаут, DNS и т.п.).
    Unreachable { reason: String },
}

impl Reachability {
    /// Доступен ли хост.
    #[must_use]
    pub fn is_reachable(&self) -> bool {
        matches!(self, Reachability::Reachable)
    }
}

/// Резолвит `host:port` в первый socket-адрес.
///
/// # Errors
/// Возвращает ошибку ввода-вывода, если резолв не дал ни одного адреса.
fn resolve_first_addr(host: &str, port: u16) -> io::Result<std::net::SocketAddr> {
    (host, port)
        .to_socket_addrs()?
        .next()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "адрес не разрешён"))
}

/// Проверяет доступность `host:port` TCP-подключением с таймаутом.
///
/// Функция не паникует: любая ошибка резолва/соединения возвращается как
/// [`Reachability::Unreachable`] с человекочитаемой причиной. Это ожидаемый
/// исход, а не сбой (см. AGENTS.md — «ожидаемые ошибки ≠ сбой»).
#[must_use]
pub fn check_reachability(host: &str, port: u16, timeout: Duration) -> Reachability {
    let addr = match resolve_first_addr(host, port) {
        Ok(addr) => addr,
        Err(e) => {
            return Reachability::Unreachable {
                reason: format!("резолв не удался: {e}"),
            }
        }
    };

    match TcpStream::connect_timeout(&addr, timeout) {
        Ok(_stream) => Reachability::Reachable,
        Err(e) => Reachability::Unreachable {
            reason: e.to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{TcpListener, TcpStream};

    #[test]
    fn reachable_when_port_is_open() {
        // Слушаем на случайном порту localhost.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();

        let result = check_reachability("127.0.0.1", port, DEFAULT_TIMEOUT);
        assert!(result.is_reachable(), "ожидалась доступность: {result:?}");
    }

    #[test]
    fn unreachable_when_port_is_closed() {
        // Занимаем порт и сразу освобождаем, чтобы он почти наверняка был закрыт.
        let port = {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
            // listener drop здесь — порт освобождается
        };
        let result = check_reachability("127.0.0.1", port, Duration::from_millis(200));
        match result {
            Reachability::Unreachable { reason } => assert!(!reason.is_empty()),
            Reachability::Reachable => {
                // Крайне маловероятно: порт мог быть занят кем-то ещё. Не считаем багом.
            }
        }
    }

    #[test]
    fn unreachable_on_unresolvable_host() {
        let result = check_reachability(
            "invalid.host.that.does.not.exist.duoleaf",
            22,
            Duration::from_millis(500),
        );
        assert!(!result.is_reachable());
        match result {
            Reachability::Unreachable { reason } => assert!(reason.contains("резолв")),
            Reachability::Reachable => panic!("несуществующий хост не может быть доступен"),
        }
    }

    #[test]
    fn is_reachable_helper() {
        assert!(Reachability::Reachable.is_reachable());
        assert!(!Reachability::Unreachable { reason: "x".into() }.is_reachable());
    }

    #[test]
    fn serializes_reachable_with_status_tag() {
        let json = serde_json::to_string(&Reachability::Reachable).unwrap();
        assert_eq!(json, r#"{"status":"reachable"}"#);
    }

    #[test]
    fn serializes_unreachable_with_reason() {
        let json = serde_json::to_string(&Reachability::Unreachable {
            reason: "timeout".into(),
        })
        .unwrap();
        assert!(json.contains(r#""status":"unreachable""#));
        assert!(json.contains(r#""reason":"timeout""#));
    }

    #[test]
    fn resolve_first_addr_works_for_localhost() {
        let addr = resolve_first_addr("127.0.0.1", 22).unwrap();
        assert_eq!(addr.port(), 22);
    }

    #[test]
    fn connect_actually_accepts() {
        // Регрессия: убеждаемся, что открытый порт принимает соединение и до accept.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let _ = TcpStream::connect(("127.0.0.1", port));
        });
        let (_socket, _addr) = listener.accept().unwrap();
        handle.join().unwrap();
    }
}
