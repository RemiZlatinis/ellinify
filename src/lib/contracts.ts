export type Platform = "windows" | "linux";
export type StoreKind = "steam" | "gog";

export const ERROR_CODES = [
  "CATALOG_FETCH_FAILED",
  "CATALOG_INVALID",
  "CATALOG_UNSUPPORTED_VERSION",
  "GAME_UNKNOWN",
  "GAME_DIR_INVALID",
  "GAME_DIR_NOT_WRITABLE",
  "CONFIG_ARCHCFG_MISSING",
  "CONFIG_INVALID_CRLF",
  "PAYLOAD_DOWNLOAD_FAILED",
  "PAYLOAD_HASH_MISMATCH",
  "PAYLOAD_EXTRACT_FAILED",
  "PAYLOAD_UNSAFE_PATH",
  "OVERLAY_FOREIGN_FILES",
  "LEGACY_INSTALL_PRESENT",
  "BACKUP_EXISTS",
  "BACKUP_DAMAGED",
  "BACKUP_MISSING",
  "INSTALL_INTERRUPTED",
  "INSTALL_FAILED",
  "RESTORE_REFUSED",
  "RESTORE_FAILED",
  "NOT_INSTALLED",
  "UNSUPPORTED_PLATFORM",
  "ARCHIVE_MODE_UNAVAILABLE",
  "MOD_STYLE_UNKNOWN",
  "OPEN_PATH_FAILED",
  "IO_ERROR",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export function isErrorCode(value: string): value is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(value);
}

export interface ApiError {
  code: string;
  message: string;
  detail: string | null;
  retryable: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  subtitleEl: string;
  catalogUrl: string;
  platform: Platform;
}

export type CatalogSource = "remote" | "cache" | "none";

export interface CatalogStatus {
  source: CatalogSource;
  fetchedAt: string | null;
  stale: boolean;
  error: ApiError | null;
}

export interface GameStore {
  store: StoreKind;
  appId: string | null;
}

export type DetectionSource = "steam" | "manual";

export interface DetectedCandidate {
  path: string;
  source: DetectionSource;
  valid: boolean;
  problems: string[];
}

export type InstallLocationStatus = "not_found" | "invalid" | "ok";

export interface GameInstallView {
  detections: DetectedCandidate[];
  manualPath: string | null;
  active: DetectedCandidate | null;
  status: InstallLocationStatus;
}

export interface ChangelogEntryView {
  version: string;
  date: string;
  itemsEl: string[];
}

export interface ModStyleView {
  id: string;
  nameEl: string;
  descriptionEl: string;
}

export interface ModSummaryView {
  id: string;
  nameEl: string;
  version: string;
  sizeBytes: number;
  releasedAt: string;
  summaryEl: string;
  notesEl: string[];
  changelogEl: ChangelogEntryView[];
  supportsArchiveMode: boolean;
  styles: ModStyleView[];
}

export type InstallStatus =
  | "not_installed"
  | "installed"
  | "update_available"
  | "needs_repair"
  | "legacy_installed"
  | "backup_damaged"
  | "interrupted"
  | "foreign_overlay"
  | "unsupported";

export type CheckItemStatus = "ok" | "warn" | "fail" | "info";

export interface CheckItemView {
  id: string;
  labelEl: string;
  status: CheckItemStatus;
  detailEl: string | null;
}

export interface CheckReportView {
  ok: boolean;
  items: CheckItemView[];
}

export type InstallMode = "overlay" | "archive";

export interface InstallStateView {
  status: InstallStatus;
  installedModId: string | null;
  installedVersion: string | null;
  installedAt: string | null;
  mode: InstallMode | null;
  installedStyle: string | null;
  check: CheckReportView | null;
  messageEl: string | null;
}

export interface ModView extends ModSummaryView {
  installState: InstallStateView;
}

export interface GameView {
  id: string;
  title: string;
  titleEl: string;
  summaryEl: string;
  platforms: Platform[];
  stores: GameStore[];
  install: GameInstallView;
  mods: ModView[];
}

export interface AppStateView {
  app: AppInfo;
  catalog: CatalogStatus;
  games: GameView[];
}

export type ProgressPhase =
  | "preparing"
  | "downloading"
  | "verifying"
  | "extracting"
  | "installing"
  | "finalizing"
  | "done"
  | "failed";

export interface InstallProgressEvent {
  gameId: string;
  phase: ProgressPhase;
  percent: number;
  downloadedBytes: number | null;
  totalBytes: number | null;
  messageEl: string;
}

export const INSTALL_PROGRESS_EVENT = "install-progress" as const;

export interface InstallResultView {
  gameId: string;
  modId: string;
  version: string;
  installedPath: string;
  check: CheckReportView;
  state: AppStateView;
}

export type RestoreKind = "app" | "legacy" | "none";
export type RestoreOutcome = "restored" | "partial" | "nothing_to_restore";

export interface RestoreResultView {
  gameId: string;
  kind: RestoreKind;
  outcome: RestoreOutcome;
  keptBackup: boolean;
  keptFiles: string[];
  messageEl: string;
  state: AppStateView;
}

export type KnownPathKind =
  | "gameDir"
  | "backupDir"
  | "configDir"
  | "logsDir"
  | "cacheDir";

export interface GetAppStateArgs {
  refreshCatalog?: boolean;
  refreshDetection?: boolean;
}

export type EmptyArgs = Record<string, never>;

export interface SetManualGameDirArgs {
  gameId: string;
  path: string;
}

export interface ClearManualGameDirArgs {
  gameId: string;
}

export interface InstallModArgs {
  gameId: string;
  mode?: InstallMode;
  style?: string;
}

export interface RestoreModArgs {
  gameId: string;
}

export interface CheckModArgs {
  gameId: string;
}

export interface OpenKnownPathArgs {
  kind: KnownPathKind;
  gameId?: string;
}

export type CommandName =
  | "get_app_state"
  | "refresh_catalog"
  | "refresh_detection"
  | "set_manual_game_dir"
  | "clear_manual_game_dir"
  | "install_mod"
  | "restore_mod"
  | "check_mod"
  | "open_known_path"
  | "restart_as_admin";

export interface CommandArgsMap {
  get_app_state: GetAppStateArgs;
  refresh_catalog: EmptyArgs;
  refresh_detection: EmptyArgs;
  set_manual_game_dir: SetManualGameDirArgs;
  clear_manual_game_dir: ClearManualGameDirArgs;
  install_mod: InstallModArgs;
  restore_mod: RestoreModArgs;
  check_mod: CheckModArgs;
  open_known_path: OpenKnownPathArgs;
  restart_as_admin: EmptyArgs;
}

export interface CommandResultMap {
  get_app_state: AppStateView;
  refresh_catalog: AppStateView;
  refresh_detection: AppStateView;
  set_manual_game_dir: AppStateView;
  clear_manual_game_dir: AppStateView;
  install_mod: InstallResultView;
  restore_mod: RestoreResultView;
  check_mod: AppStateView;
  open_known_path: void;
  restart_as_admin: void;
}

export type RecipeKind = "overlay" | "archive";
export type ArchCfgStrategy = "append_end" | "insert_after_hotchunk";
export type CompatArchiveKind = "som-archive";

export interface SourceGameStore {
  store: StoreKind;
  app_id?: string | null;
  steam_dir_hints?: string[];
}

export interface GameValidation {
  strong_markers: string[];
  loose_globs: string[];
}

export interface SourceGame {
  schema_version: 1;
  id: string;
  title: string;
  title_el: string;
  summary_el: string;
  stores: SourceGameStore[];
  platforms: Platform[];
  validation: GameValidation;
  mods: string[];
}

export interface SourcePayloadRef {
  id: string;
  archive: string;
  url?: string;
}

export interface RecipeFile {
  payload_file: string;
  dest: string;
}

export interface ConfigLine {
  path: string;
  line: string;
  strategy: ArchCfgStrategy;
  require_crlf: boolean;
}

export interface CompatArchiveMode {
  kind: CompatArchiveKind;
  required_payload_files: string[];
}

export interface RecipeStyle {
  id: string;
  name_el: string;
  description_el: string;
  files: RecipeFile[];
  compat_archive_mode?: CompatArchiveMode;
}

export interface Recipe {
  kind: RecipeKind;
  config_line: ConfigLine;
  styles: RecipeStyle[];
}

export interface BackupConfig {
  dir: string;
  legacy_dirs: string[];
}

export interface ChangelogEntry {
  version: string;
  date: string;
  items_el: string[];
}

export interface SourceMod {
  schema_version: 1;
  game_id: string;
  id: string;
  name_el: string;
  version: string;
  released_at: string;
  summary_el: string;
  payload: SourcePayloadRef;
  recipe: Recipe;
  backup: BackupConfig;
  notes_el: string[];
  changelog_el: ChangelogEntry[];
  credits_ref: string;
  license: string;
}

export interface PayloadFile {
  name: string;
  sha256: string;
  size: number;
}

export interface PayloadSpec {
  url: string;
  sha256: string;
  size: number;
  files: PayloadFile[];
}

export type BuiltMod = Omit<SourceMod, "payload"> & { payload: PayloadSpec };
export type BuiltGame = Omit<SourceGame, "mods"> & { mods: BuiltMod[] };

export interface BuiltCatalog {
  schema_version: 1;
  generated_at: string;
  app_min_version: string;
  site_url: string;
  games: BuiltGame[];
}

export interface PayloadIndexEntry {
  id: string;
  archive: string;
  sha256: string;
  size: number;
  files: PayloadFile[];
}

export interface PayloadIndex {
  schema_version: 1;
  payloads: PayloadIndexEntry[];
}
