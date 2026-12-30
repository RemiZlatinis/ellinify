import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const TAURI_DIR = join(ROOT, "src-tauri");

const TAURI_NSIS_KEYS = [
  "addOrReinstall",
  "alreadyInstalled",
  "alreadyInstalledLong",
  "appRunning",
  "noPermissionToCloseApp",
  "appRunningOkKill",
  "chooseMaintenanceOption",
  "chooseHowToInstall",
  "createDesktop",
  "dontUninstall",
  "dontUninstallDowngrade",
  "failedToKillApp",
  "installingWebview2",
  "newerVersionInstalled",
  "older",
  "olderOrUnknownVersionInstalled",
  "silentDowngrades",
  "unableToUninstall",
  "uninstallApp",
  "uninstallBeforeInstalling",
  "unknown",
  "webview2AbortError",
  "webview2DownloadError",
  "webview2DownloadSuccess",
  "webview2Downloading",
  "webview2InstallError",
  "webview2InstallSuccess",
  "deleteAppData",
] as const;

function scriptEntries(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*LangString\s+(\S+)\s+\$\{LANG_GREEK\}\s+"(.*)"\s*$/.exec(line);
    if (match) entries.set(match[1]!, match[2]!);
  }
  return entries;
}

describe("Windows NSIS Greek localization", () => {
  const config = JSON.parse(readFileSync(join(TAURI_DIR, "tauri.conf.json"), "utf8")) as {
    bundle?: {
      windows?: {
        nsis?: {
          installMode?: string;
          installerIcon?: string;
          uninstallerIcon?: string;
          languages?: string[];
          customLanguageFiles?: Record<string, string>;
          installerHooks?: string;
        };
      };
    };
  };
  const nsis = config.bundle?.windows?.nsis;

  test("tauri.conf.json selects Greek and references existing icon/language files", () => {
    expect(nsis?.installMode).toBe("currentUser");
    expect(nsis?.languages).toEqual(["Greek"]);
    const greekPath = nsis?.customLanguageFiles?.Greek;
    expect(greekPath).toBe("windows/nsis-greek.nsh");
    expect(existsSync(join(TAURI_DIR, greekPath ?? ""))).toBe(true);
    expect(nsis?.installerIcon).toBe("icons/icon.ico");
    expect(nsis?.uninstallerIcon).toBe("icons/icon.ico");
    expect(existsSync(join(TAURI_DIR, nsis?.installerIcon ?? ""))).toBe(true);
    expect(nsis?.installerHooks).toBe("windows/nsis-hooks.nsh");
    expect(existsSync(join(TAURI_DIR, nsis?.installerHooks ?? ""))).toBe(true);
  });

  test("uninstall hook removes Ellinify app data only when requested and not updating", () => {
    const hooks = readFileSync(join(TAURI_DIR, "windows/nsis-hooks.nsh"), "utf8");
    expect(hooks).toContain("NSIS_HOOK_POSTUNINSTALL");
    expect(hooks).toContain("$DeleteAppDataCheckboxState = 1");
    expect(hooks).toContain("$UpdateMode <> 1");
    expect(hooks).toContain("$APPDATA\\Ellinify");
    expect(hooks).toContain("$LOCALAPPDATA\\Ellinify\\cache");
    expect(hooks).toContain("$LOCALAPPDATA\\Ellinify\\logs");
  });

  test("Greek language file defines every Tauri NSIS string with matching placeholders", () => {
    const entries = scriptEntries(
      readFileSync(join(TAURI_DIR, "windows/nsis-greek.nsh"), "utf8"),
    );
    for (const key of TAURI_NSIS_KEYS) {
      const value = entries.get(key);
      expect(value, `missing LangString ${key}`).toBeDefined();
      expect(/[Α-ω]/.test(value ?? ""), `not Greek: ${key}`).toBe(true);
    }
    const expected = {
      alreadyInstalledLong: ["${PRODUCTNAME}", "${VERSION}"],
      appRunning: ["{{product_name}}"],
      noPermissionToCloseApp: ["{{product_name}}"],
      appRunningOkKill: ["{{product_name}}"],
      chooseHowToInstall: ["${PRODUCTNAME}"],
      failedToKillApp: ["{{product_name}}"],
      newerVersionInstalled: ["${PRODUCTNAME}"],
      olderOrUnknownVersionInstalled: ["$ExistingVersionKind", "${PRODUCTNAME}"],
      uninstallApp: ["${PRODUCTNAME}"],
      webview2DownloadError: ["$Webview2DownloadResult"],
      webview2InstallError: ["$Webview2InstallExitCode"],
    } as const;
    for (const [key, tokens] of Object.entries(expected)) {
      for (const token of tokens) {
        expect(entries.get(key), `${key} must keep placeholder ${token}`).toContain(token);
      }
    }
  });
});
