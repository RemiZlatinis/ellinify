import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseDocument } from "yaml";

interface WorkflowStep {
  name?: string;
  uses?: string;
  run?: string;
  shell?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface WorkflowJob {
  name?: string;
  "runs-on"?: string;
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  strategy?: { matrix?: { os?: string[] } };
  steps?: WorkflowStep[];
}

interface WorkflowDoc {
  name?: string;
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
}

interface PackageManifest {
  scripts?: Record<string, string>;
}

const ROOT = resolve(import.meta.dir, "../..");
const WORKFLOWS_DIR = join(ROOT, ".github", "workflows");
const WORKFLOW_FILES = ["ci.yml", "release.yml"] as const;

const REQUIRED_LINUX_TAURI_DEPS = [
  "libwebkit2gtk-4.1-dev",
  "libgtk-3-dev",
  "librsvg2-dev",
  "patchelf",
  "libayatana-appindicator3-dev",
  "libxdo-dev",
  "build-essential",
  "curl",
  "wget",
  "file",
];

const BUN_VERSION = "1.4.3";
const SOURCE_DATE_EPOCH = "1798416000";

function loadWorkflow(file: string): { raw: string; workflow: WorkflowDoc } {
  const raw = readFileSync(join(WORKFLOWS_DIR, file), "utf8");
  expect(raw.includes("\t")).toBe(false);
  const doc = parseDocument(raw, { uniqueKeys: true, stringKeys: true, prettyErrors: true });
  if (doc.errors.length > 0) {
    throw new Error(`${file} failed to parse: ${doc.errors.map((error) => error.message).join("; ")}`);
  }
  expect(doc.warnings).toEqual([]);
  return { raw, workflow: doc.toJS() as WorkflowDoc };
}

function jobsOf(workflow: WorkflowDoc): Record<string, WorkflowJob> {
  const jobs = workflow.jobs;
  if (!jobs || typeof jobs !== "object") {
    throw new Error("Workflow has no jobs map");
  }
  return jobs;
}

function stepsOf(job: WorkflowJob): WorkflowStep[] {
  return job.steps ?? [];
}

function runCommands(job: WorkflowJob): string[] {
  return stepsOf(job).flatMap((step) => (typeof step.run === "string" ? [step.run] : []));
}

function findStep(job: WorkflowJob, predicate: (step: WorkflowStep) => boolean, label: string): WorkflowStep {
  const step = stepsOf(job).find(predicate);
  if (!step) {
    throw new Error(`Expected step not found: ${label}`);
  }
  return step;
}

function expectBunSetup(workflow: WorkflowDoc, job: WorkflowJob, label: string): void {
  const step = findStep(job, (candidate) => candidate.uses === "oven-sh/setup-bun@v2", `${label} setup-bun`);
  const requested = step.with?.["bun-version"];
  if (requested === "${{ env.BUN_VERSION }}") {
    expect(workflow.env?.["BUN_VERSION"]).toBe(BUN_VERSION);
  } else {
    expect(requested).toBe(BUN_VERSION);
  }
}

function expectCheckout(job: WorkflowJob, label: string): void {
  findStep(job, (candidate) => /^actions\/checkout@v[45]$/.test(candidate.uses ?? ""), `${label} checkout`);
}

const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as PackageManifest;
const packageScripts = packageJson.scripts ?? {};

describe("workflow YAML hygiene", () => {
  test("both workflows parse with no tabs, warnings, or duplicate keys", () => {
    for (const file of WORKFLOW_FILES) {
      const raw = readFileSync(join(WORKFLOWS_DIR, file), "utf8");
      expect(raw.includes("\t")).toBe(false);

      const doc = parseDocument(raw, { uniqueKeys: true, stringKeys: true, prettyErrors: true });
      expect(doc.errors).toEqual([]);
      expect(doc.warnings).toEqual([]);

      const jobsNode = doc.get("jobs", true) as { items?: Array<{ key?: { value?: unknown } }> } | undefined;
      const jobIds = (jobsNode?.items ?? []).map((pair) => String(pair.key?.value ?? ""));
      expect(jobIds.length).toBeGreaterThan(0);
      expect(new Set(jobIds).size).toBe(jobIds.length);

      const { workflow } = loadWorkflow(file);
      expect(typeof workflow.name).toBe("string");
      expect((workflow.name ?? "").length).toBeGreaterThan(0);
    }
  });

  test("all bun run commands reference real root package.json scripts", () => {
    const usedScripts = new Set<string>();
    for (const file of WORKFLOW_FILES) {
      const { workflow } = loadWorkflow(file);
      for (const job of Object.values(jobsOf(workflow))) {
        for (const command of runCommands(job)) {
          for (const match of command.matchAll(/\bbun run ([a-zA-Z0-9:_-]+)/g)) {
            usedScripts.add(match[1] ?? "");
          }
        }
      }
    }

    const expectedScripts = [
      "build:web",
      "catalog:build",
      "catalog:validate",
      "payloads:fetch",
      "payloads:verify",
      "site:build",
      "site:test",
      "tauri",
      "test:scripts",
      "test:ui",
      "typecheck",
    ];
    for (const script of expectedScripts) {
      expect(usedScripts.has(script)).toBe(true);
    }
    for (const script of usedScripts) {
      expect(typeof packageScripts[script]).toBe("string");
      expect((packageScripts[script] ?? "").trim().length).toBeGreaterThan(0);
    }
  });

  test("inline bash scripts in workflows have valid shell syntax", () => {
    for (const file of WORKFLOW_FILES) {
      const { workflow } = loadWorkflow(file);
      for (const [jobId, job] of Object.entries(jobsOf(workflow))) {
        for (const [index, step] of stepsOf(job).entries()) {
          if (typeof step.run !== "string") continue;
          const isBash = step.shell === "bash";
          const multiline = step.run.includes("\n");
          if (!isBash && !multiline) continue;
          if (step.shell && step.shell !== "bash") continue;
          const result = Bun.spawnSync(["bash", "-n", "-c", step.run], { stdout: "pipe", stderr: "pipe" });
          if (result.exitCode !== 0) {
            throw new Error(
              `${file} ${jobId} step "${step.name ?? index + 1}" has invalid bash syntax: ${result.stderr.toString()}`,
            );
          }
        }
      }
    }
  });
});

describe("ci.yml", () => {
  const { workflow } = loadWorkflow("ci.yml");
  const jobs = jobsOf(workflow);

  test("triggers on main pushes, pull requests, and manual dispatch with read-only permissions", () => {
    const on = workflow.on ?? {};
    expect(Object.keys(on)).toEqual(expect.arrayContaining(["push", "pull_request", "workflow_dispatch"]));
    const push = on["push"] as { branches?: string[] } | null;
    expect(push?.branches).toContain("main");
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(JSON.stringify(workflow.permissions)).not.toContain("write");
  });

  test("defines exactly the web, catalog, rust, tauri, windows-smoke, and site jobs", () => {
    expect(Object.keys(jobs).sort()).toEqual([
      "catalog",
      "rust",
      "site",
      "tauri",
      "web",
      "windows-smoke",
    ]);
    for (const jobId of Object.keys(jobs)) {
      expect(jobs[jobId]?.["runs-on"]).toBeDefined();
      expect(stepsOf(jobs[jobId]!)).not.toHaveLength(0);
      expectCheckout(jobs[jobId]!, `ci/${jobId}`);
    }
  });

  test("web job runs the root web checks in order", () => {
    const job = jobs.web!;
    expect(job["runs-on"]).toBe("ubuntu-latest");
    expectBunSetup(workflow, job, "ci/web");
    const runs = runCommands(job);
    expect(runs).toEqual([
      "bun install --frozen-lockfile",
      "bun run payloads:fetch",
      "bun run typecheck",
      "bun run test:ui",
      "bun run test:scripts",
      "bun run build:web",
    ]);
    expect(runs.indexOf("bun run payloads:fetch")).toBeLessThan(runs.indexOf("bun run typecheck"));
  });

  test("catalog job verifies payloads, validates/builds catalog, and checks outputs", () => {
    const job = jobs.catalog!;
    expect(job["runs-on"]).toBe("ubuntu-latest");
    expectBunSetup(workflow, job, "ci/catalog");
    const runs = runCommands(job);
    expect(runs).toContain("bun install --frozen-lockfile");
    expect(runs).toContain("bun run payloads:fetch");
    expect(runs).toContain("bun run payloads:verify");
    const fetchIndex = runs.indexOf("bun run payloads:fetch");
    expect(fetchIndex).toBeLessThan(runs.indexOf("bun run payloads:verify"));
    expect(runs).toContain("bun run catalog:validate");
    const catalogBuildCommand = `SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH} bun run catalog:build --site-url https://ellinify.remiservices.uk`;
    expect(runs).toContain(catalogBuildCommand);
    expect(fetchIndex).toBeLessThan(runs.indexOf(catalogBuildCommand));
    const verifyStep = findStep(
      job,
      (step) => typeof step.run === "string" && step.run.includes("Catalog build outputs verified"),
      "ci/catalog output verification",
    );
    expect(verifyStep.shell).toBe("bash");
    for (const output of [
      "dist/catalog/v1/catalog.json",
      "dist/checksums.sha256",
      "dist/downloads",
      "website/public/catalog/v1/catalog.json",
      "website/public/downloads",
      "website/src/generated/catalog.json",
    ]) {
      expect(verifyStep.run).toContain(output);
    }
  });

  test("rust job runs fmt, clippy, and tests on ubuntu and windows", () => {
    const job = jobs.rust!;
    expect(job["runs-on"]).toBe("${{ matrix.os }}");
    expect(job.strategy?.matrix?.os).toEqual(["ubuntu-latest", "windows-latest"]);
    const toolchain = findStep(
      job,
      (step) => step.uses === "dtolnay/rust-toolchain@stable",
      "ci/rust toolchain",
    );
    expect(String(toolchain.with?.components ?? "")).toContain("rustfmt");
    expect(String(toolchain.with?.components ?? "")).toContain("clippy");
    const runs = runCommands(job);
    expect(runs).toContain("cargo fmt --all --check");
    expect(runs).toContain("cargo clippy --workspace --all-targets -- -D warnings");
    expect(runs).toContain("cargo test --workspace --locked");
  });

  test("tauri job installs Linux deps and checks src-tauri on ubuntu and windows", () => {
    const job = jobs.tauri!;
    expect(job["runs-on"]).toBe("${{ matrix.os }}");
    expect(job.strategy?.matrix?.os).toEqual(["ubuntu-latest", "windows-latest"]);
    expectBunSetup(workflow, job, "ci/tauri");
    findStep(job, (step) => step.uses === "dtolnay/rust-toolchain@stable", "ci/tauri rust toolchain");

    const aptStep = findStep(
      job,
      (step) => typeof step.run === "string" && step.run.includes("apt-get install"),
      "ci/tauri apt install",
    );
    expect(aptStep.if).toBe("runner.os == 'Linux'");
    expect(aptStep.shell).toBe("bash");
    expect(aptStep.run).toContain("apt-get update");
    for (const dep of REQUIRED_LINUX_TAURI_DEPS) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(new RegExp(`(^|\\s)${escaped}(\\s|\\\\|$)`, "m").test(aptStep.run ?? "")).toBe(true);
    }

    const runs = runCommands(job);
    expect(runs).toContain("bun install --frozen-lockfile");
    expect(runs).toContain("bun run build:web");
    expect(runs).toContain("cargo check --manifest-path src-tauri/Cargo.toml");
    expect(runs.indexOf("bun run build:web")).toBeLessThan(
      runs.indexOf("cargo check --manifest-path src-tauri/Cargo.toml"),
    );
  });

  test("windows-smoke job builds the NSIS installer and smoke-tests install/launch/uninstall", () => {
    const job = jobs["windows-smoke"]!;
    expect(job["runs-on"]).toBe("windows-latest");
    expectCheckout(job, "ci/windows-smoke");
    expectBunSetup(workflow, job, "ci/windows-smoke");
    findStep(job, (step) => step.uses === "dtolnay/rust-toolchain@stable", "ci/windows-smoke rust toolchain");

    const runs = runCommands(job);
    expect(runs).toContain("bun install --frozen-lockfile");
    expect(runs).toContain("bun run tauri build --bundles nsis");
    expect(runs).toContain("./scripts/ci/windows-smoke.ps1");
    expect(runs.indexOf("bun run tauri build --bundles nsis")).toBeLessThan(
      runs.indexOf("./scripts/ci/windows-smoke.ps1"),
    );
    const smokeStep = findStep(
      job,
      (step) => step.run === "./scripts/ci/windows-smoke.ps1",
      "ci/windows-smoke script step",
    );
    expect(smokeStep.shell).toBe("pwsh");

    const scriptPath = join(ROOT, "scripts", "ci", "windows-smoke.ps1");
    const script = readFileSync(scriptPath, "utf8");
    expect(script).toContain("ellinify-app.exe");
    expect(script).toContain("uninstall.exe");
    expect(script).toContain("-ArgumentList \"/S\"");
    expect(script).toContain("Start-Process");
    expect(script).toContain("Get-AuthenticodeSignature");
    expect(script).toContain("RequireSigned");
  });

  test("site job builds and tests the website with a deterministic timestamp", () => {
    const job = jobs.site!;
    expect(job["runs-on"]).toBe("ubuntu-latest");
    expectBunSetup(workflow, job, "ci/site");
    const runs = runCommands(job);
    expect(runs).toEqual([
      "bun install --frozen-lockfile",
      "bun run payloads:fetch",
      `SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH} bun run site:build`,
      "bun run site:test",
    ]);
    expect(runs.indexOf("bun run payloads:fetch")).toBeLessThan(
      runs.indexOf(`SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH} bun run site:build`),
    );
  });
});

describe("release.yml", () => {
  const { workflow } = loadWorkflow("release.yml");
  const jobs = jobsOf(workflow);

  test("triggers on v* tags with least-privilege permissions", () => {
    const on = workflow.on ?? {};
    const push = on["push"] as { tags?: string[] } | null;
    expect(push?.tags).toContain("v*");
    expect(workflow.permissions).toEqual({});
    expect(jobs["build-linux"]?.permissions).toEqual({ contents: "read" });
    expect(jobs["build-windows"]?.permissions).toEqual({ contents: "read" });
    expect(jobs.release?.permissions).toEqual({ contents: "write" });
    if ("workflow_dispatch" in on) {
      expect(on["workflow_dispatch"]).toBeDefined();
    }
  });

  test("defines the Linux, Windows, and release jobs", () => {
    expect(Object.keys(jobs).sort()).toEqual(["build-linux", "build-windows", "release"]);
  });

  test("build-linux runs on ubuntu-22.04 and builds deb, rpm, and AppImage bundles", () => {
    const job = jobs["build-linux"]!;
    expect(job["runs-on"]).toBe("ubuntu-22.04");
    expectCheckout(job, "release/build-linux");
    expectBunSetup(workflow, job, "release/build-linux");
    findStep(job, (step) => step.uses === "dtolnay/rust-toolchain@stable", "release/build-linux rust toolchain");

    const aptStep = findStep(
      job,
      (step) => typeof step.run === "string" && step.run.includes("apt-get install"),
      "release/build-linux apt install",
    );
    for (const dep of REQUIRED_LINUX_TAURI_DEPS) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(new RegExp(`(^|\\s)${escaped}(\\s|\\\\|$)`, "m").test(aptStep.run ?? "")).toBe(true);
    }

    const runs = runCommands(job);
    expect(runs).toContain("bun install --frozen-lockfile");
    expect(runs).toContain("bun run tauri build");

    const collectStep = findStep(
      job,
      (step) => typeof step.run === "string" && step.run.includes("release-assets"),
      "release/build-linux collect step",
    );
    expect(collectStep.run).toContain("src-tauri/target/release/bundle/deb/*.deb");
    expect(collectStep.run).toContain("src-tauri/target/release/bundle/rpm/*.rpm");
    expect(collectStep.run).toContain("src-tauri/target/release/bundle/appimage/*.AppImage");

    const uploadStep = findStep(
      job,
      (step) => step.uses === "actions/upload-artifact@v4",
      "release/build-linux upload artifact",
    );
    expect(uploadStep.with?.path).toBe("release-assets/*");
    expect(uploadStep.with?.["if-no-files-found"]).toBe("error");
    expect(typeof uploadStep.with?.name).toBe("string");
  });

  test("build-windows runs on windows-latest and builds the NSIS installer", () => {
    const job = jobs["build-windows"]!;
    expect(job["runs-on"]).toBe("windows-latest");
    expectCheckout(job, "release/build-windows");
    expectBunSetup(workflow, job, "release/build-windows");
    findStep(job, (step) => step.uses === "dtolnay/rust-toolchain@stable", "release/build-windows rust toolchain");

    const runs = runCommands(job);
    expect(runs).toContain("bun install --frozen-lockfile");
    expect(runs).toContain("bun run tauri build");
    expect(runs).toContain("./scripts/ci/windows-smoke.ps1");
    expect(runs.indexOf("bun run tauri build")).toBeLessThan(
      runs.indexOf("./scripts/ci/windows-smoke.ps1"),
    );
    const smokeStep = findStep(
      job,
      (step) => step.run === "./scripts/ci/windows-smoke.ps1",
      "release/build-windows smoke step",
    );
    expect(smokeStep.shell).toBe("pwsh");

    const collectStep = findStep(
      job,
      (step) => typeof step.run === "string" && step.run.includes("release-assets"),
      "release/build-windows collect step",
    );
    expect(collectStep.shell).toBe("bash");
    expect(collectStep.run).toContain("src-tauri/target/release/bundle/nsis/*.exe");

    const uploadStep = findStep(
      job,
      (step) => step.uses === "actions/upload-artifact@v4",
      "release/build-windows upload artifact",
    );
    expect(uploadStep.with?.path).toBe("release-assets/*");
    expect(uploadStep.with?.["if-no-files-found"]).toBe("error");
    expect(typeof uploadStep.with?.name).toBe("string");
  });

  test("release job downloads artifacts, generates SHA256SUMS.txt, and creates a draft release", () => {
    const job = jobs.release!;
    expect(job["runs-on"]).toBe("ubuntu-latest");
    const needs = Array.isArray(job.needs) ? job.needs : [job.needs];
    expect(needs).toEqual(expect.arrayContaining(["build-linux", "build-windows"]));

    const downloads = stepsOf(job).filter((step) => step.uses === "actions/download-artifact@v4");
    expect(downloads.length).toBe(2);
    const downloadedNames = downloads.map((step) => step.with?.name);
    const uploadNames = ["build-linux", "build-windows"].map((jobId) =>
      findStep(
        jobs[jobId]!,
        (step) => step.uses === "actions/upload-artifact@v4",
        `release/${jobId} upload artifact`,
      ).with?.name,
    );
    expect(downloadedNames.sort()).toEqual(uploadNames.sort());

    const runs = runCommands(job);
    const checksumRun = runs.find((command) => command.includes("sha256sum"));
    expect(checksumRun).toBeDefined();
    expect(checksumRun).toContain("SHA256SUMS.txt");

    const releaseRun = runs.find((command) => command.includes("gh release create"));
    expect(releaseRun).toBeDefined();
    expect(releaseRun).toContain('gh release create "${GITHUB_REF_NAME}"');
    expect(releaseRun).toContain("--draft");
    expect(releaseRun).toContain("--title");
    expect(releaseRun).toContain("--notes-file release-notes.md");
    expect(releaseRun).toContain('gh release upload "${GITHUB_REF_NAME}"');
    expect(releaseRun).toContain("SHA256SUMS.txt");
    expect(releaseRun?.toLowerCase()).toContain("unsigned");

    const draftStep = findStep(
      job,
      (step) => typeof step.run === "string" && step.run.includes("gh release create"),
      "release/create draft step",
    );
    expect(String(draftStep.env?.GH_TOKEN ?? "")).toMatch(/\$\{\{\s*(github\.token|secrets\.GITHUB_TOKEN)\s*\}\}/);
  });
});
