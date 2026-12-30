use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use ellinify_api::dto::{
    AppStateView, GetAppStateOptions, InstallMode, InstallProgressEvent, InstallResultView,
    KnownPathKind, RestoreResultView,
};
use ellinify_api::errors::ApiError;
use ellinify_api::service::AppService;
#[cfg(windows)]
use ellinify_core::fsutil::display_path;
use tauri::{AppHandle, State};
use tauri_plugin_log::log::{debug, info, warn};
use tauri_plugin_opener::OpenerExt;

use crate::events;

#[derive(Debug, Default)]
pub struct InstallLock {
    busy: AtomicBool,
}

impl InstallLock {
    pub fn acquire(self: &Arc<Self>) -> Option<InstallGuard> {
        if self
            .busy
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
        {
            Some(InstallGuard {
                lock: Arc::clone(self),
            })
        } else {
            None
        }
    }
}

pub struct InstallGuard {
    lock: Arc<InstallLock>,
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        self.lock.busy.store(false, Ordering::Release);
    }
}

fn install_busy_error() -> ApiError {
    ApiError::with_message(
        "INSTALL_INTERRUPTED",
        "Υπάρχει ήδη εγκατάσταση σε εξέλιξη. Περίμενε να τελειώσει.",
        None,
        true,
    )
}

fn log_error(command: &'static str, error: &ApiError) {
    warn!(
        target: "ellinify::commands",
        "{command} failed: code={} detail={}",
        error.code,
        error.detail.as_deref().unwrap_or("")
    );
}

fn log_failure<T>(command: &'static str, result: Result<T, ApiError>) -> Result<T, ApiError> {
    if let Err(error) = &result {
        log_error(command, error);
    }
    result
}

async fn blocking<T, F>(task: F) -> Result<T, ApiError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, ApiError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| ApiError::internal(format!("background task failed: {error}")))?
}

#[tauri::command(rename_all = "camelCase")]
pub async fn get_app_state(
    service: State<'_, Arc<AppService>>,
    refresh_catalog: Option<bool>,
    refresh_detection: Option<bool>,
) -> Result<AppStateView, ApiError> {
    let service = Arc::clone(service.inner());
    let opts = GetAppStateOptions {
        refresh_catalog: refresh_catalog.unwrap_or(false),
        refresh_detection: refresh_detection.unwrap_or(false),
    };
    debug!(
        target: "ellinify::commands",
        "get_app_state refresh_catalog={} refresh_detection={}",
        opts.refresh_catalog,
        opts.refresh_detection
    );
    blocking(move || Ok(service.get_app_state(opts))).await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn refresh_catalog(
    service: State<'_, Arc<AppService>>,
) -> Result<AppStateView, ApiError> {
    let service = Arc::clone(service.inner());
    debug!(target: "ellinify::commands", "refresh_catalog");
    log_failure(
        "refresh_catalog",
        blocking(move || service.refresh_catalog()).await,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn refresh_detection(
    service: State<'_, Arc<AppService>>,
) -> Result<AppStateView, ApiError> {
    let service = Arc::clone(service.inner());
    debug!(target: "ellinify::commands", "refresh_detection");
    log_failure(
        "refresh_detection",
        blocking(move || Ok(service.refresh_detection())).await,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn set_manual_game_dir(
    service: State<'_, Arc<AppService>>,
    game_id: String,
    path: String,
) -> Result<AppStateView, ApiError> {
    let service = Arc::clone(service.inner());
    debug!(target: "ellinify::commands", "set_manual_game_dir game_id={game_id}");
    log_failure(
        "set_manual_game_dir",
        blocking(move || service.set_manual_game_dir(&game_id, &path)).await,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn clear_manual_game_dir(
    service: State<'_, Arc<AppService>>,
    game_id: String,
) -> Result<AppStateView, ApiError> {
    let service = Arc::clone(service.inner());
    debug!(target: "ellinify::commands", "clear_manual_game_dir game_id={game_id}");
    log_failure(
        "clear_manual_game_dir",
        blocking(move || Ok(service.clear_manual_game_dir(&game_id))).await,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn install_mod(
    app: AppHandle,
    service: State<'_, Arc<AppService>>,
    lock: State<'_, Arc<InstallLock>>,
    game_id: String,
    mode: Option<InstallMode>,
    style: Option<String>,
) -> Result<InstallResultView, ApiError> {
    let service = Arc::clone(service.inner());
    let lock = Arc::clone(lock.inner());
    let Some(guard) = lock.acquire() else {
        let error = install_busy_error();
        log_error("install_mod", &error);
        return Err(error);
    };
    debug!(
        target: "ellinify::commands",
        "install_mod game_id={game_id} mode={} style={}",
        mode.map(InstallMode::as_str).unwrap_or("overlay"),
        style.as_deref().unwrap_or("default")
    );
    let result = blocking(move || {
        let _guard = guard;
        info!(
            target: "ellinify::commands",
            "install started game_id={game_id} mode={}",
            mode.map(InstallMode::as_str).unwrap_or("overlay")
        );
        let mut progress = |event: InstallProgressEvent| {
            events::emit_install_progress(&app, &event);
        };
        let result =
            service.install_mod_with_style(&game_id, mode, style.as_deref(), &mut progress);
        match &result {
            Ok(outcome) => info!(
                target: "ellinify::commands",
                "install finished game_id={game_id} version={} check_ok={}",
                outcome.version,
                outcome.check.ok
            ),
            Err(error) => log_error("install_mod", error),
        }
        result
    })
    .await;
    log_failure("install_mod", result)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn restore_mod(
    service: State<'_, Arc<AppService>>,
    game_id: String,
) -> Result<RestoreResultView, ApiError> {
    let service = Arc::clone(service.inner());
    debug!(target: "ellinify::commands", "restore_mod game_id={game_id}");
    log_failure(
        "restore_mod",
        blocking(move || service.restore_mod(&game_id)).await,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn check_mod(
    service: State<'_, Arc<AppService>>,
    game_id: String,
) -> Result<AppStateView, ApiError> {
    let service = Arc::clone(service.inner());
    debug!(target: "ellinify::commands", "check_mod game_id={game_id}");
    log_failure(
        "check_mod",
        blocking(move || service.check_mod(&game_id)).await,
    )
}

#[tauri::command(rename_all = "camelCase")]
pub async fn open_known_path(
    app: AppHandle,
    service: State<'_, Arc<AppService>>,
    kind: KnownPathKind,
    game_id: Option<String>,
) -> Result<(), ApiError> {
    let service = Arc::clone(service.inner());
    debug!(
        target: "ellinify::commands",
        "open_known_path kind={kind:?} game_id={}",
        game_id.as_deref().unwrap_or("-")
    );
    let resolved = log_failure(
        "open_known_path",
        blocking(move || service.open_known_path(kind, game_id.as_deref())).await,
    )?;
    let target = resolved.to_string_lossy().into_owned();
    if let Err(error) = app.opener().open_path(target.clone(), None::<&str>) {
        let api_error = ApiError::new(
            "OPEN_PATH_FAILED",
            Some(format!("could not open {target}: {error}")),
        );
        log_error("open_known_path", &api_error);
        return Err(api_error);
    }
    Ok(())
}

#[tauri::command]
pub async fn restart_as_admin(app: AppHandle) -> Result<(), ApiError> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let exe = std::env::current_exe().map_err(|error| {
            ApiError::internal(format!("could not resolve current executable: {error}"))
        })?;
        let exe = display_path(&exe);
        let quoted = exe.replace('\'', "''");
        let script = format!("Start-Process -FilePath '{quoted}' -Verb RunAs");
        let status = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", script.as_str()])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|error| {
                ApiError::internal(format!("could not start PowerShell for elevation: {error}"))
            })?;
        if !status.success() {
            return Err(ApiError::with_message(
                "INTERNAL_ERROR",
                "Δεν ξεκίνησε η εφαρμογή ως διαχειριστής. Δοκίμασε να την ανοίξεις μόνος σου με δεξί κλικ → «Εκτέλεση ως διαχειριστής».",
                Some(format!("elevation request failed with {status}")),
                true,
            ));
        }
        info!(target: "ellinify::commands", "elevated instance started; exiting current instance");
        app.exit(0);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err(ApiError::with_message(
            "UNSUPPORTED_PLATFORM",
            "Η επανεκκίνηση ως διαχειριστής είναι διαθέσιμη μόνο στα Windows.",
            None,
            false,
        ))
    }
}
