pub const APP_NAME: &str = "Ellinify";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const SUBTITLE_EL: &str = "Ελληνικές μεταφράσεις για παιχνίδια PC";

pub const DEFAULT_SITE_URL: &str = "https://github.com/RemiZlatinis/ellinify";
pub const CATALOG_PATH: &str = "catalog/v1/catalog.json";
pub const DEFAULT_CATALOG_URL: &str =
    "https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json";

pub const BACKUP_DIR: &str = "_ellinify_backup";
pub const LEGACY_BACKUP_DIR: &str = "_greek_mod_backup";
pub const OVERLAY_DIR: &str = "el_overlay";
pub const ARCHCFG_REL: &str = "x64/default.archcfg";
pub const OVERLAY_LINE: &str = "..\\el_overlay";
pub const LEGACY_DIRS: &[&str] = &[LEGACY_BACKUP_DIR];

pub const MANIFEST_FILE: &str = "manifest.json";
pub const BACKUP_FILES_DIR: &str = "files";
pub const LEGACY_TOOLS: &[&str] = &["shadow-of-mordor-greek", "shadow-of-war-greek"];

pub const ENV_CATALOG_URL: &str = "ELLINIFY_CATALOG_URL";
pub const ENV_SITE_URL: &str = "ELLINIFY_SITE_URL";
pub const ENV_LEGACY_DIR: &str = "ELLINIFY_LEGACY_DIR";
pub const ENV_CONFIG_DIR: &str = "ELLINIFY_CONFIG_DIR";
pub const ENV_CACHE_DIR: &str = "ELLINIFY_CACHE_DIR";
pub const ENV_LOG_DIR: &str = "ELLINIFY_LOG_DIR";
