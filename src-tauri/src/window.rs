//! Tray, close-to-hide, and worker shutdown window chrome.

use crate::workers::Workers;
use tauri::{
	menu::{Menu, MenuItem},
	tray::TrayIconBuilder,
	AppHandle, Manager, WebviewWindow, WindowEvent,
};

/// Re-assert `alwaysOnTop` after a window is (re)mapped or loses focus.
///
/// Windows enforces this with `WS_EX_TOPMOST`, but on Linux tao only sets the
/// `_NET_WM_STATE_ABOVE` hint. Undecorated, untaskbarred GTK windows can lose
/// that hint when they are hidden/shown or when another app takes focus, which
/// buries the toolbar. Re-applying it is harmless on every platform and keeps
/// the panel visible without stealing focus back from the app the user clicked.
pub fn reassert_always_on_top(window: &WebviewWindow) {
	let _ = window.set_always_on_top(true);
}

/// Move `window` to the top of the topmost band without activating it.
///
/// `set_always_on_top(true)` alone is a no-op when the flag is already set
/// (tao skips the `SetWindowPos`), so an already-topmost window keeps its
/// z-order. Toggling false→true forces re-insertion at the top.
pub fn raise_above(window: &WebviewWindow) {
	let _ = window.set_always_on_top(false);
	let _ = window.set_always_on_top(true);
}

/// Keep the clickable controls pill above the fullscreen overlay.
///
/// Entering select mode focuses the overlay (`set_overlay_interactive`),
/// which raises that transparent fullscreen window above `overlay-controls`
/// in the topmost band — its buttons stay visible but clicks land on the
/// overlay, leaving Esc (handled by the focused overlay) as the only exit.
/// Raising the pill on every overlay focus restores hit testing without
/// stealing focus back. `set_overlay_interactive` also raises directly for
/// the already-focused case, where no focus event fires.
pub fn keep_controls_above_overlay(app: &tauri::AppHandle) {
	let handle = app.clone();
	if let Some(overlay) = app.get_webview_window("overlay") {
		overlay.on_window_event(move |event| {
			if matches!(event, WindowEvent::Focused(true)) {
				if let Some(controls) = handle.get_webview_window("overlay-controls") {
					raise_above(&controls);
				}
			}
		});
	}
}

/// Platform-neutral click-through wrappers.
///
/// Windows/macOS need no extra work: tao's `set_ignore_cursor_events` handles
/// click-through natively. On Linux, tao uses X11 GTK input shapes, which
/// Wayland ignores, so `input_region` clears the `wl_surface` input region
/// instead. X11 keeps tao's normal behaviour.
///
/// Keep all `input_region` references behind these wrappers so the Linux-only
/// GTK/Wayland dependencies and API calls never leak into cross-platform code.

#[cfg(target_os = "linux")]
fn is_wayland() -> bool {
	match std::env::var("GDK_BACKEND") {
		Ok(backend) => backend.split(',').any(|name| name == "wayland"),
		// `main.rs` sets `GDK_BACKEND=wayland` when a Wayland display is present.
		Err(_) => std::env::var_os("WAYLAND_DISPLAY").is_some(),
	}
}

/// Make `overlay` fully click-through, reestablishing the region after GTK
/// reapplies its own input region (map/resize). No-op off Wayland.
pub fn apply_click_through(overlay: &WebviewWindow) {
	#[cfg(target_os = "linux")]
	if is_wayland() {
		crate::input_region::apply_click_through(overlay);
	}
	#[cfg(not(target_os = "linux"))]
	let _ = overlay;
}

/// Reapply click-through shortly after live starts (80ms/400ms on Wayland).
/// No-op off Wayland.
pub fn schedule_click_through(overlay: &WebviewWindow) {
	#[cfg(target_os = "linux")]
	if is_wayland() {
		crate::input_region::schedule_click_through(overlay);
	}
	#[cfg(not(target_os = "linux"))]
	let _ = overlay;
}

/// Restore pointer input for the selection phase. No-op off Wayland.
pub fn restore_input(overlay: &WebviewWindow) {
	#[cfg(target_os = "linux")]
	if is_wayland() {
		crate::input_region::restore_input(overlay);
	}
	#[cfg(not(target_os = "linux"))]
	let _ = overlay;
}

fn show_main(app: &tauri::AppHandle) {
	if let Some(window) = app.get_webview_window("main") {
		let _ = window.show();
		reassert_always_on_top(&window);
		let _ = window.set_focus();
	}
}

/// Install system tray `Captr`, `Open Captr` + `Check for updates…` + `Quit`.
///
/// `show` → `main` show+focus. `check_updates` → show `main` + emit
/// `tray-check-updates`; the toolbar opens Options and runs the check there.
/// `quit` → `try_state::<Workers>().shutdown()` + `app.exit(0)`.
pub fn install_tray(app: &tauri::App) -> tauri::Result<()> {
	let show = MenuItem::with_id(app, "show", "Open Captr", true, None::<&str>)?;
	let check_updates = MenuItem::with_id(app, "check_updates", "Check for updates…", true, None::<&str>)?;
	let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
	let menu = Menu::with_items(app, &[&show, &check_updates, &quit])?;

	let mut builder = TrayIconBuilder::new()
		.tooltip("Captr")
		.menu(&menu)
		.on_menu_event(|app, event| match event.id().as_ref() {
			"show" => show_main(app),
			"check_updates" => {
				show_main(app);
				use tauri::Emitter;
				let _ = app.emit_to("main", "tray-check-updates", ());
			}
			"quit" => {
				shutdown_workers(app);
				app.exit(0);
			}
			_ => {}
		});
	// Without an explicit icon Windows registers the tray item with no NIF_ICON
	// flag, so nothing is drawn. Reuse the app icon already embedded by Tauri.
	if let Some(icon) = app.default_window_icon().cloned() {
		builder = builder.icon(icon);
	}
	builder.build(app)?;
	Ok(())
}

/// `main` `CloseRequested` → `prevent_close` + `hide`. Window close hides to tray; Quit exits.
pub fn hide_on_close(app: &tauri::App) {
	if let Some(window) = app.get_webview_window("main") {
		let window_for_event = window.clone();
		window.on_window_event(move |event| match event {
			WindowEvent::CloseRequested { api, .. } => {
				api.prevent_close();
				let _ = window_for_event.hide();
			}
			// Clicking into another app must not bury the HUD on Linux.
			WindowEvent::Focused(false) => reassert_always_on_top(&window_for_event),
			_ => {}
		});
	}
}

/// Kill+wait workers on tray `quit`. `app.exit(0)`.
pub fn shutdown_workers(app: &AppHandle) {
	if let Some(workers) = app.try_state::<Workers>() {
		workers.shutdown();
	}
}
