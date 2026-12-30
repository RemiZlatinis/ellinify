import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  auditCapabilities,
  auditCsp,
  auditTauriIpc,
  findBrowserNetworkCalls,
  findExternalAssets,
  findHardcodedCopyRisks,
  findInsecureExternalUrls,
  findInjectionSinks,
  findSecrets,
  findTelemetryReferences,
  parseRustCommands,
  type SourceFile,
} from "./static_audit.ts";

const ROOT = resolve(import.meta.dir, "../..");
const sourceFile = (path: string, content: string): SourceFile => ({ path, content });
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

const productionCsp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: asset: http://asset.localhost; font-src 'self' data:; " +
  "connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'";
const developmentCsp =
  "default-src 'self' http://localhost:1420; script-src 'self' 'unsafe-inline' http://localhost:1420; " +
  "style-src 'self' 'unsafe-inline' http://localhost:1420; img-src 'self' data: http://localhost:1420; " +
  "font-src 'self' data: http://localhost:1420; connect-src 'self' ipc: http://ipc.localhost " +
  "ws://localhost:1420 http://localhost:1420";

describe("static audit refinements", () => {
  test("Rust command parser skips Tauri-injected handles and keeps nested types intact", () => {
    expect(
      parseRustCommands(`
        #[tauri::command(rename_all = "camelCase")]
        pub async fn set_manual_game_dir(
            service: State<'_, Arc<AppService>>,
            game_id: String,
            path: Option<String>,
        ) -> Result<(), Error> {}

        #[tauri::command]
        pub async fn restart_as_admin(app: AppHandle) -> Result<(), Error> {}
      `),
    ).toEqual([
      { name: "set_manual_game_dir", args: ["game_id", "path"], camelCase: true },
      { name: "restart_as_admin", args: [], camelCase: false },
    ]);
  });

  test("current Rust commands, invoke handler, API, and TypeScript contracts agree", () => {
    const checks = auditTauriIpc({
      commandsRs: read("src-tauri/src/commands.rs"),
      libRs: read("src-tauri/src/lib.rs"),
      contractsTs: read("src/lib/contracts.ts"),
      apiTs: read("src/lib/api.ts"),
    });
    expect(checks.filter((item) => item.status !== "PASS")).toEqual([]);
  });

  test("Tauri IPC audit catches a stale handler and a missing install style arg", () => {
    const input = {
      commandsRs: read("src-tauri/src/commands.rs"),
      libRs: read("src-tauri/src/lib.rs"),
      contractsTs: read("src/lib/contracts.ts"),
      apiTs: read("src/lib/api.ts"),
    };
    const missingHandler = auditTauriIpc({
      ...input,
      libRs: input.libRs.replace("commands::restart_as_admin,", ""),
    });
    expect(
      missingHandler.find((item) => item.name.includes("invoke_handler"))?.status,
    ).toBe("FAIL");

    const staleSignature = auditTauriIpc({
      ...input,
      commandsRs: input.commandsRs.replace("    style: Option<String>,\n", ""),
    });
    expect(
      staleSignature.find((item) => item.name.includes("arguments match"))?.status,
    ).toBe("FAIL");
  });

  test("capability scope matches app windows and only grants the allowed permissions", () => {
    const capability = {
      windows: ["main"],
      permissions: ["core:default", "dialog:allow-open"],
    };
    const config = { app: { windows: [{ label: "main" }] } };
    const plugins = "tauri_plugin_dialog::init(); tauri_plugin_opener::init();";
    expect(auditCapabilities(capability, config, plugins).filter((item) => item.status !== "PASS")).toEqual([]);

    const invalid = auditCapabilities(
      { ...capability, windows: ["other"], permissions: ["fs:default"] },
      config,
      plugins,
    );
    expect(invalid.filter((item) => item.status === "FAIL").map((item) => item.name)).toEqual([
      "capability windows match configured Tauri windows",
      "capability permissions use the minimal allowlist",
    ]);
  });

  test("CSP accepts Tauri production sources and loopback-only development sources", () => {
    expect(auditCsp(productionCsp, "production")).toEqual([]);
    expect(auditCsp(developmentCsp, "development")).toEqual([]);
  });

  test("CSP rejects unsafe evaluation, wildcards, and remote hosts", () => {
    const unsafe = productionCsp
      .replace("script-src 'self'", "script-src 'self' 'unsafe-eval' https://evil.example")
      .replace("img-src 'self'", "img-src 'self' *");
    const failures = auditCsp(unsafe, "production").join(";");
    expect(failures).toContain("unsafe-eval");
    expect(failures).toContain("remote CSP source evil.example");
    expect(failures).toContain("wildcard source");
  });

  test("injection scan reports executable sinks but ignores comments and strings", () => {
    const safe = sourceFile(
      "src/safe.ts",
      `// node.innerHTML = untrusted;
       const note = "document.write(value)";
       const example = "link.href = 'javascript:alert(1)'";
       const template = \`new Function("x")\`;`,
    );
    expect(findInjectionSinks([safe])).toEqual([]);

    const unsafe = sourceFile(
      "src/unsafe.ts",
      `node.innerHTML = untrusted;
       root.insertAdjacentHTML("beforeend", html);
       frame["srcdoc"] = markup;
       link.href = "javascript:alert(1)";`,
    );
    expect(findInjectionSinks([unsafe])).toHaveLength(4);
  });

  test("external asset scan rejects remote resources, not ordinary external links", () => {
    const html = sourceFile(
      "website/src/page.astro",
      `<a href="https://github.com/acme/project">Source</a>
       <script src="https://cdn.example/app.js"></script>
       <link rel="stylesheet" href="//cdn.example/site.css">
       <style>
         .hero { background: url(https://cdn.example/hero.svg); }
         @import "https://cdn.example/theme.css";
       </style>
       <style>.icon { background: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'>"); }</style>`,
    );
    const findings = findExternalAssets([
      html,
      sourceFile("src/external.ts", `import("https://cdn.example/module.js");`),
    ]);
    expect(findings).toHaveLength(5);
    expect(findings.join(" ")).toContain("cdn.example");
    expect(findings.join(" ")).not.toContain("github.com");
  });

  test("external URL scanners ignore commented-out markup but catch remote CSS URLs", () => {
    const commented = sourceFile(
      "website/src/commented.astro",
      `<!-- <script src="http://bad.example/old.js"></script> -->`,
    );
    expect(findExternalAssets([commented])).toEqual([]);
    expect(findInsecureExternalUrls([commented])).toEqual([]);

    const css = sourceFile("src/styles.css", ".hero { background: url(http://bad.example/a.png); }");
    expect(findExternalAssets([css])).toHaveLength(1);
    expect(findInsecureExternalUrls([css])).toEqual([
      "src/styles.css:1 insecure external URL (bad.example)",
    ]);
  });

  test("external HTTP URLs must be secure except for loopback and XML namespaces", () => {
    const source = sourceFile(
      "website/src/page.astro",
      `<a href="http://unsafe.example/page">Unsafe</a>
       <a href="https://safe.example/page">Safe</a>
       <svg xmlns="http://www.w3.org/2000/svg"></svg>
       <script src="http://localhost:1420/@vite/client"></script>`,
    );
    expect(findInsecureExternalUrls([source])).toEqual([
      "website/src/page.astro:1 insecure external URL (unsafe.example)",
    ]);
  });

  test("browser-side network scan catches direct requests", () => {
    const source = sourceFile(
      "src/app.ts",
      `// fetch("/ignored");
       const result = fetch("https://example.test/data");
       const socket = new WebSocket("wss://example.test");`,
    );
    expect(findBrowserNetworkCalls([source])).toHaveLength(2);
  });

  test("telemetry scan catches SDKs and beacons without matching path segments", () => {
    const safe = sourceFile("crates/core.rs", `for segment in path.split('/') {}`);
    expect(findTelemetryReferences([safe])).toEqual([]);

    const unsafe = sourceFile(
      "src/app.ts",
      `import * as Sentry from "@sentry/react";
       navigator.sendBeacon("/collect", payload);`,
    );
    expect(findTelemetryReferences([unsafe])).toHaveLength(2);
  });

  test("secret scan catches common credentials and does not print their values", () => {
    const token = `ghp_${"A".repeat(36)}`;
    const findings = findSecrets([
      sourceFile("src/config.ts", `const token = "${token}";`),
      sourceFile("src/key.pem", `-----${"BEGIN PRIVATE KEY"}-----`),
    ]);
    expect(findings).toHaveLength(2);
    expect(findings.join(" ")).toContain("GitHub token");
    expect(findings.join(" ")).toContain("private key");
    expect(findings.join(" ")).not.toContain(token);
  });

  test("copy scan flags JSX literals but allows copy references", () => {
    const source = sourceFile(
      "src/View.tsx",
      `<button>Save</button>
       <p>{copy.message}</p>
       <label aria-label="Close panel"></label>
       <button>{"Retry"}</button>`,
    );
    expect(findHardcodedCopyRisks([source])).toHaveLength(3);
  });

  test("scanner findings are sorted for stable output", () => {
    const files = [
      sourceFile("src/z.ts", "element.innerHTML = value;"),
      sourceFile("src/a.ts", "element.outerHTML = value;"),
    ];
    expect(findInjectionSinks(files)).toEqual([
      "src/a.ts:1 HTML property assignment",
      "src/z.ts:1 HTML property assignment",
    ]);
  });
});
