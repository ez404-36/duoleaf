//! Сетевая обвязка Duoleaf Link: кандидаты LAN-адресов и hostname.
//!
//! QR-код адресует устройствоу конкретный IPv4 хоста. Адрес нельзя угадать по
//! конфигу — его выбирает ОС по маршруту: UDP-«connect» к частному адресу не
//! отправляет пакет, но заставляет стек выбрать интерфейс по умолчанию и
//! вернуть его локальный адрес. Дополнительно перечисляются все интерфейсы
//! (`local-ip-address`): при VPN/нескольких NIC «маршрут по умолчанию» может
//! оказаться не тем адресом, что видит устройство, — все кандидаты отдаются в UI
//! для выбора.

use std::net::{IpAddr, Ipv4Addr, UdpSocket};

/// Прицельный адрес для UDP-трюка: приватный, не маршрутизируется наружу.
const ROUTE_PROBE_ADDR: &str = "10.255.255.255:1";

/// Основной IPv4 для LAN-связи (адрес интерфейса маршрута по умолчанию).
#[must_use]
pub fn primary_lan_ipv4() -> Option<Ipv4Addr> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    // connect на UDP не отправляет пакет — только выбирает маршрут.
    sock.connect(ROUTE_PROBE_ADDR).ok()?;
    match sock.local_addr().ok()?.ip() {
        IpAddr::V4(v4) if usable_lan(v4) => Some(v4),
        _ => None,
    }
}

/// Пригоден ли адрес как кандидат для QR (не loopback/link-local/мультикаст).
#[must_use]
pub fn usable_lan(v: Ipv4Addr) -> bool {
    let o = v.octets();
    !v.is_loopback() && !v.is_link_local() && !v.is_multicast() && !v.is_broadcast() && o[0] != 0
}

/// Все кандидаты IPv4 для QR: основной первым, далее остальные интерфейсы,
/// дедуплицировано. Может быть пуст (изолированное окружение без сети).
///
/// Возвращает `IpAddr` (не только IPv4) — caller-ы используют `&[IpAddr]` для
/// SAN-расширений TLS-сертификата и других тип-универсальных API.
#[must_use]
pub fn lan_ipv4_candidates() -> Vec<IpAddr> {
    let mut out: Vec<IpAddr> = Vec::new();
    if let Some(primary) = primary_lan_ipv4() {
        out.push(IpAddr::V4(primary));
    }
    for (_, addr) in local_ip_address::list_afinet_netifas().unwrap_or_default() {
        if let IpAddr::V4(v4) = addr {
            if usable_lan(v4) && !out.contains(&IpAddr::V4(v4)) {
                out.push(IpAddr::V4(v4));
            }
        }
    }
    out
}

/// Hostname машины для отображения на странице устройства (без сети — fallback).
#[must_use]
pub fn host_label() -> String {
    hostname::get()
        .ok()
        .and_then(|h| h.into_string().ok())
        .unwrap_or_else(|| "Duoleaf".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn primary_lan_ipv4_is_usable_or_none() {
        if let Some(v4) = primary_lan_ipv4() {
            assert!(usable_lan(v4));
        }
    }

    #[test]
    fn lan_candidates_deduplicated_and_usable() {
        let candidates = lan_ipv4_candidates();
        let mut seen = std::collections::HashSet::new();
        for addr in &candidates {
            // Кандидаты — только IPv4 (loopback/multicast отсеяны).
            let v4 = match addr {
                IpAddr::V4(v) => *v,
                IpAddr::V6(_) => panic!("ожидался IPv4, получен {addr}"),
            };
            assert!(usable_lan(v4), "негодный кандидат: {v4}");
            assert!(seen.insert(v4), "дубликат кандидата: {v4}");
        }
    }

    #[test]
    fn usable_lan_filters_special_ranges() {
        assert!(!usable_lan(Ipv4Addr::new(127, 0, 0, 1)));
        assert!(!usable_lan(Ipv4Addr::new(169, 254, 1, 1)));
        assert!(!usable_lan(Ipv4Addr::new(224, 0, 0, 1)));
        assert!(!usable_lan(Ipv4Addr::new(0, 0, 0, 0)));
        assert!(usable_lan(Ipv4Addr::new(192, 168, 1, 42)));
        assert!(usable_lan(Ipv4Addr::new(10, 0, 0, 5)));
    }

    #[test]
    fn host_label_is_nonempty() {
        assert!(!host_label().is_empty());
    }
}
