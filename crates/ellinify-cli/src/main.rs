use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand, ValueEnum};
#[cfg(test)]
use ellinify_api::dto::CatalogSource;
use ellinify_api::dto::{
    AppStateView, CatalogStatus, CheckItemStatus, GameView, GetAppStateOptions,
    InstallLocationStatus, InstallMode,
};
use ellinify_api::errors::ApiError;
use ellinify_api::messages_el;
use ellinify_api::service::AppService;
use ellinify_core::catalog::Catalog;
use ellinify_core::config::{ENV_CACHE_DIR, ENV_CONFIG_DIR, ENV_LOG_DIR};
use ellinify_core::paths::{AppEnv, AppPaths};

macro_rules! print_json {
    ($value:expr) => {{
        let text = serde_json::to_string_pretty(&$value)
            .map_err(|error| CliError::Internal(format!("failed to serialize JSON: {error}")))?;
        println!("{text}");
    }};
}

const EXIT_VALIDATION: u8 = 2;
const EXIT_OPERATION: u8 = 3;

#[derive(Parser, Debug)]
#[command(
    name = "ellinify-cli",
    version,
    about = "Internal dev CLI for Ellinify (not shipped)"
)]
struct Cli {
    /// Local built catalog JSON file (dev/tests; allows file:// payload URLs)
    #[arg(
        long,
        global = true,
        value_name = "PATH",
        conflicts_with = "catalog_url"
    )]
    catalog_file: Option<PathBuf>,
    /// Catalog URL (http(s); defaults to settings/env/default catalog)
    #[arg(long, global = true, value_name = "URL")]
    catalog_url: Option<String>,
    /// Override config directory
    #[arg(long, global = true, value_name = "PATH")]
    config_dir: Option<PathBuf>,
    /// Override cache directory
    #[arg(long, global = true, value_name = "PATH")]
    cache_dir: Option<PathBuf>,
    /// Override log directory
    #[arg(long, global = true, value_name = "PATH")]
    log_dir: Option<PathBuf>,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand, Debug)]
enum Command {
    /// Catalog utilities
    Catalog {
        #[command(subcommand)]
        command: CatalogCommand,
    },
    /// Show detected and active game folders
    Detect {
        #[arg(long)]
        json: bool,
    },
    /// Show catalog + install status for all games
    Status {
        #[arg(long)]
        json: bool,
    },
    /// Install or update the Greek translation for a game
    Install {
        #[arg(long)]
        game_id: String,
        #[arg(long)]
        game_dir: Option<PathBuf>,
        #[arg(long, value_enum)]
        mode: Option<CliInstallMode>,
        /// Translation style id (e.g. full or subtitles; default: preserve installed or first)
        #[arg(long)]
        style: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Run the engine check and print the updated state
    Check {
        #[arg(long)]
        game_id: String,
        #[arg(long)]
        game_dir: Option<PathBuf>,
        #[arg(long)]
        json: bool,
    },
    /// Restore original game files
    Restore {
        #[arg(long)]
        game_id: String,
        #[arg(long)]
        game_dir: Option<PathBuf>,
        #[arg(long)]
        json: bool,
    },
}

#[derive(Subcommand, Debug)]
enum CatalogCommand {
    /// Validate a built catalog JSON file
    Validate {
        #[arg(long)]
        catalog: PathBuf,
    },
}

#[derive(Clone, Copy, Debug, ValueEnum)]
enum CliInstallMode {
    Overlay,
    Archive,
}

impl From<CliInstallMode> for InstallMode {
    fn from(value: CliInstallMode) -> Self {
        match value {
            CliInstallMode::Overlay => InstallMode::Overlay,
            CliInstallMode::Archive => InstallMode::Archive,
        }
    }
}

enum CliError {
    Api(ApiError),
    Validation(ApiError),
    Internal(String),
}

impl CliError {
    fn exit_code(&self) -> u8 {
        match self {
            CliError::Validation(_) => EXIT_VALIDATION,
            CliError::Api(_) | CliError::Internal(_) => EXIT_OPERATION,
        }
    }

    fn print(&self) {
        eprint!("{}", self.diagnostic());
    }

    fn diagnostic(&self) -> String {
        match self {
            CliError::Api(error) => format_api_error(error, None),
            CliError::Validation(error) => {
                let context = if error.code == "CATALOG_INVALID" {
                    "catalog invalid"
                } else {
                    "catalog validation failed"
                };
                format_api_error(error, Some(context))
            }
            CliError::Internal(message) => format!("error: {message}\n"),
        }
    }
}

fn format_api_error(error: &ApiError, context: Option<&str>) -> String {
    let prefix = context
        .map(|context| format!("{context}: "))
        .unwrap_or_default();
    let mut diagnostic = format!("error: {prefix}{}: {}\n", error.code, error.message);
    if let Some(detail) = &error.detail {
        diagnostic.push_str(&format!("detail: {}\n", detail.escape_debug()));
    }
    diagnostic
}

impl From<ApiError> for CliError {
    fn from(value: ApiError) -> Self {
        CliError::Api(value)
    }
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(cli) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            error.print();
            ExitCode::from(error.exit_code())
        }
    }
}

/// CLI directory flags may be relative; core path resolution requires
/// absolute `ELLINIFY_*_DIR` values, so absolutize against the CWD here.
fn absolutize(dir: &std::path::Path) -> PathBuf {
    if dir.is_absolute() {
        dir.to_path_buf()
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(dir))
            .unwrap_or_else(|_| dir.to_path_buf())
    }
}

fn build_service(cli: &Cli) -> Result<AppService, CliError> {
    let mut env = AppEnv::from_process().map_err(ApiError::from_core)?;
    if let Some(dir) = &cli.config_dir {
        env.vars.insert(
            ENV_CONFIG_DIR.to_string(),
            absolutize(dir).to_string_lossy().into_owned(),
        );
    }
    if let Some(dir) = &cli.cache_dir {
        env.vars.insert(
            ENV_CACHE_DIR.to_string(),
            absolutize(dir).to_string_lossy().into_owned(),
        );
    }
    if let Some(dir) = &cli.log_dir {
        env.vars.insert(
            ENV_LOG_DIR.to_string(),
            absolutize(dir).to_string_lossy().into_owned(),
        );
    }
    let paths = AppPaths::from_env(&env).map_err(ApiError::from_core)?;
    let mut service = AppService::new(paths);
    if let Some(path) = &cli.catalog_file {
        service = service.with_catalog_file(path.clone());
    }
    if let Some(url) = &cli.catalog_url {
        service = service.with_catalog_url(url.clone());
    }
    Ok(service)
}

fn run(cli: Cli) -> Result<(), CliError> {
    match &cli.command {
        Command::Catalog { command } => run_catalog(command),
        Command::Detect { json } => {
            let service = build_service(&cli)?;
            let state = service.get_app_state(GetAppStateOptions::default());
            if *json {
                print_json!(state);
            } else {
                print_detect_human(&state);
            }
            Ok(())
        }
        Command::Status { json } => {
            let service = build_service(&cli)?;
            let state = service.get_app_state(GetAppStateOptions::default());
            if *json {
                print_json!(state);
            } else {
                print_status_human(&state);
            }
            Ok(())
        }
        Command::Install {
            game_id,
            game_dir,
            mode,
            style,
            json,
        } => {
            let service = build_service(&cli)?;
            set_manual_dir(&service, game_id, game_dir.as_ref())?;
            let result = service.install_mod_with_style(
                game_id,
                mode.map(InstallMode::from),
                style.as_deref(),
                &mut |event| {
                    eprintln!(
                        "[{:>3}%] {} — {}",
                        event.percent,
                        messages_el::install_phase_label(event.phase),
                        event.message_el
                    );
                },
            )?;
            if *json {
                print_json!(result);
            } else {
                println!(
                    "installed {}/{} {} at {}",
                    result.game_id, result.mod_id, result.version, result.installed_path
                );
                println!(
                    "check: {} ({} items)",
                    if result.check.ok { "ok" } else { "failed" },
                    result.check.items.len()
                );
                print_state_summary(&result.state);
            }
            Ok(())
        }
        Command::Check {
            game_id,
            game_dir,
            json,
        } => {
            let service = build_service(&cli)?;
            set_manual_dir(&service, game_id, game_dir.as_ref())?;
            let state = service.check_mod(game_id)?;
            if *json {
                print_json!(state);
            } else {
                print_status_human(&state);
            }
            Ok(())
        }
        Command::Restore {
            game_id,
            game_dir,
            json,
        } => {
            let service = build_service(&cli)?;
            set_manual_dir(&service, game_id, game_dir.as_ref())?;
            let result = service.restore_mod(game_id)?;
            if *json {
                print_json!(result);
            } else {
                println!(
                    "restore {}: kind={:?} outcome={:?} keptBackup={}",
                    result.game_id, result.kind, result.outcome, result.kept_backup
                );
                println!("{}", result.message_el);
                print_state_summary(&result.state);
            }
            Ok(())
        }
    }
}

fn run_catalog(command: &CatalogCommand) -> Result<(), CliError> {
    match command {
        CatalogCommand::Validate { catalog } => match Catalog::from_file(catalog) {
            Ok(parsed) => {
                let mod_count: usize = parsed.games.iter().map(|game| game.mods.len()).sum();
                println!("ok: {} games, {} mods", parsed.games.len(), mod_count);
                Ok(())
            }
            Err(error) => Err(CliError::Validation(ApiError::from_core(error))),
        },
    }
}

fn set_manual_dir(
    service: &AppService,
    game_id: &str,
    game_dir: Option<&PathBuf>,
) -> Result<(), CliError> {
    if let Some(dir) = game_dir {
        let raw = dir.to_string_lossy().into_owned();
        service.set_manual_game_dir(game_id, &raw)?;
    }
    Ok(())
}

fn source_label(source: &ellinify_api::dto::DetectedCandidate) -> &'static str {
    match source.source {
        ellinify_api::dto::DetectionSource::Steam => "steam",
        ellinify_api::dto::DetectionSource::Manual => "manual",
    }
}

fn location_label(status: InstallLocationStatus) -> &'static str {
    match status {
        InstallLocationStatus::Ok => "ok",
        InstallLocationStatus::Invalid => "invalid",
        InstallLocationStatus::NotFound => "not_found",
    }
}

fn print_detect_human(state: &AppStateView) {
    if state.catalog.source == ellinify_api::dto::CatalogSource::None {
        println!("catalog: none");
        if let Some(error) = &state.catalog.error {
            println!("catalog error: {}: {}", error.code, error.message);
        }
        return;
    }
    for game in &state.games {
        match &game.install.active {
            Some(active) if active.valid => {
                println!("{}: ok {} ({})", game.id, active.path, source_label(active))
            }
            Some(active) => println!(
                "{}: invalid {} ({}) — {}",
                game.id,
                active.path,
                source_label(active),
                active.problems.join("; ")
            ),
            None if game.install.detections.is_empty() => println!("{}: not_found", game.id),
            None => println!(
                "{}: invalid ({} candidate(s), none valid)",
                game.id,
                game.install.detections.len()
            ),
        }
    }
}

fn print_status_human(state: &AppStateView) {
    println!("{} {}", state.app.name, state.app.version);
    println!("{}", format_catalog_summary(&state.catalog));
    for game in &state.games {
        print_game_human(game);
    }
}

fn format_catalog_summary(status: &CatalogStatus) -> String {
    let fetched = status.fetched_at.as_deref().unwrap_or("-");
    let mut summary = format!(
        "catalog: {:?} fetchedAt={} stale={}",
        status.source, fetched, status.stale
    );
    if let Some(error) = &status.error {
        summary.push_str(&format!(" error={}: {}", error.code, error.message));
    }
    summary
}

fn print_state_summary(state: &AppStateView) {
    for game in &state.games {
        if let Some(active) = &game.install.active {
            if active.valid {
                print_game_human(game);
            }
        }
    }
}

fn print_game_human(game: &GameView) {
    let location = match &game.install.active {
        Some(active) => format!(
            "{} {} ({})",
            location_label(game.install.status),
            active.path,
            source_label(active)
        ),
        None => location_label(game.install.status).to_string(),
    };
    println!("{}: {}\n  install: {}", game.id, game.title_el, location);
    for game_mod in &game.mods {
        let state = &game_mod.install_state;
        let mode = state
            .mode
            .map(|mode| format!(" mode={mode}"))
            .unwrap_or_default();
        let style = state
            .installed_style
            .as_deref()
            .map(|style| format!(" style={style}"))
            .unwrap_or_default();
        println!(
            "  mod {} {}: {}{}{} version={}",
            game_mod.summary.id,
            game_mod.summary.version,
            install_status_label(state.status),
            mode,
            style,
            state.installed_version.as_deref().unwrap_or("-")
        );
        if let Some(message) = &state.message_el {
            println!("    {message}");
        }
        if let Some(check) = &state.check {
            println!(
                "    check: {} ({} items)",
                if check.ok { "ok" } else { "failed" },
                check.items.len()
            );
            for item in &check.items {
                if item.status != CheckItemStatus::Ok || !check.ok {
                    let detail = item.detail_el.as_deref().unwrap_or("");
                    println!(
                        "      [{}] {} ({}) {}",
                        check_status_label(item.status),
                        item.label_el,
                        item.id,
                        detail
                    );
                }
            }
        }
    }
}

fn install_status_label(status: ellinify_api::dto::InstallStatus) -> &'static str {
    match status {
        ellinify_api::dto::InstallStatus::NotInstalled => "not_installed",
        ellinify_api::dto::InstallStatus::Installed => "installed",
        ellinify_api::dto::InstallStatus::UpdateAvailable => "update_available",
        ellinify_api::dto::InstallStatus::NeedsRepair => "needs_repair",
        ellinify_api::dto::InstallStatus::LegacyInstalled => "legacy_installed",
        ellinify_api::dto::InstallStatus::BackupDamaged => "backup_damaged",
        ellinify_api::dto::InstallStatus::Interrupted => "interrupted",
        ellinify_api::dto::InstallStatus::ForeignOverlay => "foreign_overlay",
        ellinify_api::dto::InstallStatus::Unsupported => "unsupported",
    }
}

fn check_status_label(status: CheckItemStatus) -> &'static str {
    match status {
        CheckItemStatus::Ok => "ok",
        CheckItemStatus::Warn => "warn",
        CheckItemStatus::Fail => "fail",
        CheckItemStatus::Info => "info",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_validation_error_shows_greek_message_and_keeps_exit_code() {
        let error = CliError::Validation(ApiError::new(
            "CATALOG_INVALID",
            Some("missing games".to_string()),
        ));

        assert_eq!(error.exit_code(), EXIT_VALIDATION);
        let diagnostic = error.diagnostic();
        assert!(diagnostic.contains("catalog invalid: CATALOG_INVALID"));
        assert!(diagnostic.contains(messages_el::error_message("CATALOG_INVALID")));
        assert!(diagnostic.contains("detail: missing games"));
    }

    #[test]
    fn api_error_details_cannot_inject_extra_terminal_lines() {
        let error = CliError::Api(ApiError::new(
            "GAME_DIR_INVALID",
            Some("bad\nerror: forged".to_string()),
        ));

        let diagnostic = error.diagnostic();
        assert!(diagnostic.contains("detail: bad\\nerror: forged"));
        assert!(!diagnostic.contains("detail: bad\nerror: forged"));
    }

    #[test]
    fn human_catalog_summary_includes_the_greek_error_message() {
        let status = CatalogStatus {
            source: CatalogSource::None,
            fetched_at: None,
            stale: false,
            error: Some(ApiError::new("CATALOG_FETCH_FAILED", None)),
        };

        let summary = format_catalog_summary(&status);
        assert!(summary.contains("error=CATALOG_FETCH_FAILED"));
        assert!(summary.contains(messages_el::error_message("CATALOG_FETCH_FAILED")));
    }
}
