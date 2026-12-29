use tauri::{AppHandle, Emitter};
use tauri_plugin_log::log::warn;

use ellinify_api::dto::InstallProgressEvent;

pub const INSTALL_PROGRESS_EVENT: &str = "install-progress";

pub fn emit_install_progress(app: &AppHandle, event: &InstallProgressEvent) {
    if let Err(error) = app.emit(INSTALL_PROGRESS_EVENT, event) {
        warn!(
            target: "ellinify::events",
            "failed to emit {INSTALL_PROGRESS_EVENT} for game {}: {error}",
            event.game_id
        );
    }
}
