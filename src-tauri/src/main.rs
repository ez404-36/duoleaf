// Prevents an additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Отключаем GTK overlay-scrolling в WebKitGTK-вебвью (только Linux). Иначе
    // нативный overlay-скроллбар прокручиваемых областей (список файлов и т.п.)
    // рисуется ПОВЕРХ всего контента, игнорируя z-index/`backdrop-filter`, и
    // автоскрывается через ~2 сек — из-за чего при открытии модала (просмотрщик/
    // редактор) он «просвечивает» сквозь оверлей мелькающей полосой. С выключенным
    // overlay-режимом скроллбар встроен в поток и корректно перекрывается модалом.
    // Должно быть выставлено ДО инициализации GTK/вебвью. На других ОС — no-op.
    #[cfg(target_os = "linux")]
    {
        std::env::set_var("GTK_OVERLAY_SCROLLING", "0");
    }

    duoleaf_lib::run();
}
