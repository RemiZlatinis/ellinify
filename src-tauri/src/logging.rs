use std::path::Path;

use tauri::{plugin::TauriPlugin, Runtime};
use tauri_plugin_log::{log::LevelFilter, RotationStrategy, Target, TargetKind};

pub const LOG_FILE_NAME: &str = "ellinify";

/// Builds the log plugin writing to stdout and `<log_dir>/ellinify.log`.
/// Debug builds log at `info`, release builds at `warn` (keeps logs small, no payload bytes).
pub fn plugin<R: Runtime>(log_dir: &Path, debug: bool) -> TauriPlugin<R> {
    let level = if debug {
        LevelFilter::Info
    } else {
        LevelFilter::Warn
    };
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::Stdout))
        .target(Target::new(TargetKind::Folder {
            path: log_dir.to_path_buf(),
            file_name: Some(LOG_FILE_NAME.to_string()),
        }))
        .level(level)
        .max_file_size(2 * 1024 * 1024)
        .rotation_strategy(RotationStrategy::KeepSome(3))
        .build()
}
