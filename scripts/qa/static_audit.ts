#!/usr/bin/env bun
// A28 static audit: product security boundaries and Tauri wiring.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const EXPECTED_COMMAND_ARGS: Record<string, string[]> = {
  get_app_state: ["refreshCatalog", "refreshDetection"],
  refresh_catalog: [],
  refresh_detection: [],
  set_manual_game_dir: ["gameId", "path"],
  clear_manual_game_dir: ["gameId"],
  install_mod: ["gameId", "mode", "style"],
  restore_mod: ["gameId"],
  check_mod: ["gameId"],
  open_known_path: ["kind", "gameId"],
  restart_as_admin: [],
};
const EXPECTED_CAPABILITY_PERMISSIONS = ["core:default", "dialog:allow-open"];

export interface SourceFile {
  path: string;
  content: string;
}

export interface AuditCheck {
  name: string;
  status: "PASS" | "WARN" | "FAIL";
  detail?: string;
}

export interface RustCommand {
  name: string;
  args: string[];
  camelCase: boolean;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sorted(values: readonly string[]): string[] {
  return [...values].sort(compareText);
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
}

function showList(values: readonly string[]): string {
  return `[${sorted(values).join(", ")}]`;
}

function lineAt(source: string, index: number): number {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) {
    if (source[cursor] === "\n") line += 1;
  }
  return line;
}

function hit(file: SourceFile, index: number, label: string): string {
  return `${file.path}:${lineAt(file.content, index)} ${label}`;
}

function check(
  name: string,
  ok: boolean,
  detail = "",
  failureStatus: "WARN" | "FAIL" = "FAIL",
): AuditCheck {
  return {
    name,
    status: ok ? "PASS" : failureStatus,
    ...(detail ? { detail } : {}),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readText(root: string, path: string): string {
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return "";
  }
}

function parseJson(text: string): { ok: boolean; value: unknown } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, value: null };
  }
}

function collectFiles(root: string, directory: string, extensions: RegExp): SourceFile[] {
  const absoluteDirectory = join(root, directory);
  if (!existsSync(absoluteDirectory)) return [];

  const ignoredDirectories = new Set([
    ".git",
    ".astro",
    "dist",
    "node_modules",
    "target",
    "test",
    "tests",
  ]);
  const absolutePaths: string[] = [];

  function visit(current: string): void {
    const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      compareText(a.name, b.name),
    );
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) visit(path);
      } else if (entry.isFile() && extensions.test(entry.name) && !/\.test\./.test(entry.name)) {
        absolutePaths.push(path);
      }
    }
  }

  visit(absoluteDirectory);
  return absolutePaths
    .sort(compareText)
    .map((path) => ({
      path: relative(root, path).split(sep).join("/"),
      content: readFileSync(path, "utf8"),
    }));
}

function uniqueFiles(files: readonly SourceFile[]): SourceFile[] {
  const byPath = new Map<string, SourceFile>();
  for (const file of files) byPath.set(file.path, file);
  return [...byPath.values()].sort((a, b) => compareText(a.path, b.path));
}

function maskJavaScript(source: string, maskStrings: boolean): string {
  const output = source.split("");
  let state: "code" | "single" | "double" | "template" | "line" | "block" = "code";
  let escaped = false;

  const mask = (index: number) => {
    if (output[index] !== "\n" && output[index] !== "\r") output[index] = " ";
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    const next = source[index + 1];

    if (state === "line") {
      if (char === "\n" || char === "\r") state = "code";
      else mask(index);
      continue;
    }
    if (state === "block") {
      mask(index);
      if (char === "*" && next === "/") {
        mask(index + 1);
        index += 1;
        state = "code";
      }
      continue;
    }
    if (state === "single" || state === "double" || state === "template") {
      if (maskStrings) mask(index);
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (
        (state === "single" && char === "'") ||
        (state === "double" && char === '"') ||
        (state === "template" && char === "`")
      ) {
        state = "code";
      }
      continue;
    }

    if (char === "/" && next === "/") {
      mask(index);
      mask(index + 1);
      index += 1;
      state = "line";
    } else if (char === "/" && next === "*") {
      mask(index);
      mask(index + 1);
      index += 1;
      state = "block";
    } else if (char === "'") {
      if (maskStrings) mask(index);
      state = "single";
    } else if (char === '"') {
      if (maskStrings) mask(index);
      state = "double";
    } else if (char === "`") {
      if (maskStrings) mask(index);
      state = "template";
    }
  }
  return output.join("");
}

export function parseRustCommands(source: string): RustCommand[] {
  const commandPattern =
    /#\[tauri::command(?:\(([^)]*)\))?\]\s*pub\s+async\s+fn\s+([A-Za-z_]\w*)\s*\(([\s\S]*?)\)\s*(?:->|\{)/g;
  const commands: RustCommand[] = [];

  for (const match of source.matchAll(commandPattern)) {
    const attributes = match[1] ?? "";
    const params = match[3] ?? "";
    let angleDepth = 0;
    let start = 0;
    const pieces: string[] = [];

    for (let index = 0; index < params.length; index += 1) {
      const char = params[index]!;
      if (char === "<") angleDepth += 1;
      else if (char === ">") angleDepth = Math.max(0, angleDepth - 1);
      else if (char === "," && angleDepth === 0) {
        pieces.push(params.slice(start, index));
        start = index + 1;
      }
    }
    if (params.slice(start).trim()) pieces.push(params.slice(start));

    const args = pieces.flatMap((piece) => {
      const separator = piece.indexOf(":");
      if (separator < 0) return [];
      const name = piece.slice(0, separator).trim();
      const type = piece.slice(separator + 1).trim();
      if (!name || /\b(?:AppHandle|State|Window|WebviewWindow)\b/.test(type)) return [];
      return [name];
    });

    commands.push({
      name: match[2]!,
      args,
      camelCase: attributes.includes('rename_all = "camelCase"'),
    });
  }
  return commands;
}

function parseHandlerCommands(source: string): string[] {
  const block = source.match(/generate_handler!\s*\[([\s\S]*?)\]/)?.[1] ?? "";
  return [...block.matchAll(/\bcommands::([A-Za-z_]\w*)/g)].map((match) => match[1]!);
}

function parseContractCommandNames(source: string): string[] {
  const body = source.match(/export type CommandName\s*=\s*([\s\S]*?);/)?.[1] ?? "";
  return [...body.matchAll(/["']([a-z][a-z0-9_]*)["']/g)].map((match) => match[1]!);
}

function parseCommandArgsKeys(source: string): string[] {
  const body = source.match(/export interface CommandArgsMap\s*\{([\s\S]*?)\}/)?.[1] ?? "";
  return [...body.matchAll(/^\s*([a-z][a-z0-9_]*)\s*:/gm)].map((match) => match[1]!);
}

function parseApiCommandCalls(source: string): string[] {
  return [
    ...source.matchAll(/\bcall\s*<[^>]+>\s*\(\s*["']([a-z][a-z0-9_]*)["']/g),
  ].map((match) => match[1]!);
}

function toSnake(camel: string): string {
  return camel.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function auditTauriIpc(input: {
  commandsRs: string;
  libRs: string;
  contractsTs: string;
  apiTs: string;
}): AuditCheck[] {
  const expectedNames = Object.keys(EXPECTED_COMMAND_ARGS);
  const commands = parseRustCommands(input.commandsRs);
  const rustNames = commands.map((command) => command.name);
  const handlerNames = parseHandlerCommands(input.libRs);
  const contractNames = parseContractCommandNames(input.contractsTs);
  const argMapNames = parseCommandArgsKeys(input.contractsTs);
  const apiNames = parseApiCommandCalls(input.apiTs);
  const argMismatches = commands.flatMap((command) => {
    const expected = (EXPECTED_COMMAND_ARGS[command.name] ?? []).map(toSnake);
    return sameList(expected, command.args)
      ? []
      : [`${command.name}: rust=${showList(command.args)} expected=${showList(expected)}`];
  });
  const commandsWithUserArgs = commands.filter((command) => command.args.length > 0);
  const requiredApiArgs = [...new Set(Object.values(EXPECTED_COMMAND_ARGS).flat())];
  const missingApiArgs = requiredApiArgs.filter((arg) => !new RegExp(`\\b${arg}\\b`).test(input.apiTs));
  const annotationProblems = commandsWithUserArgs
    .filter((command) => !command.camelCase)
    .map((command) => command.name);

  const checks: AuditCheck[] = [
    check(
      "Rust Tauri command functions match the contract",
      sameList(expectedNames, rustNames),
      `found ${showList(rustNames)}; expected ${showList(expectedNames)}`,
    ),
    check(
      "invoke_handler registers all 10 commands exactly once",
      sameList(expectedNames, handlerNames),
      `found ${showList(handlerNames)}; expected ${showList(expectedNames)}`,
    ),
    check(
      "CommandName union matches the command contract",
      sameList(expectedNames, contractNames),
      `found ${showList(contractNames)}`,
    ),
    check(
      "CommandArgsMap keys match the command contract",
      sameList(expectedNames, argMapNames),
      `found ${showList(argMapNames)}`,
    ),
    check(
      "api.ts invokes every Tauri command exactly once",
      sameList(expectedNames, apiNames),
      `found ${showList(apiNames)}`,
    ),
    check(
      "Rust command arguments match the expected names",
      argMismatches.length === 0,
      argMismatches.join("; "),
    ),
    check(
      "argument-bearing Tauri commands use camelCase serialization",
      annotationProblems.length === 0,
      showList(annotationProblems),
    ),
  ];

  for (const [name, camelArgs] of Object.entries(EXPECTED_COMMAND_ARGS)) {
    const command = commands.find((candidate) => candidate.name === name);
    const expectedRust = camelArgs.map(toSnake);
    const actualRust = command?.args ?? [];
    checks.push(
      check(
        `command ${name} args`,
        sameList(expectedRust, actualRust),
        `rust=${showList(actualRust)} expected=${showList(expectedRust)}`,
      ),
      check(`contract CommandName includes ${name}`, contractNames.includes(name)),
      check(`api.ts references ${name}`, apiNames.includes(name)),
    );
  }
  for (const arg of requiredApiArgs) {
    checks.push(
      check(
        `api.ts sends camelCase arg ${arg}`,
        new RegExp(`\\b${arg}\\b`).test(input.apiTs),
      ),
    );
  }
  checks.push(
    check(
      "api.ts references every contract argument",
      missingApiArgs.length === 0,
      `missing ${showList(missingApiArgs)}`,
    ),
  );
  return checks;
}

export function auditCapabilities(
  capability: unknown,
  config: unknown,
  libRs: string,
): AuditCheck[] {
  const capabilityRecord = asRecord(capability);
  const configRecord = asRecord(config);
  const app = asRecord(configRecord?.app);
  const capabilityWindows = Array.isArray(capabilityRecord?.windows)
    ? capabilityRecord.windows.filter((value): value is string => typeof value === "string")
    : [];
  const appWindows = Array.isArray(app?.windows) ? app.windows : [];
  const appLabels = appWindows.flatMap((value) => {
    const label = asRecord(value)?.label;
    return typeof label === "string" ? [label] : [];
  });
  const permissions = Array.isArray(capabilityRecord?.permissions)
    ? capabilityRecord.permissions.filter((value): value is string => typeof value === "string")
    : [];
  const dialogPermission = permissions.includes("dialog:allow-open");

  return [
    check(
      "capability windows match configured Tauri windows",
      appLabels.length > 0 && sameList(capabilityWindows, appLabels),
      `capability=${showList(capabilityWindows)} app=${showList(appLabels)}`,
    ),
    check(
      "capability permissions use the minimal allowlist",
      sameList(permissions, EXPECTED_CAPABILITY_PERMISSIONS),
      showList(permissions),
    ),
    check(
      "dialog permission matches registered plugin",
      !dialogPermission || libRs.includes("tauri_plugin_dialog::init()"),
      "dialog:allow-open",
    ),
    check(
      "used Tauri dialog and opener plugins are registered",
      libRs.includes("tauri_plugin_dialog::init()") &&
        libRs.includes("tauri_plugin_opener::init()"),
    ),
  ];
}

export type CspMode = "production" | "development";

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".localhost") ||
    /^127(?:\.\d{1,3}){3}$/.test(host)
  );
}

export function auditCsp(csp: string, mode: CspMode): string[] {
  const failures: string[] = [];
  const directives = new Map<string, string[]>();
  if (!csp.trim()) return ["CSP is empty"];

  for (const part of csp.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const name = tokens[0]!.toLowerCase();
    if (directives.has(name)) failures.push(`duplicate ${name} directive`);
    else directives.set(name, tokens.slice(1).map((token) => token.toLowerCase()));
  }

  const sources = (name: string) => directives.get(name) ?? [];
  const requireSource = (name: string, source: string) => {
    if (!sources(name).includes(source)) failures.push(`${name} must include ${source}`);
  };
  requireSource("default-src", "'self'");
  requireSource("script-src", "'self'");
  requireSource("connect-src", "ipc:");
  requireSource("connect-src", "http://ipc.localhost");
  if (mode === "production") {
    requireSource("object-src", "'none'");
    requireSource("base-uri", "'self'");
    if (!sameList(sources("script-src"), ["'self'"])) {
      failures.push("production script-src must be only 'self'");
    }
  }

  const allowedSchemes: Record<string, string[]> = {
    "img-src": ["data:", "asset:"],
    "font-src": ["data:"],
    "connect-src": ["ipc:"],
  };
  for (const [directive, values] of directives) {
    for (const source of values) {
      if (source === "'self'" || source === "'none'") continue;
      if (source === "'unsafe-inline'") {
        const allowed = directive === "style-src" || (mode === "development" && directive === "script-src");
        if (!allowed) failures.push(`unsafe-inline is not allowed in ${directive}`);
        continue;
      }
      if (source === "'unsafe-eval'") {
        failures.push(`unsafe-eval is not allowed in ${directive}`);
        continue;
      }
      if (source.includes("*")) {
        failures.push(`wildcard source is not allowed in ${directive}`);
        continue;
      }
      if (/^(?:https?|wss?):\/\//.test(source)) {
        try {
          const url = new URL(source);
          const host = url.hostname.toLowerCase();
          const tauriInternal = host === "ipc.localhost" || host === "asset.localhost";
          const allowed = mode === "production" ? tauriInternal : isLoopbackHost(host);
          if (!allowed) failures.push(`remote CSP source ${host} is not allowed in ${directive}`);
        } catch {
          failures.push(`invalid URL source in ${directive}`);
        }
        continue;
      }
      if (/^(?:https?|wss?):$/.test(source)) {
        failures.push(`broad network scheme is not allowed in ${directive}`);
        continue;
      }
      if (/^(?:data:|asset:|ipc:)$/.test(source)) {
        if (!(allowedSchemes[directive] ?? []).includes(source)) {
          failures.push(`${source} is not allowed in ${directive}`);
        }
        continue;
      }
      if (source.startsWith("'")) {
        failures.push(`unsupported CSP keyword in ${directive}`);
        continue;
      }
      failures.push(`unrecognized CSP source in ${directive}`);
    }
  }
  return [...new Set(failures)];
}

export function findInjectionSinks(files: readonly SourceFile[]): string[] {
  const patterns: Array<[RegExp, string]> = [
    [/\bdangerouslySetInnerHTML\b/g, "dangerouslySetInnerHTML"],
    [/\b(?:innerHTML|outerHTML)\s*\+?=(?!=)/g, "HTML property assignment"],
    [/\b(?:insertAdjacentHTML|createContextualFragment)\s*\(/g, "HTML parser sink"],
    [/\bdocument\s*\.\s*writeln?\s*\(/g, "document.write"],
    [/\beval\s*\(/g, "eval"],
    [/\bnew\s+Function\s*\(/g, "new Function"],
    [/\b(?:setTimeout|setInterval)\s*\(\s*["'`]/g, "string timer"],
    [/\bsrcDoc\s*=/gi, "iframe srcdoc"],
  ];
  const findings: string[] = [];

  for (const file of files) {
    const source = file.content.replace(/<!--[\s\S]*?-->/g, " ");
    const code = maskJavaScript(source, true);
    for (const [pattern, label] of patterns) {
      for (const match of code.matchAll(pattern)) findings.push(hit(file, match.index!, label));
    }
    const computedHtmlPrefix = /\[/g;
    for (const match of code.matchAll(computedHtmlPrefix)) {
      const remainder = source.slice(match.index!);
      if (/^\[\s*(["'`])(?:innerHTML|outerHTML|srcdoc)\1\s*\]\s*\+?=/i.test(remainder)) {
        findings.push(hit(file, match.index!, "computed HTML property assignment"));
      }
    }

    const setterPrefix = /\.setAttribute\s*\(/g;
    for (const match of code.matchAll(setterPrefix)) {
      const remainder = source.slice(match.index! + match[0].length);
      if (/^\s*(["'`])srcdoc\1\s*,/i.test(remainder)) {
        findings.push(hit(file, match.index!, "iframe srcdoc"));
      }
    }

    const urlAssignment = /\b(?:href|src|action)\s*=/gi;
    for (const match of code.matchAll(urlAssignment)) {
      const remainder = source.slice(match.index! + match[0].length);
      if (/^\s*(["'`])\s*(?:javascript:|data:text\/html)/i.test(remainder)) {
        findings.push(hit(file, match.index!, "executable URL attribute"));
      }
    }

    const urlFunction = /\burl\(/gi;
    for (const match of code.matchAll(urlFunction)) {
      const remainder = source.slice(match.index! + match[0].length);
      if (/^\s*(?:["'`]\s*)?(?:javascript:|data:text\/html)/i.test(remainder)) {
        findings.push(hit(file, match.index!, "executable CSS URL"));
      }
    }
  }
  return sorted([...new Set(findings)]);
}

export function findBrowserNetworkCalls(files: readonly SourceFile[]): string[] {
  const patterns: Array<[RegExp, string]> = [
    [/\bfetch\s*\(/g, "fetch"],
    [/\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource)\s*\(/g, "browser network client"],
    [/\b(?:window|navigator|globalThis)\s*\.\s*sendBeacon\s*\(/g, "sendBeacon"],
  ];
  const findings: string[] = [];
  for (const file of files) {
    const code = maskJavaScript(file.content, true);
    for (const [pattern, label] of patterns) {
      for (const match of code.matchAll(pattern)) findings.push(hit(file, match.index!, label));
    }
  }
  return sorted([...new Set(findings)]);
}

function remoteUrls(value: string): string[] {
  if (/^\s*(?:data|blob):/i.test(value)) return [];
  return value.match(/(?:https?:)?\/\/[^\s,]+/gi) ?? [];
}

function hasAssetExtension(value: string): boolean {
  try {
    return /\.(?:m?js|css|woff2?|ttf|otf|svg|png|jpe?g|gif|webp|avif|ico|wasm)(?:$|[?#])/i.test(
      new URL(value.startsWith("//") ? `https:${value}` : value).pathname +
        new URL(value.startsWith("//") ? `https:${value}` : value).search,
    );
  } catch {
    return false;
  }
}

export function findExternalAssets(files: readonly SourceFile[]): string[] {
  const findings: string[] = [];
  const record = (file: SourceFile, source: string, label: string, offset: number) => {
    for (const url of remoteUrls(source)) findings.push(hit(file, offset, `${label} (${url})`));
  };

  for (const file of files) {
    const markupWithoutComments = file.content.replace(/<!--[\s\S]*?-->/g, " ");
    const source = maskJavaScript(markupWithoutComments, false);
    const tagPattern = /<([A-Za-z][\w:-]*)\b([^<>]*)>/g;
    for (const tag of source.matchAll(tagPattern)) {
      const tagName = tag[1]!.toLowerCase();
      const attributes = tag[2] ?? "";
      const rel = attributes.match(/\brel\s*=\s*(["'])(.*?)\1/i)?.[2] ?? "";
      const assetLink =
        tagName === "link" &&
        /\b(?:stylesheet|preload|modulepreload|icon|manifest|preconnect|dns-prefetch)\b/i.test(rel);
      const attributePattern = /\b(src|srcset|poster|href)\s*=\s*(["'])(.*?)\2/gi;
      for (const attribute of attributes.matchAll(attributePattern)) {
        const name = attribute[1]!.toLowerCase();
        const value = attribute[3] ?? "";
        const isResource =
          name === "src" ||
          name === "srcset" ||
          name === "poster" ||
          (name === "href" && (assetLink || hasAssetExtension(value)));
        if (isResource && remoteUrls(value).length > 0) {
          record(file, value, `remote ${name}`, tag.index!);
        }
      }
    }

    const cssPatterns: Array<[RegExp, string]> = [
      [/\burl\(\s*(?:(["'])(.*?)\1|([^)'"\s]+))\s*\)/gi, "remote CSS url"],
      [/@import\s+(?:url\(\s*)?(?:(["'])(.*?)\1|([^\s);]+))/gi, "remote CSS import"],
    ];
    const cssSource = markupWithoutComments.replace(/\/\*[\s\S]*?\*\//g, " ");
    for (const [pattern, label] of cssPatterns) {
      for (const match of cssSource.matchAll(pattern)) {
        if (label === "remote CSS import" && /\burl\s*\(/i.test(match[0]!)) continue;
        const value = match[2] ?? match[3] ?? "";
        if (remoteUrls(value).length > 0) record(file, value, label, match.index!);
      }
    }

    const importPatterns = [
      /\bimport\s*\(\s*(["'])(https?:\/\/[^"']+)\1\s*\)/g,
      /\b(?:import|export)\s+[^;]*?\bfrom\s*(["'])(https?:\/\/[^"']+)\1/g,
    ];
    for (const pattern of importPatterns) {
      for (const match of source.matchAll(pattern)) {
        findings.push(hit(file, match.index!, `remote module (${match[2]})`));
      }
    }
  }
  return sorted([...new Set(findings)]);
}

function isAllowedHttpNamespace(url: URL): boolean {
  return (
    (url.hostname === "www.w3.org" && url.pathname.startsWith("/2000/svg")) ||
    (url.hostname === "www.sitemaps.org" && url.pathname.startsWith("/schemas/sitemap/"))
  );
}

export function findInsecureExternalUrls(files: readonly SourceFile[]): string[] {
  const findings: string[] = [];
  const urlPattern = /\b(?:http|ws):\/\/[^\s"'<>`\\)}\]]+/gi;
  for (const file of files) {
    const markupWithoutComments = file.content.replace(/<!--[\s\S]*?-->/g, " ");
    const source = file.path.endsWith(".css")
      ? markupWithoutComments.replace(/\/\*[\s\S]*?\*\//g, " ")
      : maskJavaScript(markupWithoutComments, false);
    for (const match of source.matchAll(urlPattern)) {
      const value = match[0]!.replace(/[.,;!?]+$/, "");
      try {
        const url = new URL(value);
        if (
          (url.protocol === "http:" || url.protocol === "ws:") &&
          !isLoopbackHost(url.hostname) &&
          !isAllowedHttpNamespace(url)
        ) {
          findings.push(hit(file, match.index!, `insecure external URL (${url.hostname})`));
        }
      } catch {
        findings.push(hit(file, match.index!, "invalid external URL"));
      }
    }
  }
  return sorted([...new Set(findings)]);
}

export function findSecrets(files: readonly SourceFile[]): string[] {
  const patterns: Array<[RegExp, string]> = [
    [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i, "private key"],
    [/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/, "GitHub token"],
    [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, "AWS key"],
    [/\bAIza[0-9A-Za-z_-]{35}\b/, "Google API key"],
    [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "Slack token"],
    [/\bsk-[A-Za-z0-9_-]{32,}\b/, "service API key"],
    [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, "JWT-like token"],
  ];
  const findings: string[] = [];
  for (const file of files) {
    for (const [pattern, label] of patterns) {
      const match = pattern.exec(file.content);
      if (match) findings.push(hit(file, match.index, label));
    }
  }
  return sorted([...new Set(findings)]);
}

export function findTelemetryReferences(files: readonly SourceFile[]): string[] {
  const patterns: Array<[RegExp, string]> = [
    [/@sentry\/|sentry\.io|\bSentry\s*\.\s*(?:init|captureException|captureMessage)/i, "Sentry"],
    [/@posthog\/|posthog-js|posthog\.(?:init|capture)|mixpanel-browser|mixpanel\.(?:init|track)|amplitude-js|@amplitude\//i, "analytics SDK"],
    [/@segment\/|analytics\.(?:load|identify|track|page)\s*\(/i, "Segment analytics"],
    [/\bplausible\s*\(|plausible\.io|hotjar|fullstory/i, "analytics SDK"],
    [/\b(?:gtag|googletagmanager|google-analytics)\b/i, "Google Analytics"],
    [/\b(?:newrelic|datadog|rollbar|bugsnag)\b/i, "error-reporting SDK"],
    [/\b(?:navigator|window)\s*\.\s*sendBeacon\s*\(|\bsendBeacon\s*\(/i, "sendBeacon"],
    [/\b(?:analytics|telemetry)\s*\.\s*(?:track|identify|page|capture|send|record)\s*\(/i, "tracking call"],
    [/google-analytics\.com\/g\/collect|plausible\.io\/api\/event|\.sentry\.io/i, "tracking endpoint"],
    [/\bsentry\s*=\s*["']|(?:^|\n)\s*sentry\s*=/im, "Sentry dependency"],
  ];
  const findings: string[] = [];
  for (const file of files) {
    const source = /\.(?:rs|toml)$/.test(file.path)
      ? file.content
      : maskJavaScript(file.content, false);
    for (const [pattern, label] of patterns) {
      const match = pattern.exec(source);
      if (match) findings.push(hit(file, match.index, label));
    }
  }
  return sorted([...new Set(findings)]);
}

export function findHardcodedCopyRisks(files: readonly SourceFile[]): string[] {
  const textTags = "button|p|span|strong|em|label|h[1-6]|a|small|li|dt|dd|legend|summary|option|title";
  const findings: string[] = [];

  for (const file of files) {
    const source = maskJavaScript(file.content, false);
    const textPattern = new RegExp(
      `<(${textTags})\\b[^>]*>([^<{}]+)<\\/\\1\\s*>`,
      "gis",
    );
    for (const match of source.matchAll(textPattern)) {
      if (/\p{L}/u.test(match[2] ?? "")) {
        findings.push(hit(file, match.index!, `literal JSX text in <${match[1]!.toLowerCase()}>`));
      }
    }

    const expressionText = />\s*\{\s*(["'])([^"'`]+)\1\s*\}\s*</g;
    for (const match of source.matchAll(expressionText)) {
      if (/\p{L}/u.test(match[2] ?? "")) {
        findings.push(hit(file, match.index!, "literal JSX expression"));
      }
    }

    const tagPattern = /<([A-Za-z][\w.]*)\b([^<>]*)>/g;
    const copyAttribute = /\b(aria-label|placeholder|title|alt)\s*=\s*(?:\{\s*)?(["'])(.*?)\2(?:\s*\})?/gis;
    for (const tag of source.matchAll(tagPattern)) {
      const attributes = tag[2] ?? "";
      for (const attr of attributes.matchAll(copyAttribute)) {
        if (/\p{L}/u.test(attr[3] ?? "")) {
          findings.push(
            hit(file, tag.index!, `literal ${attr[1]!.toLowerCase()} in <${tag[1]}>`),
          );
        }
      }
    }
  }
  return sorted([...new Set(findings)]);
}

function findUnixImportsOutsideCfg(files: readonly SourceFile[]): string[] {
  const findings: string[] = [];
  for (const file of files) {
    for (const match of file.content.matchAll(/std::os::unix/g)) {
      const before = file.content.slice(Math.max(0, match.index! - 250), match.index!);
      if (!before.includes("cfg(unix)")) {
        findings.push(hit(file, match.index!, "std::os::unix without nearby cfg(unix)"));
      }
    }
  }
  return sorted(findings);
}

function existingFiles(root: string, paths: readonly string[]): SourceFile[] {
  return paths.flatMap((path) => {
    if (!existsSync(join(root, path))) return [];
    return [{ path, content: readText(root, path) }];
  });
}

export function runStaticAudit(root = ROOT): AuditCheck[] {
  const checks: AuditCheck[] = [];
  const requiredPaths = [
    "src-tauri/src/commands.rs",
    "src-tauri/src/lib.rs",
    "src-tauri/src/events.rs",
    "src-tauri/src/main.rs",
    "src-tauri/capabilities/default.json",
    "src-tauri/tauri.conf.json",
    "src/lib/contracts.ts",
    "src/lib/api.ts",
    "index.html",
    "Cargo.toml",
    "src-tauri/Cargo.toml",
  ];
  const missing = requiredPaths.filter((path) => !existsSync(join(root, path)));
  checks.push(check("required static-audit inputs exist", missing.length === 0, showList(missing)));

  const commandsRs = readText(root, "src-tauri/src/commands.rs");
  const libRs = readText(root, "src-tauri/src/lib.rs");
  const eventsRs = readText(root, "src-tauri/src/events.rs");
  const contractsTs = readText(root, "src/lib/contracts.ts");
  const apiTs = readText(root, "src/lib/api.ts");
  checks.push(
    ...auditTauriIpc({ commandsRs, libRs, contractsTs, apiTs }),
    check(
      "install-progress event name matches frontend contract and listener",
      eventsRs.includes('"install-progress"') &&
        contractsTs.includes('INSTALL_PROGRESS_EVENT = "install-progress"') &&
        apiTs.includes("INSTALL_PROGRESS_EVENT"),
    ),
  );

  const capabilityText = readText(root, "src-tauri/capabilities/default.json");
  const configText = readText(root, "src-tauri/tauri.conf.json");
  const capabilityJson = parseJson(capabilityText);
  const configJson = parseJson(configText);
  checks.push(
    check(
      "Tauri capability and config JSON parse",
      capabilityJson.ok && configJson.ok,
      [!capabilityJson.ok && "capabilities/default.json", !configJson.ok && "tauri.conf.json"]
        .filter((value): value is string => Boolean(value))
        .join(", "),
    ),
    ...auditCapabilities(capabilityJson.value, configJson.value, libRs),
  );

  const config = asRecord(configJson.value);
  const app = asRecord(config?.app);
  const security = asRecord(app?.security);
  const build = asRecord(config?.build);
  const bundle = asRecord(config?.bundle);
  const nsis = asRecord(asRecord(bundle?.windows)?.nsis);
  const icons = Array.isArray(bundle?.icon)
    ? bundle.icon.filter((icon): icon is string => typeof icon === "string")
    : [];
  const targets = Array.isArray(bundle?.targets)
    ? bundle.targets.filter((target): target is string => typeof target === "string")
    : [];
  checks.push(
    check("production CSP is restrictive", auditCsp(String(security?.csp ?? ""), "production").length === 0,
      auditCsp(String(security?.csp ?? ""), "production").join("; ")),
    check("development CSP only permits loopback network sources",
      auditCsp(String(security?.devCsp ?? ""), "development").length === 0,
      auditCsp(String(security?.devCsp ?? ""), "development").join("; ")),
    check(
      "frontendDist exists (dist/index.html)",
      build?.frontendDist === "../dist" && existsSync(join(root, "dist/index.html")),
    ),
    check(
      "all configured bundle icons exist",
      icons.length > 0 && icons.every((icon) => existsSync(join(root, "src-tauri", icon))),
      showList(icons.filter((icon) => !existsSync(join(root, "src-tauri", icon)))),
    ),
    check(
      "bundle targets include deb/rpm/appimage/nsis",
      sameList(targets, ["deb", "rpm", "appimage", "nsis"]),
      showList(targets),
    ),
    check("NSIS installMode is currentUser", nsis?.installMode === "currentUser"),
    check(
      "Tauri crate lib name matches main.rs",
      /name\s*=\s*"ellinify_lib"/.test(readText(root, "src-tauri/Cargo.toml")) &&
        readText(root, "src-tauri/src/main.rs").includes("ellinify_lib::run()"),
    ),
    check(
      "src-tauri is excluded from root workspace",
      /exclude\s*=\s*\[[^\]]*"src-tauri"/.test(readText(root, "Cargo.toml")),
    ),
    check(
      "src-tauri has its own workspace and lockfile",
      readText(root, "src-tauri/Cargo.toml").includes("[workspace]") &&
        existsSync(join(root, "src-tauri/Cargo.lock")),
    ),
  );

  const appFiles = collectFiles(root, "src", /\.(?:ts|tsx|css|html|json)$/);
  const websiteFiles = collectFiles(root, "website/src", /\.(?:ts|tsx|astro|css|html|json)$/);
  const websitePublicFiles = collectFiles(root, "website/public", /\.(?:html|js|mjs|css|svg|xml)$/);
  const appHtmlFiles = existingFiles(root, ["index.html"]);
  const scriptFiles = collectFiles(root, "scripts", /\.(?:ts|tsx|js|mjs|json)$/).filter(
    (file) => !file.path.startsWith("scripts/qa/"),
  );
  const crateFiles = collectFiles(root, "crates", /\.(?:rs|toml)$/);
  const tauriRsFiles = collectFiles(root, "src-tauri/src", /\.rs$/);
  const browserFiles = uniqueFiles([
    ...appFiles,
    ...websiteFiles,
    ...websitePublicFiles,
    ...appHtmlFiles,
  ]);
  const productFiles = uniqueFiles([
    ...browserFiles,
    ...scriptFiles,
    ...crateFiles,
    ...tauriRsFiles,
  ]);
  const configFiles = existingFiles(root, [
    "package.json",
    "website/package.json",
    "Cargo.toml",
    "src-tauri/Cargo.toml",
    "src-tauri/tauri.conf.json",
    "src-tauri/capabilities/default.json",
    ".github/workflows/ci.yml",
    ".github/workflows/release.yml",
  ]);
  const securityFiles = uniqueFiles([...productFiles, ...configFiles]);

  const injectionHits = findInjectionSinks([...browserFiles, ...scriptFiles]);
  const networkHits = findBrowserNetworkCalls(browserFiles);
  const assetHits = findExternalAssets(browserFiles);
  const insecureUrlHits = findInsecureExternalUrls(browserFiles);
  const secretHits = findSecrets(securityFiles);
  const telemetryHits = findTelemetryReferences(securityFiles);
  const copyHits = findHardcodedCopyRisks(appFiles.filter((file) => file.path.endsWith(".tsx")));

  checks.push(
    check(
      "no DOM injection sinks in product sources",
      injectionHits.length === 0,
      injectionHits.join(", "),
    ),
    check(
      "browser UI makes no ad-hoc network requests",
      networkHits.length === 0,
      networkHits.join(", "),
    ),
    check(
      "no external assets or remote modules in product sources",
      assetHits.length === 0,
      assetHits.join(", "),
    ),
    check(
      "external HTTP URLs use HTTPS (except loopback and XML namespaces)",
      insecureUrlHits.length === 0,
      insecureUrlHits.join(", "),
    ),
    check(
      "no hardcoded copy in app JSX",
      copyHits.length === 0,
      copyHits.join(", "),
    ),
    check(
      "no credentials in sources or build config",
      secretHits.length === 0,
      secretHits.join(", "),
    ),
    check(
      "no telemetry or analytics SDKs/endpoints",
      telemetryHits.length === 0,
      telemetryHits.join(", "),
    ),
    check(
      "std::os::unix usages are inside cfg(unix)",
      findUnixImportsOutsideCfg(crateFiles).length === 0,
      findUnixImportsOutsideCfg(crateFiles).join(", "),
      "WARN",
    ),
    check(
      "winreg dependency is gated to cfg(windows)",
      /\[target\.'cfg\(windows\)'\.dependencies\][\s\S]*winreg/.test(
        readText(root, "crates/ellinify-core/Cargo.toml"),
      ),
    ),
    check(
      "winreg import is gated behind cfg(windows)",
      /#\[cfg\(windows\)\]\s*\n\s*use winreg::RegKey/.test(
        readText(root, "crates/ellinify-core/src/detect.rs"),
      ),
    ),
  );

  const releaseWorkflow = readText(root, ".github/workflows/release.yml");
  checks.push(
    check(
      "release workflow uses no repository secrets",
      !releaseWorkflow.includes("secrets."),
      "github.token only",
    ),
    check(
      "main.tsx wraps App in AppStateProvider",
      /<AppStateProvider>\s*<App\s*\/>\s*<\/AppStateProvider>/.test(
        readText(root, "src/main.tsx"),
      ),
    ),
  );
  return checks;
}

function printAudit(checks: readonly AuditCheck[]): number {
  for (const item of checks) {
    console.log(
      `${item.status} ${item.name}${item.detail ? ` — ${item.detail}` : ""}`,
    );
  }
  const failures = checks.filter((item) => item.status === "FAIL").length;
  const warnings = checks.filter((item) => item.status === "WARN").length;
  const passes = checks.length - failures - warnings;
  console.log(`STATIC_AUDIT checks: ${passes} PASS, ${warnings} WARN, ${failures} FAIL`);
  console.log(failures === 0 ? "STATIC_AUDIT: PASS" : `STATIC_AUDIT: FAIL (${failures} failure(s))`);
  return failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = printAudit(runStaticAudit());
}
