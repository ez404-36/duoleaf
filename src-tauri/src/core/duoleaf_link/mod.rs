//! Duoleaf Link — канал передачи файлов «устройство ↔ ПК» по QR-коду.
//!
//! Подсистема встраивает в процесс приложения HTTP-сервер (LAN, opt-in) с
//! токен-аутентификацией и песочницей из одной корневой директории; устройство
//! (устройство/планшет) подключается браузером по QR. Модули:
//! - [`token`] — секрет сессии, constant-time сравнение;
//! - [`sandbox`] — ограничение доступа корнем, санитизация имён;
//! - [`net`] — кандидаты LAN-адресов, hostname;
//! - [`mdns`] — анонс `duoleaf.local` + `_duoleaf._tcp` в LAN (best-effort);
//! - `server` — axum-роутер и хендлеры (Шаг 2);
//! - `webui` — встроенная страница устройства (Шаг 3);
//! - [`service`] — фасад `DuoleafLinkService`: жизненный цикл сервера, QR,
//!   idle-автостоп (Шаг 4).

pub mod mdns;
pub mod net;
pub mod sandbox;
pub mod server;
pub mod service;
pub mod tls;
pub mod token;
pub mod webui;

pub use service::{
    DuoleafLinkEndpoint, DuoleafLinkService, DuoleafLinkStartError, DuoleafLinkStatus,
};
