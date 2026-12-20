//! Selection commands: `start_selection`, `get_session`, `end_overlay`.

use crate::capture::capture_primary_monitor;
use crate::state::{ImageState, LiveState, SessionState};
use crate::window::{apply_click_through, raise_above, reassert_always_on_top, restore_input};
use crate::types::{OverlaySession, Rect, TranslationConfig};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State};

/// `start_selection`: start overlay selection on primary monitor.
///
/// JS `invoke("start_selection",{sourceLanguage,targetLanguage,translationConfig,live,initialRect})`.
/// `live_state.begin` + `live-stopped`. ponytail one-shot hide overlay+`main`, never per frame.
/// `capture_primary_monitor`; store `ImageState`; `OverlaySession{capture,…rect:initialRect,live}`.
/// `initialRect` seeds the previous region so reselecting resizes rather than redraws;
/// overlay `PhysicalPosition(monitor_x,y)` + `PhysicalSize(width,height)`; `set_ignore_cursor_events(false)`;
/// `show`+`set_focus`; `emit_to("overlay","overlay-start",session)`. `Overlay window is missing`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn start_selection(
    app: AppHandle,
    state: State<'_, SessionState>,
    image_state: State<'_, ImageState>,
    live_state: State<'_, LiveState>,
    source_language: String,
    target_language: String,
    translation_config: TranslationConfig,
    live: bool,
    initial_rect: Option<Rect>,
) -> Result<(), String> {
    let _ = live_state.begin();
    let _ = app.emit("live-stopped", ());
    // ponytail: one-shot hide at selection start, never per frame. Keeps old chips out of the new frame.
    let overlay = app
        .get_webview_window("overlay")
        .ok_or("Overlay window is missing")?;
    let _ = overlay.hide();
    if let Some(controls) = app.get_webview_window("overlay-controls") {
        let _ = controls.hide();
    }
    if let Some(toolbar) = app.get_webview_window("main") {
        let _ = toolbar.hide();
    }
    let (capture, image) = capture_primary_monitor()?;
    *image_state.inner().0.lock().map_err(|e| e.to_string())? = Some(image);
    let session = OverlaySession {
        capture: capture.clone(),
        source_language,
        target_language,
        translation_config,
        rect: initial_rect,
        live,
    };
    *state.inner().0.lock().map_err(|e| e.to_string())? = Some(session.clone());
    overlay
        .set_position(PhysicalPosition {
            x: capture.monitor_x,
            y: capture.monitor_y,
        })
        .map_err(|e| e.to_string())?;
    overlay
        .set_size(PhysicalSize {
            width: capture.width,
            height: capture.height,
        })
        .map_err(|e| e.to_string())?;
    overlay
        .set_ignore_cursor_events(false)
        .map_err(|e| e.to_string())?;
    overlay.show().map_err(|e| e.to_string())?;
    overlay.set_focus().map_err(|e| e.to_string())?;
    // Selection must receive pointer input; live mode clears it again on Wayland.
    // GTK objects may only be touched on the main thread; the `window` wrapper
    // no-ops off Wayland.
    let selection_overlay = overlay.clone();
    let _ = app.run_on_main_thread(move || {
        restore_input(&selection_overlay);
    });
    app.emit_to("overlay", "overlay-start", session)
        .map_err(|e| e.to_string())
}

/// `set_overlay_interactive`: explicit select/copy mode. Interactive drops
/// click-through and focuses the overlay so chips can be selected/copied;
/// non-interactive restores click-through. JS `invoke("set_overlay_interactive",{interactive})`.
#[tauri::command]
pub fn set_overlay_interactive(app: AppHandle, interactive: bool) -> Result<(), String> {
    let overlay = app
        .get_webview_window("overlay")
        .ok_or("Overlay window is missing")?;
    overlay
        .set_ignore_cursor_events(!interactive)
        .map_err(|e| e.to_string())?;
    if interactive {
        overlay.set_focus().map_err(|e| e.to_string())?;
        // Focusing the fullscreen overlay raises it above the controls pill
        // (Done/Stop unclickable); put the pill back on top. Also covered by
        // the overlay-focus handler in `window::keep_controls_above_overlay`.
        if let Some(controls) = app.get_webview_window("overlay-controls") {
            raise_above(&controls);
        }
        let selection_overlay = overlay.clone();
        let _ = app.run_on_main_thread(move || {
            restore_input(&selection_overlay);
        });
    } else {
        let click_overlay = overlay.clone();
        let _ = app.run_on_main_thread(move || {
            apply_click_through(&click_overlay);
        });
    }
    Ok(())
}

/// `get_session`: clone active `OverlaySession`, `None` if none/lock poisoned.
#[tauri::command]
pub fn get_session(state: State<'_, SessionState>) -> Option<OverlaySession> {
    state.inner().0.lock().ok()?.clone()
}

/// `end_overlay`: cancel live, store committed `rect`, restore toolbar.
///
/// `live_state.begin`, `live-stopped`, set `SessionState.rect`; clear session+image
/// only when `hide` (Esc / Clear), so a translated one-shot can seed a resize.
/// overlay `set_ignore_cursor_events(true)`, `hide` if `hide`, `main` `show`+`set_focus`.
#[tauri::command]
pub fn end_overlay(
    app: AppHandle,
    state: State<'_, SessionState>,
    image_state: State<'_, ImageState>,
    live_state: State<'_, LiveState>,
    rect: Option<Rect>,
    hide: bool,
) -> Result<(), String> {
    let _ = live_state.begin();
    let _ = app.emit("live-stopped", ());
    // Keep the committed region on a translated one-shot so it can seed a resize.
    // Only an explicit dismiss (Esc / Clear) drops the session and captured image.
    {
        let mut guard = state.inner().0.lock().map_err(|e| e.to_string())?;
        if let Some(session) = guard.as_mut() {
            session.rect = rect;
        }
        if hide {
            *guard = None;
        }
    }
    if hide {
        *image_state.inner().0.lock().map_err(|e| e.to_string())? = None;
    }
    if let Some(overlay) = app.get_webview_window("overlay") {
        overlay
            .set_ignore_cursor_events(true)
            .map_err(|e| e.to_string())?;
        if hide {
            overlay.hide().map_err(|e| e.to_string())?;
            if let Some(controls) = app.get_webview_window("overlay-controls") {
                let _ = controls.hide();
            }
        }
    }
    if let Some(toolbar) = app.get_webview_window("main") {
        toolbar.show().map_err(|e| e.to_string())?;
        // Linux can drop the always-on-top hint on a hide/show cycle.
        reassert_always_on_top(&toolbar);
        toolbar.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}
