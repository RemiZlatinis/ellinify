mod commands;
mod events;
mod logging;

use std::sync::Arc;

use ellinify_api::service::AppService;
use ellinify_core::paths::AppPaths;
use tauri_plugin_log::log::info;

use crate::commands::InstallLock;

pub fn run() {
    let paths = match AppPaths::resolve() {
        Ok(paths) => paths,
        Err(error) => {
            eprintln!("Ellinify: could not resolve application folders: {error}");
            std::process::exit(1);
        }
    };
    if let Err(error) = paths.ensure_dirs() {
        eprintln!("Ellinify: could not create application folders: {error}");
        std::process::exit(1);
    }

    let log_dir = paths.log_dir.clone();
    let service = Arc::new(AppService::new(paths));
    let install_lock = Arc::new(InstallLock::default());

    let builder = tauri::Builder::default()
        .plugin(logging::plugin::<tauri::Wry>(
            &log_dir,
            cfg!(debug_assertions),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Arc::clone(&service))
        .manage(Arc::clone(&install_lock))
        .setup(|app| {
            info!(
                target: "ellinify",
                "starting Ellinify {} ({})",
                app.package_info().version,
                app.config().identifier
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::refresh_catalog,
            commands::refresh_detection,
            commands::set_manual_game_dir,
            commands::clear_manual_game_dir,
            commands::install_mod,
            commands::restore_mod,
            commands::check_mod,
            commands::open_known_path,
            commands::restart_as_admin,
        ]);

    if let Err(error) = builder.run(tauri::generate_context!()) {
        eprintln!("Ellinify: failed to start: {error}");
        std::process::exit(1);
    }
}
