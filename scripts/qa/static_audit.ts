#!/usr/bin/env bun
// A28 static audit: Tauri IPC consistency, capabilities/CSP, injection sinks, Windows cfg and secrets.
// Run: bun run scripts/qa/static_audit.ts > evidence/qa/static-audit.txt
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
function warn(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "WARN"} ${name}${detail ? ` — ${detail}` : ""}`);
}

// 1. Tauri command names and argument names vs contracts/api.ts
const EXPECTED_COMMANDS: Record<string, string[]> = {
  get_app_state: ["refreshCatalog", "refreshDetection"],
  refresh_catalog: [],
  refresh_detection: [],
  set_manual_game_dir: ["gameId", "path"],
  clear_manual_game_dir: ["gameId"],
  install_mod: ["gameId", "mode"],
  restore_mod: ["gameId"],
  check_mod: ["gameId"],
  open_known_path: ["kind", "gameId"],
};
const toSnake = (camel: string) => camel.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
const commandsRs = read("src-tauri/src/commands.rs");
const libRs = read("src-tauri/src/lib.rs");
const contractsTs = read("src/lib/contracts.ts");
const apiTs = read("src/lib/api.ts");

const rustFns = [...commandsRs.matchAll(/pub async fn (\w+)\(([\s\S]*?)\)\s*->/g)].map(
  (match) => {
    const name = match[1]!;
    const params = [...match[2]!.matchAll(/^\s*(\w+):/gm)]
      .map((param) => param[1]!)
      .filter((param) => !["app", "service", "lock"].includes(param));
    return { name, params };
  },
);
check(
  "tauri commands present",
  rustFns.length === 9 &&
    Object.keys(EXPECTED_COMMANDS).every((name) => rustFns.some((fn) => fn.name === name)),
  `found ${rustFns.map((fn) => fn.name).join(", ")}`,
);
const handlerBlock = libRs.match(/generate_handler!\[([\s\S]*?)\]/)?.[1] ?? "";
const handlerMatches = [...handlerBlock.matchAll(/commands::(\w+)/g)].map(
  (match) => match[1]!,
);
check(
  "tauri invoke_handler lists all 9 commands",
  handlerMatches.length === 9 &&
    Object.keys(EXPECTED_COMMANDS).every((name) => handlerMatches.includes(name)),
  handlerMatches.join(", "),
);
check(
  "tauri commands use rename_all camelCase",
  (commandsRs.match(/#\[tauri::command\(rename_all = "camelCase"\)\]/g) ?? []).length === 9,
  `${(commandsRs.match(/rename_all = "camelCase"/g) ?? []).length} annotations`,
);
for (const [name, camelArgs] of Object.entries(EXPECTED_COMMANDS)) {
  const fn = rustFns.find((item) => item.name === name);
  const expectedRust = camelArgs.map(toSnake).sort();
  const actualRust = [...(fn?.params ?? [])].sort();
  check(
    `command ${name} args`,
    JSON.stringify(expectedRust) === JSON.stringify(actualRust),
    `rust=[${actualRust.join(", ")}] expected=[${expectedRust.join(", ")}]`,
  );
  check(
    `contract CommandName includes ${name}`,
    new RegExp(`["']${name}["']`).test(contractsTs),
  );
  check(`api.ts references ${name}`, apiTs.includes(`"${name}"`));
}
const camelKeysUsed = [
  "refreshCatalog",
  "refreshDetection",
  "gameId",
  "path",
  "mode",
  "kind",
];
for (const key of camelKeysUsed) {
  check(`api.ts sends camelCase arg ${key}`, new RegExp(`\\b${key}\\b`).test(apiTs));
}

const eventsRs = read("src-tauri/src/events.rs");
check(
  "install-progress event name matches",
  eventsRs.includes('"install-progress"') &&
    contractsTs.includes('INSTALL_PROGRESS_EVENT = "install-progress"'),
);

// 2. Capabilities and CSP
const capability = JSON.parse(read("src-tauri/capabilities/default.json"));
check(
  "capabilities minimal (core:default + dialog:allow-open)",
  JSON.stringify(capability.permissions) ===
    JSON.stringify(["core:default", "dialog:allow-open"]) &&
    JSON.stringify(capability.windows) === JSON.stringify(["main"]),
  JSON.stringify(capability.permissions),
);
const tauriConfig = JSON.parse(read("src-tauri/tauri.conf.json"));
const csp: string = tauriConfig.app.security.csp ?? "";
check("CSP default-src 'self'", csp.includes("default-src 'self'"), csp.slice(0, 60));
check("CSP script-src 'self'", csp.includes("script-src 'self'"));
check("CSP no unsafe-eval", !csp.includes("unsafe-eval"));
check("CSP connect-src ipc", csp.includes("ipc:"));
check(
  "frontendDist exists (dist/index.html)",
  existsSync(join(root, "dist/index.html")),
);
const iconsOk = (tauriConfig.bundle.icon as string[]).every((icon: string) =>
  existsSync(join(root, "src-tauri", icon)),
);
check("all bundle icons exist", iconsOk);
check(
  "bundle targets include deb/rpm/appimage/nsis",
  JSON.stringify(tauriConfig.bundle.targets) ===
    JSON.stringify(["deb", "rpm", "appimage", "nsis"]),
);
check(
  "NSIS installMode currentUser",
  tauriConfig.bundle.windows.nsis.installMode === "currentUser",
);
const tauriCargo = read("src-tauri/Cargo.toml");
const mainRs = read("src-tauri/src/main.rs");
check(
  "crate lib name matches main.rs",
  /name = "ellinify_lib"/.test(tauriCargo) && mainRs.includes("ellinify_lib::run()"),
);
check(
  "src-tauri excluded from root workspace",
  /exclude\s*=\s*\[[^\]]*"src-tauri"/.test(read("Cargo.toml")),
);
check("src-tauri own workspace + lockfile", tauriCargo.includes("[workspace]") && existsSync(join(root, "src-tauri/Cargo.lock")));

// 3. Injection sinks in product source (tests/docs excluded)
function walk(dir: string, ext: RegExp, skipTests: boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (["node_modules", "dist", "target", ".git", "test", "tests"].includes(entry)) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) out.push(...walk(full, ext, skipTests));
    else if (ext.test(entry) && !(skipTests && /\.test\./.test(entry))) out.push(full);
  }
  return out;
}
const productFiles = [
  ...walk(join(root, "src"), /\.(ts|tsx)$/, true),
  ...walk(join(root, "website/src"), /\.(ts|astro)$/, true),
  ...walk(join(root, "scripts"), /\.ts$/, true).filter((file) => !file.includes("/qa/")),
];
const dangerous = /dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write|eval\(|new Function\(/;
const sinkHits = productFiles.filter((file) => dangerous.test(readFileSync(file, "utf8")));
check(
  "no DOM injection sinks in product TS/Astro sources",
  sinkHits.length === 0,
  sinkHits.map((file) => file.slice(root.length + 1)).join(", "),
);

// 4. External CDN / remote script or stylesheet references in app/website sources
const externalAsset = /(?:src|href)\s*=\s*["']https?:\/\/[^"']+\.(?:js|css|woff2?|ttf)["']/i;
const cdnHits = productFiles.filter((file) => {
  if (file.endsWith(".astro") || file.endsWith(".tsx") || file.endsWith(".ts")) {
    return externalAsset.test(readFileSync(file, "utf8"));
  }
  return false;
});
check(
  "no remote JS/CSS/font assets in sources",
  cdnHits.length === 0,
  cdnHits.join(", "),
);

// 5. Windows cfg review: unix-only imports outside tests
const coreSrcFiles = walk(join(root, "crates"), /\.rs$/, true).filter(
  (file) => !file.includes("/tests/"),
);
const unixHits: string[] = [];
for (const file of coreSrcFiles) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/std::os::unix/g)) {
    const before = text.slice(Math.max(0, match.index! - 200), match.index!);
    if (!before.includes("cfg(unix)")) {
      unixHits.push(`${file.slice(root.length + 1)}:${text.slice(0, match.index!).split("\n").length}`);
    }
  }
}
warn(
  "std::os::unix usages are inside cfg(unix)",
  unixHits.length === 0,
  unixHits.join(", "),
);
check(
  "winreg dependency gated to cfg(windows)",
  /\[target\.'cfg\(windows\)'\.dependencies\][\s\S]*winreg/.test(read("crates/ellinify-core/Cargo.toml")),
);
check(
  "winreg import gated behind cfg(windows)",
  /#\[cfg\(windows\)\]\s*\n\s*use winreg::RegKey/.test(read("crates/ellinify-core/src/detect.rs")),
);

// 6. Secret scan (source + configs)
const secretPattern = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{32,}/;
const secretFiles = [
  ...walk(join(root, "src"), /\.(ts|tsx|css|json)$/, true),
  ...walk(join(root, "website/src"), /\.(ts|astro|json)$/, true),
  ...walk(join(root, "scripts"), /\.(ts|json)$/, true),
  ...walk(join(root, "crates"), /\.(rs|toml)$/, false),
  join(root, "src-tauri/src/lib.rs"),
  join(root, "src-tauri/src/commands.rs"),
  join(root, "src-tauri/tauri.conf.json"),
  join(root, "package.json"),
  join(root, ".github/workflows/ci.yml"),
  join(root, ".github/workflows/release.yml"),
];
const secretHits = secretFiles.filter((file) => secretPattern.test(readFileSync(file, "utf8")));
check("no private keys/tokens in sources", secretHits.length === 0, secretHits.join(", "));
check(
  "release workflow uses no repository secrets",
  !read(".github/workflows/release.yml").includes("secrets."),
  "GITHUB_TOKEN only" ,
);

// 7. Frontend entry wiring
check(
  "main.tsx wraps App in AppStateProvider",
  /<AppStateProvider>\s*<App\s*\/>\s*<\/AppStateProvider>/.test(read("src/main.tsx")),
);

console.log(
  failures === 0 ? "STATIC_AUDIT: PASS" : `STATIC_AUDIT: FAIL (${failures} failure(s))`,
);
process.exit(failures === 0 ? 0 : 1);
