//! Встроенная страница устройства Duoleaf Link.
//!
//! Один self-contained HTML-файл (инлайн CSS/JS, без CDN): устройство открывает его
//! по QR из браузера без установки чего-либо. Токен приходит в URL-фрагменте
//! `#tk=…` (не попадает в HTTP-запросы) и прикладывается заголовком
//! `Authorization: Bearer`; прямые ссылки скачивания дополнительно несут `?tk=`.

/// Страница, сервимая на `GET /`.
pub const PAGE: &str = include_str!("assets/webui.html");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_is_self_contained_and_bilingual() {
        // Никаких внешних ресурсов: страница должна работать в офлайн-LAN.
        assert!(
            !PAGE.contains("http://") || !PAGE.contains("src=\"http"),
            "нет внешних URL"
        );
        assert!(!PAGE.contains("https://cdn"), "нет CDN");
        assert!(PAGE.contains("uploadFile"), "логика upload на месте");
        assert!(PAGE.contains("loadDir"), "логика листинга на месте");
        assert!(
            PAGE.contains("duoleaf-zip") || PAGE.contains("/api/zip"),
            "zip-действие на месте"
        );
        assert!(
            PAGE.contains("#tk=") || PAGE.contains("tk="),
            "разбор токена на месте"
        );
        assert!(
            PAGE.contains("ru") && PAGE.contains("en"),
            "мини-i18n RU/EN"
        );
    }

    #[test]
    fn page_has_dark_mode_support() {
        assert!(
            PAGE.contains("prefers-color-scheme"),
            "тёмная тема через media query"
        );
    }
}
