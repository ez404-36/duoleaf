//! Phone Link — канал передачи файлов «телефон ↔ ПК» по QR-коду.
//!
//! Подсистема встраивает в процесс приложения HTTP-сервер (LAN, opt-in) с
//! токен-аутентификацией и песочницей из одной корневой директории; телефон
//! подключается браузером по QR. Модули:
//! - [`token`] — секрет сессии, constant-time сравнение;
//! - [`sandbox`] — ограничение доступа корнем, санитизация имён;
//! - [`net`] — кандидаты LAN-адресов, hostname;
//! - `server` — axum-роутер и хендлеры (Шаг 2);
//! - `webui` — встроенная страница телефона (Шаг 3);
//! - [`service`] — фасад `PhoneLinkService`: жизненный цикл сервера, QR,
//!   idle-автостоп (Шаг 4).

pub mod net;
pub mod sandbox;
pub mod server;
pub mod service;
pub mod tls;
pub mod token;
pub mod webui;

pub use service::{PhoneLinkEndpoint, PhoneLinkService, PhoneLinkStartError, PhoneLinkStatus};
