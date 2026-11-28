#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Tauri/tao uses GTK3 input shapes for click-through, which XWayland ignores.
    // Prefer the native Wayland backend so our wl_surface input-region override works.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WAYLAND_DISPLAY").is_some() && std::env::var_os("GDK_BACKEND").is_none() {
        std::env::set_var("GDK_BACKEND", "wayland");
    }
    screen_translator_lib::run();
}
