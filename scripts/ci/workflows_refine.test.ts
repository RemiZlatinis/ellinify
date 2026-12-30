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
  "continue-on-error"?: boolean;
}

interface WorkflowJob {
  name?: string;
  "runs-on"?: string;
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  strategy?: { matrix?: { os?: string[] } };
  "timeout-minutes"?: number;
  defaults?: { run?: { shell?: string } };
  steps?: WorkflowStep[];
}

interface WorkflowDoc {
  name?: string;
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: {
    group?: string;
    "cancel-in-progress"?: boolean | string;
  };
  env?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
}

interface PackageManifest {
  packageManager?: string;
}

const ROOT = resolve(import.meta.dir, "../..");
const WORKFLOWS_DIR = join(ROOT, ".github", "workflows");
const WORKFLOW_FILES = ["ci.yml", "release.yml"] as const;

function loadWorkflow(file: string): WorkflowDoc {
  const raw = readFileSync(join(WORKFLOWS_DIR, file), "utf8");
  expect(raw.includes("\t")).toBe(false);
  const doc = parseDocument(raw, { uniqueKeys: true, stringKeys: true, prettyErrors: true });
  if (doc.errors.length > 0) {
    throw new Error(`${file} failed to parse: ${doc.errors.map((error) => error.message).join("; ")}`);
  }
  expect(doc.warnings).toEqual([]);
  const workflow = doc.toJS() as WorkflowDoc;
  if (!workflow.jobs || typeof workflow.jobs !== "object") {
    throw new Error(`${file} has no jobs map`);
  }
  return workflow;
}

function stepsOf(job: WorkflowJob): WorkflowStep[] {
  return job.steps ?? [];
}

function runSteps(job: WorkflowJob): Array<{ index: number; step: WorkflowStep; run: string }> {
  return stepsOf(job)
    .map((step, index) => ({ index, step, run: step.run }))
    .filter((entry): entry is { index: number; step: WorkflowStep; run: string } => typeof entry.run === "string");
}

function effectiveShell(job: WorkflowJob, step: WorkflowStep): string | undefined {
  return step.shell ?? job.defaults?.run?.shell;
}

function findStep(job: WorkflowJob, predicate: (step: WorkflowStep) => boolean, label: string): WorkflowStep {
  const step = stepsOf(job).find(predicate);
  if (!step) {
    throw new Error(`Expected step not found: ${label}`);
  }
  return step;
}

function stepIndex(job: WorkflowJob, predicate: (step: WorkflowStep) => boolean, label: string): number {
  const index = stepsOf(job).findIndex(predicate);
  if (index < 0) {
    throw new Error(`Expected step not found: ${label}`);
  }
  return index;
}

const workflows = Object.fromEntries(
  WORKFLOW_FILES.map((file) => [file, loadWorkflow(file)]),
) as Record<(typeof WORKFLOW_FILES)[number], WorkflowDoc>;

const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as PackageManifest;
const packageBunVersion = (packageJson.packageManager ?? "").replace(/^bun@/, "");

function eachJob(fn: (file: string, jobId: string, job: WorkflowJob, workflow: WorkflowDoc) => void): void {
  for (const file of WORKFLOW_FILES) {
    const workflow = workflows[file];
    for (const [jobId, job] of Object.entries(workflow.jobs ?? {})) {
      fn(file, jobId, job, workflow);
    }
  }
}

describe("workflow hardening", () => {
  test("concurrency cancels superseded PR runs and serializes releases without cancelling", () => {
    const ci = workflows["ci.yml"].concurrency;
    expect(ci?.group).toBe("${{ github.workflow }}-${{ github.ref }}");
    expect(ci?.["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
    expect(String(ci?.["cancel-in-progress"])).not.toBe("true");

    const release = workflows["release.yml"].concurrency;
    expect(release?.group).toBe("release-${{ github.ref }}");
    expect(release?.["cancel-in-progress"]).toBe(false);
  });

  test("every job has a bounded timeout", () => {
    eachJob((file, jobId, job) => {
      const timeout = job["timeout-minutes"];
      expect(typeof timeout, `${file}/${jobId} timeout-minutes`).toBe("number");
      expect(Number.isInteger(timeout), `${file}/${jobId} timeout-minutes integer`).toBe(true);
      expect(timeout, `${file}/${jobId} timeout-minutes lower bound`).toBeGreaterThanOrEqual(5);
      expect(timeout, `${file}/${jobId} timeout-minutes upper bound`).toBeLessThanOrEqual(120);
    });
  });

  test("permissions are least-privilege in CI and release", () => {
    const ci = workflows["ci.yml"];
    expect(ci.permissions).toEqual({ contents: "read" });
    for (const [jobId, job] of Object.entries(ci.jobs ?? {})) {
      expect(JSON.stringify(job.permissions ?? {}), `ci/${jobId} permissions`).not.toContain("write");
    }

    const release = workflows["release.yml"];
    expect(release.permissions).toEqual({});
    expect(release.jobs?.["build-linux"]?.permissions).toEqual({ contents: "read" });
    expect(release.jobs?.["build-windows"]?.permissions).toEqual({ contents: "read" });
    expect(release.jobs?.release?.permissions).toEqual({ contents: "write" });
    for (const [jobId, job] of Object.entries(release.jobs ?? {})) {
      if (jobId === "release") continue;
      expect(JSON.stringify(job.permissions ?? {}), `release/${jobId} permissions`).not.toContain("write");
    }
  });

  test("checkouts do not persist git credentials", () => {
    eachJob((file, jobId, job) => {
      const checkout = findStep(
        job,
        (step) => /^actions\/checkout@v[45]$/.test(step.uses ?? ""),
        `${file}/${jobId} checkout`,
      );
      expect(checkout.with?.["persist-credentials"], `${file}/${jobId} persist-credentials`).toBe(false);
    });
  });

  test("every run step declares a shell and multiline bash scripts use strict mode", () => {
    eachJob((file, jobId, job) => {
      for (const { step, run } of runSteps(job)) {
        const shell = effectiveShell(job, step);
        expect(shell, `${file}/${jobId} step "${step.name ?? "unnamed"}" shell`).toBeDefined();
        expect(["bash", "pwsh"]).toContain(shell);
        if (shell === "bash" && run.includes("\n")) {
          const firstLine = run.split("\n").find((line) => line.trim().length > 0)?.trim() ?? "";
          expect(firstLine, `${file}/${jobId} step "${step.name ?? "unnamed"}" strict bash`).toBe("set -euo pipefail");
        }
      }
    });
  });

  test("Linux jobs default to bash and Windows smoke job defaults to pwsh", () => {
    const ci = workflows["ci.yml"];
    for (const jobId of ["web", "catalog", "rust", "tauri", "site"]) {
      expect(ci.jobs?.[jobId]?.defaults?.run?.shell, `ci/${jobId} default shell`).toBe("bash");
    }
    expect(ci.jobs?.["windows-smoke"]?.defaults?.run?.shell).toBe("pwsh");

    const release = workflows["release.yml"];
    expect(release.jobs?.["build-linux"]?.defaults?.run?.shell).toBe("bash");
    expect(release.jobs?.release?.defaults?.run?.shell).toBe("bash");
  });

  test("Bun setup is pinned once and consistent with package.json", () => {
    expect(packageBunVersion).toBe("1.4.3");
    for (const file of WORKFLOW_FILES) {
      const workflow = workflows[file];
      expect(workflow.env?.["BUN_VERSION"], `${file} BUN_VERSION`).toBe(packageBunVersion);
      let setupCount = 0;
      for (const [jobId, job] of Object.entries(workflow.jobs ?? {})) {
        for (const step of stepsOf(job)) {
          if (step.uses !== "oven-sh/setup-bun@v2") continue;
          setupCount += 1;
          expect(step.with?.["bun-version"], `${file}/${jobId} bun-version`).toBe("${{ env.BUN_VERSION }}");
        }
      }
      expect(setupCount).toBeGreaterThan(0);
    }
  });

  test("every Bun job sets up Bun before running Bun and caches the install cache", () => {
    eachJob((file, jobId, job) => {
      const runs = runSteps(job);
      const firstBunRun = runs.find((entry) => /\bbun\s+(install|run|test)\b/.test(entry.run));
      if (!firstBunRun) return;
      const setupIndex = stepIndex(job, (step) => step.uses === "oven-sh/setup-bun@v2", `${file}/${jobId} setup-bun`);
      expect(setupIndex, `${file}/${jobId} setup-bun order`).toBeLessThan(firstBunRun.index);

      const cacheIndex = stepIndex(
        job,
        (step) => step.uses === "actions/cache@v4",
        `${file}/${jobId} Bun cache`,
      );
      const cacheStep = stepsOf(job)[cacheIndex]!;
      expect(cacheStep.with?.path, `${file}/${jobId} Bun cache path`).toBe("~/.bun/install/cache");
      expect(String(cacheStep.with?.key), `${file}/${jobId} Bun cache key`).toContain("runner.os");
      expect(String(cacheStep.with?.key), `${file}/${jobId} Bun cache lockfile`).toContain("bun.lock");
      expect(String(cacheStep.with?.["restore-keys"]), `${file}/${jobId} Bun cache restore-keys`).toContain(
        "${{ runner.os }}-bun-",
      );
      expect(cacheIndex, `${file}/${jobId} Bun cache order`).toBeLessThan(firstBunRun.index);
    });
  });

  test("every Rust job pins stable toolchain and caches cargo with safe bundle handling", () => {
    const bundleJobs = new Set(["ci.yml/windows-smoke", "release.yml/build-linux", "release.yml/build-windows"]);
    const tauriWorkspaceJobs = new Set([
      "ci.yml/tauri",
      "ci.yml/windows-smoke",
      "release.yml/build-linux",
      "release.yml/build-windows",
    ]);

    eachJob((file, jobId, job) => {
      const key = `${file}/${jobId}`;
      const runs = runSteps(job);
      const firstRustCommand = runs.find((entry) => /\bcargo\b/.test(entry.run) || /\btauri build\b/.test(entry.run));
      if (!firstRustCommand) return;

      const toolchainIndex = stepIndex(
        job,
        (step) => step.uses === "dtolnay/rust-toolchain@stable",
        `${key} rust toolchain`,
      );
      const cacheIndex = stepIndex(
        job,
        (step) => step.uses === "Swatinem/rust-cache@v2",
        `${key} rust cache`,
      );
      expect(toolchainIndex, `${key} rust cache after toolchain`).toBeLessThan(cacheIndex);
      expect(cacheIndex, `${key} rust cache before build`).toBeLessThan(firstRustCommand.index);

      const cacheStep = stepsOf(job)[cacheIndex]!;
      if (bundleJobs.has(key)) {
        expect(cacheStep.with?.["cache-targets"], `${key} avoids caching bundle targets`).toBe(false);
      } else {
        expect(cacheStep.with?.["cache-targets"], `${key} caches build targets`).not.toBe(false);
      }
      if (tauriWorkspaceJobs.has(key)) {
        expect(String(cacheStep.with?.workspaces ?? ""), `${key} caches src-tauri workspace`).toContain("src-tauri");
      }
    });

    const rustToolchain = findStep(
      workflows["ci.yml"].jobs?.rust ?? {},
      (step) => step.uses === "dtolnay/rust-toolchain@stable",
      "ci/rust toolchain",
    );
    expect(String(rustToolchain.with?.components ?? "")).toContain("rustfmt");
    expect(String(rustToolchain.with?.components ?? "")).toContain("clippy");
  });

  test("artifact uploads fail on missing files and keep bounded retention", () => {
    const uploadedNames: string[] = [];
    eachJob((file, jobId, job) => {
      for (const step of stepsOf(job)) {
        if (step.uses !== "actions/upload-artifact@v4") continue;
        expect(step.with?.["if-no-files-found"], `${file}/${jobId} if-no-files-found`).toBe("error");
        const retention = step.with?.["retention-days"];
        expect(typeof retention, `${file}/${jobId} retention-days`).toBe("number");
        expect(Number.isInteger(retention), `${file}/${jobId} retention-days integer`).toBe(true);
        expect(retention as number, `${file}/${jobId} retention-days lower bound`).toBeGreaterThan(0);
        expect(retention as number, `${file}/${jobId} retention-days upper bound`).toBeLessThanOrEqual(30);
        expect(retention, `${file}/${jobId} release artifact retention`).toBe(7);
        uploadedNames.push(String(step.with?.name ?? ""));
      }
    });
    expect(uploadedNames.length).toBeGreaterThanOrEqual(2);
    expect(new Set(uploadedNames).size).toBe(uploadedNames.length);
  });

  test("release upload step refuses an empty asset list", () => {
    const releaseJob = workflows["release.yml"].jobs?.release ?? {};
    const draftStep = findStep(
      releaseJob,
      (step) => typeof step.run === "string" && step.run.includes("gh release upload"),
      "release draft step",
    );
    const run = draftStep.run ?? "";
    const nullglobIndex = run.indexOf("shopt -s nullglob");
    const guardIndex = run.indexOf("No release assets to upload");
    const uploadIndex = run.indexOf("gh release upload");
    expect(nullglobIndex).toBeGreaterThan(-1);
    expect(nullglobIndex).toBeLessThan(uploadIndex);
    expect(guardIndex).toBeGreaterThan(nullglobIndex);
    expect(guardIndex).toBeLessThan(uploadIndex);
    expect(run).toContain("assets=(release-assets/*)");
    expect(run).toContain('if [ "${#assets[@]}" -eq 0 ]');
    expect(run).toContain("--draft");
    expect(run).toContain("--verify-tag");
    expect(run).toContain("--notes-file release-notes.md");
    expect(run).toContain("--clobber");
  });

  test("no unsafe triggers, masked failures, or expression interpolation in shell scripts", () => {
    for (const file of WORKFLOW_FILES) {
      const workflow = workflows[file];
      const on = workflow.on ?? {};
      expect(Object.keys(on), `${file} triggers`).not.toContain("pull_request_target");
      eachJob((jobFile, jobId, job) => {
        for (const step of stepsOf(job)) {
          expect(step["continue-on-error"], `${jobFile}/${jobId} continue-on-error`).not.toBe(true);
          if (typeof step.run === "string") {
            expect(step.run.includes("${{"), `${jobFile}/${jobId} step "${step.name ?? "unnamed"}" run interpolation`).toBe(
              false,
            );
          }
        }
      });
    }
  });
});
