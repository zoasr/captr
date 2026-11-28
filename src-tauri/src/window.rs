//! Tray, close-to-hide, and worker shutdown window chrome.

use crate::workers::Workers;
use tauri::{
	menu::{Menu, MenuItem},
	tray::TrayIconBuilder,
	AppHandle, Manager, WindowEvent,
};

/// Install system tray `Screen Translator`, `Open Screen Translator` + `Quit`.
///
/// `show` → `main` show+focus. `quit` → `try_state::<Workers>().shutdown()` + `app.exit(0)`.
pub fn install_tray(app: &tauri::App) -> tauri::Result<()> {
	let show = MenuItem::with_id(app, "show", "Open Screen Translator", true, None::<&str>)?;
	let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
	let menu = Menu::with_items(app, &[&show, &quit])?;

	TrayIconBuilder::new()
		.tooltip("Screen Translator")
		.menu(&menu)
		.on_menu_event(|app, event| match event.id().as_ref() {
			"show" => {
				if let Some(window) = app.get_webview_window("main") {
					let _ = window.show();
					let _ = window.set_focus();
				}
			}
			"quit" => {
				shutdown_workers(app);
				app.exit(0);
			}
			_ => {}
		})
		.build(app)?;
	Ok(())
}

/// `main` `CloseRequested` → `prevent_close` + `hide`. Window close hides to tray; Quit exits.
pub fn hide_on_close(app: &tauri::App) {
	if let Some(window) = app.get_webview_window("main") {
		let window_for_event = window.clone();
		window.on_window_event(move |event| {
			if let WindowEvent::CloseRequested { api, .. } = event {
				api.prevent_close();
				let _ = window_for_event.hide();
			}
		});
	}
}

/// Kill+wait workers on tray `quit`. `app.exit(0)`.
pub fn shutdown_workers(app: &AppHandle) {
	if let Some(workers) = app.try_state::<Workers>() {
		workers.shutdown();
	}
}
