use std::collections::BTreeSet;

use ellinify_api::dto::{
    ApiError, AppInfo, AppStateView, CatalogSource, CatalogStatus, ChangelogEntryView,
    CheckItemStatus, CheckItemView, CheckReportView, DetectedCandidate, DetectionSource,
    GameInstallView, GameStore, GameView, InstallLocationStatus, InstallMode, InstallProgressEvent,
    InstallResultView, InstallStateView, InstallStatus, KnownPathKind, ModStyleView,
    ModSummaryView, ModView, Platform, ProgressPhase, RestoreKind, RestoreOutcome,
    RestoreResultView, StoreKind,
};
use serde::Serialize;
use serde_json::{json, Value};

fn keys<T: Serialize>(value: &T) -> BTreeSet<String> {
    let json: Value = serde_json::to_value(value).expect("serialize DTO");
    json.as_object()
        .expect("DTO serializes to object")
        .keys()
        .cloned()
        .collect()
}

fn expected(names: &[&str]) -> BTreeSet<String> {
    names.iter().map(|name| (*name).to_string()).collect()
}

fn sample_error() -> ApiError {
    ApiError::new("GAME_DIR_INVALID", Some("technical detail".to_string()))
}

fn sample_check_report() -> CheckReportView {
    CheckReportView {
        ok: true,
        items: vec![CheckItemView {
            id: "manifest".to_string(),
            label_el: "Αρχείο καταγραφής".to_string(),
            status: CheckItemStatus::Ok,
            detail_el: Some("Το αρχείο καταγραφής είναι έγκυρο.".to_string()),
        }],
    }
}

fn sample_install_state() -> InstallStateView {
    InstallStateView {
        status: InstallStatus::Installed,
        installed_mod_id: Some("greek-el".to_string()),
        installed_version: Some("0.1.0".to_string()),
        installed_at: Some("2026-12-29T12:00:00Z".to_string()),
        mode: Some(InstallMode::Overlay),
        installed_style: Some("full".to_string()),
        check: Some(sample_check_report()),
        message_el: Some("Η μετάφραση είναι εγκατεστημένη.".to_string()),
    }
}

fn sample_summary() -> ModSummaryView {
    ModSummaryView {
        id: "greek-el".to_string(),
        name_el: "Ελληνικά (Κείμενο)".to_string(),
        version: "0.1.0".to_string(),
        size_bytes: 2_978_714,
        released_at: "2026-12-29".to_string(),
        summary_el: "Σύνοψη".to_string(),
        notes_el: vec!["Σημείωση".to_string()],
        changelog_el: vec![ChangelogEntryView {
            version: "0.1.0".to_string(),
            date: "2026-12-29".to_string(),
            items_el: vec!["Αρχική κυκλοφορία".to_string()],
        }],
        supports_archive_mode: true,
        styles: vec![ModStyleView {
            id: "full".to_string(),
            name_el: "Πλήρη ελληνικά".to_string(),
            description_el: "Όλα τα κείμενα στα ελληνικά.".to_string(),
        }],
    }
}

fn sample_game_view() -> GameView {
    GameView {
        id: "shadow-of-mordor-goty".to_string(),
        title: "Middle-earth™: Shadow of Mordor™ — Game of the Year Edition".to_string(),
        title_el: "Middle-earth: Shadow of Mordor — Game of the Year Edition".to_string(),
        summary_el: "Σύνοψη".to_string(),
        platforms: vec![Platform::Windows, Platform::Linux],
        stores: vec![GameStore {
            store: StoreKind::Steam,
            app_id: Some("241930".to_string()),
        }],
        install: GameInstallView {
            detections: vec![DetectedCandidate {
                path: "/games/SoM".to_string(),
                source: DetectionSource::Steam,
                valid: true,
                problems: Vec::new(),
            }],
            manual_path: None,
            active: Some(DetectedCandidate {
                path: "/games/SoM".to_string(),
                source: DetectionSource::Steam,
                valid: true,
                problems: Vec::new(),
            }),
            status: InstallLocationStatus::Ok,
        },
        mods: vec![ModView {
            summary: sample_summary(),
            install_state: sample_install_state(),
        }],
    }
}

fn sample_state() -> AppStateView {
    AppStateView {
        app: AppInfo {
            name: "Ellinify".to_string(),
            version: "0.1.0".to_string(),
            subtitle_el: "Ελληνικές μεταφράσεις για παιχνίδια PC".to_string(),
            catalog_url: "https://ellinify.example/catalog/v1/catalog.json".to_string(),
            platform: Platform::Linux,
        },
        catalog: CatalogStatus {
            source: CatalogSource::Remote,
            fetched_at: Some("2026-12-29T12:00:00Z".to_string()),
            stale: false,
            error: Some(sample_error()),
        },
        games: vec![sample_game_view()],
    }
}

#[test]
fn dto_json_field_names_match_contracts_ts() {
    assert_eq!(
        keys(&sample_error()),
        expected(&["code", "message", "detail", "retryable"])
    );
    let state = sample_state();
    assert_eq!(
        keys(&state.app),
        expected(&["name", "version", "subtitleEl", "catalogUrl", "platform"])
    );
    assert_eq!(
        keys(&state.catalog),
        expected(&["source", "fetchedAt", "stale", "error"])
    );
    let catalog_error = state.catalog.error.as_ref().expect("error");
    assert_eq!(
        keys(catalog_error),
        expected(&["code", "message", "detail", "retryable"])
    );
    let game = &state.games[0];
    assert_eq!(
        keys(game),
        expected(&[
            "id",
            "title",
            "titleEl",
            "summaryEl",
            "platforms",
            "stores",
            "install",
            "mods"
        ])
    );
    assert_eq!(keys(&game.stores[0]), expected(&["store", "appId"]));
    assert_eq!(
        keys(&game.install),
        expected(&["detections", "manualPath", "active", "status"])
    );
    assert_eq!(
        keys(&game.install.detections[0]),
        expected(&["path", "source", "valid", "problems"])
    );
    let mod_view = &game.mods[0];
    assert_eq!(
        keys(mod_view),
        expected(&[
            "id",
            "nameEl",
            "version",
            "sizeBytes",
            "releasedAt",
            "summaryEl",
            "notesEl",
            "changelogEl",
            "supportsArchiveMode",
            "styles",
            "installState"
        ])
    );
    assert_eq!(keys(&mod_view.summary), {
        let mut set = expected(&[
            "id",
            "nameEl",
            "version",
            "sizeBytes",
            "releasedAt",
            "summaryEl",
            "notesEl",
            "changelogEl",
            "supportsArchiveMode",
            "styles",
        ]);
        set.remove("__never__");
        set
    });
    assert_eq!(
        keys(&mod_view.summary.changelog_el[0]),
        expected(&["version", "date", "itemsEl"])
    );
    assert_eq!(
        keys(&mod_view.install_state),
        expected(&[
            "status",
            "installedModId",
            "installedVersion",
            "installedAt",
            "mode",
            "installedStyle",
            "check",
            "messageEl"
        ])
    );
    let check = mod_view.install_state.check.as_ref().expect("check");
    assert_eq!(keys(check), expected(&["ok", "items"]));
    assert_eq!(
        keys(&check.items[0]),
        expected(&["id", "labelEl", "status", "detailEl"])
    );
    assert_eq!(keys(&state), expected(&["app", "catalog", "games"]));
}

#[test]
fn dto_nested_json_uses_camel_case_and_nullable_fields() {
    let state = sample_state();
    let value = serde_json::to_value(&state).expect("serialize state");
    assert_eq!(
        value["app"]["catalogUrl"],
        "https://ellinify.example/catalog/v1/catalog.json"
    );
    assert_eq!(
        value["app"]["subtitleEl"],
        "Ελληνικές μεταφράσεις για παιχνίδια PC"
    );
    assert_eq!(value["catalog"]["fetchedAt"], "2026-12-29T12:00:00Z");
    assert_eq!(value["catalog"]["error"]["detail"], "technical detail");
    assert_eq!(
        value["games"][0]["titleEl"],
        "Middle-earth: Shadow of Mordor — Game of the Year Edition"
    );
    assert_eq!(value["games"][0]["stores"][0]["appId"], "241930");
    assert_eq!(value["games"][0]["install"]["manualPath"], Value::Null);
    assert_eq!(value["games"][0]["mods"][0]["sizeBytes"], 2_978_714u64);
    assert_eq!(value["games"][0]["mods"][0]["supportsArchiveMode"], true);
    assert_eq!(value["games"][0]["mods"][0]["styles"][0]["id"], "full");
    assert_eq!(
        value["games"][0]["mods"][0]["styles"][0]["descriptionEl"],
        "Όλα τα κείμενα στα ελληνικά."
    );
    assert_eq!(
        value["games"][0]["mods"][0]["installState"]["installedStyle"],
        "full"
    );
    assert_eq!(
        value["games"][0]["mods"][0]["changelogEl"][0]["itemsEl"][0],
        "Αρχική κυκλοφορία"
    );
    assert_eq!(
        value["games"][0]["mods"][0]["installState"]["installedModId"],
        "greek-el"
    );
    assert_eq!(
        value["games"][0]["mods"][0]["installState"]["installedAt"],
        "2026-12-29T12:00:00Z"
    );
    assert_eq!(
        value["games"][0]["mods"][0]["installState"]["check"]["items"][0]["labelEl"],
        "Αρχείο καταγραφής"
    );
    assert_eq!(
        value["games"][0]["mods"][0]["installState"]["check"]["items"][0]["detailEl"],
        "Το αρχείο καταγραφής είναι έγκυρο."
    );
    // ModView summary is flattened into the mod object.
    assert!(value["games"][0]["mods"][0].get("summary").is_none());
}

#[test]
fn progress_install_and_restore_views_match_contracts() {
    let progress = InstallProgressEvent {
        game_id: "shadow-of-war".to_string(),
        phase: ProgressPhase::Downloading,
        percent: 42,
        downloaded_bytes: Some(1234),
        total_bytes: Some(5678),
        message_el: "Κατεβάζουμε τη μετάφραση…".to_string(),
    };
    assert_eq!(
        keys(&progress),
        expected(&[
            "gameId",
            "phase",
            "percent",
            "downloadedBytes",
            "totalBytes",
            "messageEl"
        ])
    );
    let progress_json = serde_json::to_value(&progress).unwrap();
    assert_eq!(progress_json["percent"], 42);
    assert_eq!(progress_json["downloadedBytes"], 1234);
    assert_eq!(progress_json["totalBytes"], 5678);
    assert_eq!(progress_json["phase"], "downloading");

    let install = InstallResultView {
        game_id: "shadow-of-war".to_string(),
        mod_id: "greek-el".to_string(),
        version: "0.1.0".to_string(),
        installed_path: "/games/SoW".to_string(),
        check: sample_check_report(),
        state: sample_state(),
    };
    assert_eq!(
        keys(&install),
        expected(&[
            "gameId",
            "modId",
            "version",
            "installedPath",
            "check",
            "state"
        ])
    );
    let install_json = serde_json::to_value(&install).unwrap();
    assert_eq!(install_json["installedPath"], "/games/SoW");
    assert_eq!(install_json["gameId"], "shadow-of-war");

    let restore = RestoreResultView {
        game_id: "shadow-of-mordor-goty".to_string(),
        kind: RestoreKind::Legacy,
        outcome: RestoreOutcome::NothingToRestore,
        kept_backup: true,
        kept_files: vec!["el_overlay/globalbundles/globalresources_en.embb".to_string()],
        message_el: "Δεν υπάρχει κάτι να επανέλθει.".to_string(),
        state: sample_state(),
    };
    assert_eq!(
        keys(&restore),
        expected(&[
            "gameId",
            "kind",
            "outcome",
            "keptBackup",
            "keptFiles",
            "messageEl",
            "state"
        ])
    );
    let restore_json = serde_json::to_value(&restore).unwrap();
    assert_eq!(restore_json["kind"], "legacy");
    assert_eq!(restore_json["outcome"], "nothing_to_restore");
    assert_eq!(restore_json["keptBackup"], true);
    assert_eq!(
        restore_json["keptFiles"][0],
        "el_overlay/globalbundles/globalresources_en.embb"
    );
    assert_eq!(restore_json["gameId"], "shadow-of-mordor-goty");
}

#[test]
fn enum_serialization_matches_contract_unions() {
    let cases: Vec<(String, &str)> = vec![
        (
            serde_json::to_string(&Platform::Windows).unwrap(),
            "\"windows\"",
        ),
        (
            serde_json::to_string(&Platform::Linux).unwrap(),
            "\"linux\"",
        ),
        (
            serde_json::to_string(&StoreKind::Steam).unwrap(),
            "\"steam\"",
        ),
        (serde_json::to_string(&StoreKind::Gog).unwrap(), "\"gog\""),
        (
            serde_json::to_string(&DetectionSource::Steam).unwrap(),
            "\"steam\"",
        ),
        (
            serde_json::to_string(&DetectionSource::Manual).unwrap(),
            "\"manual\"",
        ),
        (
            serde_json::to_string(&InstallLocationStatus::NotFound).unwrap(),
            "\"not_found\"",
        ),
        (
            serde_json::to_string(&InstallLocationStatus::Invalid).unwrap(),
            "\"invalid\"",
        ),
        (
            serde_json::to_string(&InstallLocationStatus::Ok).unwrap(),
            "\"ok\"",
        ),
        (
            serde_json::to_string(&InstallStatus::NotInstalled).unwrap(),
            "\"not_installed\"",
        ),
        (
            serde_json::to_string(&InstallStatus::Installed).unwrap(),
            "\"installed\"",
        ),
        (
            serde_json::to_string(&InstallStatus::UpdateAvailable).unwrap(),
            "\"update_available\"",
        ),
        (
            serde_json::to_string(&InstallStatus::NeedsRepair).unwrap(),
            "\"needs_repair\"",
        ),
        (
            serde_json::to_string(&InstallStatus::LegacyInstalled).unwrap(),
            "\"legacy_installed\"",
        ),
        (
            serde_json::to_string(&InstallStatus::BackupDamaged).unwrap(),
            "\"backup_damaged\"",
        ),
        (
            serde_json::to_string(&InstallStatus::Interrupted).unwrap(),
            "\"interrupted\"",
        ),
        (
            serde_json::to_string(&InstallStatus::ForeignOverlay).unwrap(),
            "\"foreign_overlay\"",
        ),
        (
            serde_json::to_string(&InstallStatus::Unsupported).unwrap(),
            "\"unsupported\"",
        ),
        (
            serde_json::to_string(&CheckItemStatus::Ok).unwrap(),
            "\"ok\"",
        ),
        (
            serde_json::to_string(&CheckItemStatus::Warn).unwrap(),
            "\"warn\"",
        ),
        (
            serde_json::to_string(&CheckItemStatus::Fail).unwrap(),
            "\"fail\"",
        ),
        (
            serde_json::to_string(&CheckItemStatus::Info).unwrap(),
            "\"info\"",
        ),
        (
            serde_json::to_string(&InstallMode::Overlay).unwrap(),
            "\"overlay\"",
        ),
        (
            serde_json::to_string(&InstallMode::Archive).unwrap(),
            "\"archive\"",
        ),
        (
            serde_json::to_string(&KnownPathKind::GameDir).unwrap(),
            "\"gameDir\"",
        ),
        (
            serde_json::to_string(&KnownPathKind::BackupDir).unwrap(),
            "\"backupDir\"",
        ),
        (
            serde_json::to_string(&KnownPathKind::ConfigDir).unwrap(),
            "\"configDir\"",
        ),
        (
            serde_json::to_string(&KnownPathKind::LogsDir).unwrap(),
            "\"logsDir\"",
        ),
        (
            serde_json::to_string(&KnownPathKind::CacheDir).unwrap(),
            "\"cacheDir\"",
        ),
        (serde_json::to_string(&RestoreKind::App).unwrap(), "\"app\""),
        (
            serde_json::to_string(&RestoreKind::Legacy).unwrap(),
            "\"legacy\"",
        ),
        (
            serde_json::to_string(&RestoreKind::None).unwrap(),
            "\"none\"",
        ),
        (
            serde_json::to_string(&RestoreOutcome::Restored).unwrap(),
            "\"restored\"",
        ),
        (
            serde_json::to_string(&RestoreOutcome::Partial).unwrap(),
            "\"partial\"",
        ),
        (
            serde_json::to_string(&RestoreOutcome::NothingToRestore).unwrap(),
            "\"nothing_to_restore\"",
        ),
        (
            serde_json::to_string(&CatalogSource::Remote).unwrap(),
            "\"remote\"",
        ),
        (
            serde_json::to_string(&CatalogSource::Cache).unwrap(),
            "\"cache\"",
        ),
        (
            serde_json::to_string(&CatalogSource::None).unwrap(),
            "\"none\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Preparing).unwrap(),
            "\"preparing\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Downloading).unwrap(),
            "\"downloading\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Verifying).unwrap(),
            "\"verifying\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Extracting).unwrap(),
            "\"extracting\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Installing).unwrap(),
            "\"installing\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Finalizing).unwrap(),
            "\"finalizing\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Done).unwrap(),
            "\"done\"",
        ),
        (
            serde_json::to_string(&ProgressPhase::Failed).unwrap(),
            "\"failed\"",
        ),
    ];
    for (actual, expected) in cases {
        assert_eq!(actual, expected);
    }
}

#[test]
fn api_error_null_detail_serializes_as_null() {
    let error = ApiError::new("GAME_UNKNOWN", None);
    let value = serde_json::to_value(&error).unwrap();
    assert_eq!(
        value,
        json!({
            "code": "GAME_UNKNOWN",
            "message": "Το παιχνίδι δεν υπάρχει στον κατάλογο.",
            "detail": null,
            "retryable": false,
        })
    );
}
