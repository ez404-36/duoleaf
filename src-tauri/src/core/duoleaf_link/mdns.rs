//! mDNS-анонс канала Duoleaf Link (DNS-SD, RFC 6762/6763; заимствовано из
//! proc_mix `http_server::mdns`).
//!
//! При старте сервер анонсирует две записи, чтобы устройство на той же сети
//! могло подключиться без ручного ввода адреса:
//!
//!  1. hostname `duoleaf.local` → A-запись на LAN IPv4 (то, что можно
//!     набрать в браузере: `https://duoleaf.local:<port>`). macOS (Bonjour)
//!     и Windows 10/11 резолвят `*.local` из коробки, Linux — через
//!     `avahi-daemon` (стоит почти на каждом десктопе).
//!  2. сервис `_duoleaf._tcp.local.` «Duoleaf Link» — для браузеров сервисов
//!     (`avahi-browse`, «Bonjour Browser»).
//!
//! ВАЖНО — именование: mDNS резолвит только ОДНОМЕТНЫЕ имена под `.local`
//! (`duoleaf.local`). Многометное `duoleaf.server.local` обычные резолверы
//! как A-запись не разрешают — такое имя не предлагаем (см. guard-тест).
//!
//! Безопасность: анонс несёт только hostname/IP/порт — токен в QR никогда
//! не рекламируется. Обнаружение не даёт доступа: каждый `/api/*` по-прежнему
//! требует токен (см. `server::auth_middleware`).
//!
//! Best-effort: недоступный mDNS-респондер (headless Linux без avahi) не
//! блокирует старт канала — анонс просто пропускается.

use std::net::{IpAddr, Ipv4Addr};

use mdns_sd::{ServiceDaemon, ServiceInfo};

/// Однометный `.local`-hostname анонса. Обычные mDNS-резолверы
/// (macOS/Windows/avahi) превращают его в анонсированную A-запись.
pub const MDNS_HOSTNAME: &str = "duoleaf.local.";

/// Метка hostname без суффикса `.local.` — как она выглядит в endpoint-URL
/// (`https://duoleaf.local:порт/...`) и в SAN leaf-сертификата (`tls.rs`).
pub const MDNS_HOST_LABEL: &str = "duoleaf.local";

/// Тип сервиса для списков обнаружения; завершающий `.local.` обязателен
/// для `mdns-sd`.
const SERVICE_TYPE: &str = "_duoleaf._tcp.local.";

/// Человекочитаемое имя инстанса в браузерах сервисов.
const INSTANCE_NAME: &str = "Duoleaf Link";

/// Живой mDNS-анонс. `stop()` (или drop) разрегистрирует сервис и глушит
/// демон, отзывая записи из сети.
pub struct MdnsAnnouncer {
    daemon: ServiceDaemon,
    /// Полное зарегистрированное имя (`Duoleaf Link._duoleaf._tcp.local.`)
    /// для разрегистрации.
    fullname: String,
}

impl MdnsAnnouncer {
    /// Анонсирует `duoleaf.local` → `ip` и сервис `_duoleaf._tcp` на `port`.
    ///
    /// Возвращает `None` (best-effort), если платформенный mDNS-респондер
    /// недоступен, — отсутствие анонса никогда не блокирует старт канала.
    #[must_use]
    pub fn start(ip: Ipv4Addr, port: u16) -> Option<Self> {
        let daemon = ServiceDaemon::new().ok()?;

        // Без TXT-свойств: обнаружение раскрывает только host/ip/порт
        // (токен не рекламируется никогда). Пустой срез валиден для
        // `IntoTxtProperties`.
        let props: &[(&str, &str)] = &[];
        let info = ServiceInfo::new(
            SERVICE_TYPE,
            INSTANCE_NAME,
            MDNS_HOSTNAME,
            IpAddr::V4(ip),
            port,
            props,
        )
        .ok()?;
        let fullname = info.get_fullname().to_string();
        daemon.register(info).ok()?;

        Some(Self { daemon, fullname })
    }

    /// Отзывает анонс: unregister (goodbye-пакет — кэши соседей истекают
    /// сразу) и остановка демона. Best-effort: остановка канала обязана
    /// пройти успешно независимо от состояния mDNS.
    pub fn stop(self) {
        let _ = self.daemon.unregister(&self.fullname);
        let _ = self.daemon.shutdown();
    }
}

/// Выбирает первый пригодный для анонса LAN IPv4 из кандидатов:
/// не loopback, не unspecified, не link-local (`169.254/16` — «нет DHCP»).
#[must_use]
pub fn routable_lan_v4(candidates: &[IpAddr]) -> Option<Ipv4Addr> {
    candidates.iter().find_map(|ip| match ip {
        IpAddr::V4(v4) if is_routable_lan(*v4) => Some(*v4),
        _ => None,
    })
}

/// Пригоден ли `ip` для анонса (не loopback/unspecified/link-local).
fn is_routable_lan(ip: Ipv4Addr) -> bool {
    !ip.is_loopback() && !ip.is_unspecified() && !ip.is_link_local()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_loopback_and_link_local() {
        assert!(!is_routable_lan(Ipv4Addr::new(127, 0, 0, 1)));
        assert!(!is_routable_lan(Ipv4Addr::new(0, 0, 0, 0)));
        assert!(!is_routable_lan(Ipv4Addr::new(169, 254, 1, 1)));
    }

    #[test]
    fn accepts_private_lan_ranges() {
        assert!(is_routable_lan(Ipv4Addr::new(192, 168, 1, 42)));
        assert!(is_routable_lan(Ipv4Addr::new(10, 0, 0, 5)));
        assert!(is_routable_lan(Ipv4Addr::new(172, 16, 3, 9)));
    }

    #[test]
    fn picks_first_routable_v4_from_candidates() {
        let candidates: Vec<IpAddr> = vec![
            IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)),
            IpAddr::V6("fe80::1".parse().unwrap()),
            IpAddr::V4(Ipv4Addr::new(192, 168, 1, 42)),
            IpAddr::V4(Ipv4Addr::new(10, 0, 0, 5)),
        ];
        assert_eq!(
            routable_lan_v4(&candidates),
            Some(Ipv4Addr::new(192, 168, 1, 42))
        );
        assert_eq!(routable_lan_v4(&[IpAddr::V4(Ipv4Addr::LOCALHOST)]), None);
    }

    /// Анонсируемый hostname должен оставаться однометным `.local` —
    /// многометное имя (`duoleaf.server.local`) обычные mDNS-резолверы
    /// не разрешат. Guard против «улучшения» (паттерн proc_mix).
    #[test]
    fn hostname_is_single_label_dot_local() {
        let trimmed = MDNS_HOSTNAME.trim_end_matches('.');
        assert_eq!(trimmed, "duoleaf.local");
        // Ровно одна метка до `.local`.
        assert_eq!(trimmed.matches('.').count(), 1);
        // Метка и URL-label согласованы (endpoint строится из константы).
        assert_eq!(MDNS_HOST_LABEL, trimmed);
    }
}
