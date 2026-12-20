//! Update checking/installing (`check_for_update`, `install_pending_update`,
//! `restart_app`) plus the shared check used by startup and the tray.
//!
//! One endpoint per channel; the plugin verifies the minisign signature
//! against the pubkey in `tauri.conf.json` and compares versions:
//! - `stable`: GitHub `latest` (maintained by GitHub, stable tags only)
//! - `beta`: rolling `beta` pointer release (also receives `rc` tags)
//! - `alpha`: rolling `alpha` pointer release
//! - `off`: never checks

use crate::settings::{settings_path, StoredSettings};
use crate::types::{default_update_channel, UpdateInfo, UpdateProgress};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri::Url;
use tauri_plugin_updater::{Update, UpdaterExt};

/// Channel -> manifest endpoint. `None` for `off`/unknown.
/// Dev builds honor `CAPTR_UPDATE_MANIFEST_URL` (any channel except `off`)
/// so a release can be mocked with a local `latest.json` server.
fn endpoint_for(channel: &str) -> Option<Url> {
    #[cfg(debug_assertions)]
    if channel != "off" {
        if let Ok(mock) = std::env::var("CAPTR_UPDATE_MANIFEST_URL") {
            if let Ok(parsed) = Url::parse(&mock) {
                return Some(parsed);
            }
        }
    }
    let url = match channel {
        "alpha" => "https://github.com/zoasr/captr/releases/download/alpha/latest.json",
        "beta" => "https://github.com/zoasr/captr/releases/download/beta/latest.json",
        "stable" => "https://github.com/zoasr/captr/releases/latest/download/latest.json",
        _ => return None,
    };
    Url::parse(url).ok()
}

/// The pending (checked, not yet installed) update, stashed so
/// `install_pending_update` can act on the exact object `check` returned.
#[derive(Default)]
pub struct PendingUpdate(pub Mutex<Option<Update>>);

/// Stored update channel (older/hand-edited files fall back to the default).
/// Only called from the release-only startup check, hence `dead_code` in debug.
#[allow(dead_code)]
pub fn stored_channel(app: &AppHandle) -> String {
    settings_path(app)
        .ok()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str::<StoredSettings>(&text).ok())
        .and_then(|stored| stored.update_channel)
        .filter(|c| matches!(c.as_str(), "alpha" | "beta" | "stable" | "off"))
        .unwrap_or_else(default_update_channel)
}

fn stash_and_info(pending: &PendingUpdate, channel: &str, update: Update) -> UpdateInfo {
    let info = UpdateInfo {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
        channel: channel.to_owned(),
    };
    if let Ok(mut guard) = pending.0.lock() {
        *guard = Some(update);
    }
    info
}

/// Check `channel`'s endpoint; stash + emit `update-available` when newer.
/// Shared by the startup spawn, the tray item, and `check_for_update`.
pub async fn check_with_channel(
    app: &AppHandle,
    channel: &str,
) -> Result<Option<UpdateInfo>, String> {
    let Some(endpoint) = endpoint_for(channel) else {
        return Ok(None);
    };
    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;
    let found = updater.check().await.map_err(|e| e.to_string())?;
    let Some(update) = found else {
        return Ok(None);
    };
    let info = match app.try_state::<PendingUpdate>() {
        Some(pending) => stash_and_info(&pending, channel, update),
        None => UpdateInfo {
            version: update.version,
            notes: update.body.unwrap_or_default(),
            channel: channel.to_owned(),
        },
    };
    let _ = app.emit_to("main", "update-available", info.clone());
    Ok(Some(info))
}

/// `check_for_update`: manual check for the channel the UI currently shows
/// (passed explicitly so a just-changed channel beats the debounced save).
#[tauri::command]
pub async fn check_for_update(app: AppHandle, channel: String) -> Result<Option<UpdateInfo>, String> {
    check_with_channel(&app, &channel).await
}

/// `install_pending_update`: download + quiet-install the stashed update,
/// emitting `update-progress` per chunk. Does not restart; the UI prompts
/// (`restart_app`) so the user chooses when.
#[tauri::command]
pub async fn install_pending_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|_| "Update state locked".to_owned())?
        .take()
        .ok_or_else(|| "No update available - check again first".to_owned())?;
    let downloaded = Arc::new(Mutex::new(0u64));
    let progress_handle = app.clone();
    let progress_bytes = downloaded.clone();
    update
        .download_and_install(
            move |chunk, total| {
                let mut done = progress_bytes.lock().unwrap_or_else(|e| e.into_inner());
                *done += chunk as u64;
                let percent = total.and_then(|t| {
                    if t > 0 {
                        Some((*done * 100 / t).min(100) as u8)
                    } else {
                        None
                    }
                });
                let _ = progress_handle.emit_to(
                    "main",
                    "update-progress",
                    UpdateProgress {
                        downloaded_bytes: *done,
                        total_bytes: total,
                        percent,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit_to("main", "update-installed", ());
    Ok(())
}

/// `restart_app`: relaunch after `install_pending_update` (user-confirmed).
#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.restart();
}
