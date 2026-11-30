import { lstat, mkdir, readFile, rmdir } from "node:fs/promises";
import { join } from "node:path";
import {
  assertCgroup, fetchPinned, GitRunner, gitEnvironment, limits, verifyCheckout, writeReport,
} from "./source-acquisition-core";
import { inspectRetained, type RetainedRun, reusePinned } from "./source-reuse";
import { configuration, inspect, workspace } from "./xfs-workspace";

export const source = Object.freeze({
  repository: "https://github.com/oven-sh/WebKit.git",
  ref: `refs/tags/autobuild-${workspace.webkitCommit}`,
  commit: workspace.webkitCommit,
});

function retainedRun(fromRun: string): RetainedRun {
  const config = configuration(fromRun);
  return {
    anchor: workspace.mount,
    runId: fromRun,
    checkout: join(config.paths.staging, "checkout"),
    report: join(config.paths.run, "result.json"),
  };
}

function validateRuns(runId: string, fromRun?: string) {
  configuration(runId);
  if (fromRun !== undefined) {
    configuration(fromRun);
    if (fromRun === runId) throw new Error("reuse requires a fresh, different run ID");
  }
}

function ensureInactive(runId: string): void {
  const result = Bun.spawnSync(["systemctl", "--user", "is-active", `crust-acquire-${runId}.service`], {
    timeout: 5000, maxBuffer: 4096,
  });
  const state = new TextDecoder().decode(result.stdout).trim();
  if (![3, 4].includes(result.exitCode) || !["inactive", "failed", "unknown"].includes(state)) {
    throw new Error("retained source service is active or its inactivity cannot be established");
  }
}

export function serviceCommand(runId: string, fromRun?: string): string[] {
  validateRuns(runId, fromRun);
  return [
    "systemd-run", "--user", "--wait", "--pipe", "--collect", "--quiet",
    `--unit=crust-acquire-${runId}`,
    `--property=MemoryMax=${limits.memoryBytes}`,
    "--property=MemorySwapMax=0",
    `--property=TasksMax=${limits.tasks}`,
    "--property=CPUQuota=200%",
    `--property=RuntimeMaxSec=${limits.runtimeSeconds}`,
    "--property=TimeoutStopSec=5s",
    "--property=KillMode=control-group",
    "--property=SendSIGKILL=yes",
    "--property=OOMPolicy=stop",
    "--property=LimitCORE=0",
    process.execPath, import.meta.path,
    ...(fromRun === undefined ? ["worker", runId] : ["worker-reuse", runId, fromRun]),
  ];
}

async function usageBytes(path: string): Promise<number> {
  const child = Bun.spawn(["/usr/bin/du", "-sk", "--", path], {
    stdout: "pipe", stderr: "pipe", timeout: 5000,
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  const size = Number(out.split(/\s/)[0]) * 1024;
  if (code !== 0 || err || !Number.isSafeInteger(size) || size < 0) throw new Error("cannot measure acquisition disk usage");
  return size;
}

export async function initializeRunDirectories(
  paths: { run: string; staging: string; temporary: string },
  check: () => Promise<unknown>,
  reportCreated: () => void,
): Promise<void> {
  await check();
  await mkdir(paths.run, { mode: 0o700 });
  reportCreated();
  for (const path of [paths.staging, paths.temporary]) {
    await check();
    await mkdir(path, { mode: 0o700 });
  }
}

export async function withRunFailureReport(
  run: string,
  operation: (claimReport: () => void) => Promise<void>,
  failureReport: (error: unknown) => Promise<object>,
): Promise<void> {
  let reportReady = false;
  try {
    await operation(() => { reportReady = true; });
  } catch (error) {
    const report = await failureReport(error);
    if (reportReady) await writeReport(join(run, "result.json"), report);
    throw error;
  }
}

export async function worker(runId: string, fromRun?: string): Promise<void> {
  validateRuns(runId, fromRun);
  await assertCgroup();
  const config = await inspect(runId);
  const lock = join(workspace.root, "staging", "acquisition.lock");
  await mkdir(lock, { mode: 0o700 }); // Exclusive; never reclaim another run's lock.
  const controller = new AbortController();
  const abort = () => controller.abort(new Error("acquisition interrupted"));
  process.on("SIGINT", abort);
  process.on("SIGTERM", abort);
  let monitor: ReturnType<typeof setInterval> | undefined;
  let checking = false;
  let pendingCheck: Promise<void> = Promise.resolve();
  const startedAt = new Date().toISOString();
  const checkout = join(config.paths.staging, "checkout");
  const commands: string[] = [];
  const acquisition = { mode: fromRun === undefined ? "fetch" : "offline-reuse", fromRun };
  let peakDiskBytes = 0;
  try {
    await withRunFailureReport(config.paths.run, async claimReport => {
    if (fromRun !== undefined) {
      await inspect(fromRun);
      ensureInactive(fromRun);
      await inspectRetained(retainedRun(fromRun), source);
    }
    // Fresh directories only: a retry must use another run ID.
    await initializeRunDirectories(config.paths, () => inspect(runId), claimReport);
    const reportBase = {
      source, runId, startedAt, checkout, limits, commands, acquisition,
      enforcement: {
        disk: "monitored-not-hard",
        networkBytes: fromRun === undefined ? "not-capped" : "no-network-operations",
        cgroup: "verified",
      },
      approval: false,
    };
    await writeReport(join(config.paths.run, "started.json"), reportBase);
    const home = join(config.paths.temporary, "home");
    await mkdir(home, { mode: 0o700 });
    await mkdir(checkout, { mode: 0o700 });
    const environment = gitEnvironment(home, config.paths.temporary);
    if (fromRun !== undefined) {
      environment.GIT_ALLOW_PROTOCOL = "";
      environment.GIT_NO_LAZY_FETCH = "1";
    }
    const git = new GitRunner(checkout, environment, join(config.paths.run, "git.log"), controller.signal);
    const check = async () => {
      controller.signal.throwIfAborted();
      await inspect(runId);
      if (fromRun !== undefined) await inspect(fromRun);
      const sizes = await Promise.all(
        [config.paths.staging, config.paths.temporary, config.paths.run].map(usageBytes),
      );
      const used = sizes.reduce((a, b) => a + b, 0);
      peakDiskBytes = Math.max(peakDiskBytes, used);
      if (used > limits.diskBytes) throw new Error("monitored 12 GiB disk limit exceeded");
      try {
        await lstat(join(checkout, ".git"));
        if (await usageBytes(join(checkout, ".git")) > limits.gitBytes) {
          throw new Error("monitored 4 GiB Git storage limit exceeded");
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    };
    monitor = setInterval(() => {
      if (checking) return;
      checking = true;
      pendingCheck = check().catch(error => controller.abort(error)).finally(() => { checking = false; });
    }, 1000);
    await check();
    let reuse: Awaited<ReturnType<typeof reusePinned>> | undefined;
    if (fromRun === undefined) {
      commands.push("init", "fetch depth=1 no-tags", "verify pinned commit", "checkout detached", "fsck and inventory");
      await fetchPinned(git, source.repository, source.ref, source.commit);
    } else {
      commands.push("inspect failed run", "copy independent packed objects", "fsck pinned closure", "validate tree", "checkout detached", "fsck and inventory");
      reuse = await reusePinned(git, retainedRun(fromRun), source, check);
      await writeReport(join(config.paths.run, "reuse.json"), reuse);
    }
    const inventory = await verifyCheckout(git, source.commit, join(config.paths.run, "inventory.jsonl"));
    clearInterval(monitor);
    await pendingCheck;
    await check();
    controller.signal.throwIfAborted();
    await writeReport(join(config.paths.run, "result.json"), {
      ...reportBase, finishedAt: new Date().toISOString(), peakObservedDiskBytes: peakDiskBytes,
      status: "source-snapshot-acquired", inventory, reuse,
      limitation: "Not a complete source closure, build result, approved source kit or delivery.",
    });
    console.log(`Pinned source snapshot acquired: ${checkout}`);
    }, async error => {
    controller.abort(error);
    if (monitor) clearInterval(monitor);
    await pendingCheck;
    return {
        source, runId, acquisition, startedAt, finishedAt: new Date().toISOString(),
        status: "failed", reason: String(error), peakObservedDiskBytes: peakDiskBytes,
        diskEnforcement: "monitored-not-hard", approval: false,
    };
    });
  } finally {
    if (monitor) clearInterval(monitor);
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
    await rmdir(lock);
  }
}

export function parseArguments(argv: string[]) {
  const [command, runId, ...rest] = argv;
  const usage = "usage: bun utils/acquire-webkit.ts plan <new-run> [--from <failed-run>] | acquire <new-run> --allow-monitored-disk | reuse <new-run> --from <failed-run> --allow-monitored-disk";
  if (!runId) throw new Error(usage);
  let fromRun: string | undefined;
  if (command === "reuse") {
    if (rest.length !== 3 || rest[0] !== "--from" || !rest[1] || rest[2] !== "--allow-monitored-disk") throw new Error(usage);
    fromRun = rest[1];
  } else if (command === "plan") {
    if (rest.length && (rest.length !== 2 || rest[0] !== "--from" || !rest[1])) throw new Error(usage);
    fromRun = rest[1];
  } else if (command === "acquire") {
    if (rest.length !== 1 || rest[0] !== "--allow-monitored-disk") throw new Error(usage);
  } else if (command === "worker-reuse") {
    if (rest.length !== 1 || !rest[0]) throw new Error(usage);
    fromRun = rest[0];
  } else if (command !== "worker" || rest.length) {
    throw new Error(usage);
  }
  validateRuns(runId, fromRun);
  return { command, runId, fromRun };
}

export async function main(argv: string[]): Promise<void> {
  const { command, runId, fromRun } = parseArguments(argv);
  if (command === "worker" || command === "worker-reuse") return worker(runId, fromRun);
  const report = await inspect(runId);
  let retained: Awaited<ReturnType<typeof inspectRetained>> | undefined;
  if (fromRun !== undefined) {
    await inspect(fromRun);
    ensureInactive(fromRun);
    retained = await inspectRetained(retainedRun(fromRun), source);
  }
  if (command === "plan") {
    console.log(JSON.stringify({
      source, limits, workspace: report, command: serviceCommand(runId, fromRun),
      diskEnforcement: "monitored-not-hard",
      networkByteCap: null,
      acquisition: { mode: fromRun === undefined ? "fetch" : "offline-reuse", fromRun },
      retained: retained && { bytes: retained.bytes, files: retained.files, failedReportSha256: retained.failedReportSha256 },
    }, null, 2));
    return;
  }
  const child = Bun.spawn(serviceCommand(runId, fromRun), { stdin: "ignore", stdout: "inherit", stderr: "inherit" });
  const stop = () => {
    Bun.spawnSync(["systemctl", "--user", "stop", `crust-acquire-${runId}.service`], { timeout: 10000 });
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    const code = await child.exited;
    if (code !== 0) throw new Error(`acquisition service failed (${code}); inspect run reports/systemd journal`);
    const result = JSON.parse(await readFile(join(report.paths.run, "result.json"), "utf8"));
    if (
      result.status !== "source-snapshot-acquired" || result.source?.commit !== source.commit ||
      result.runId !== runId || result.acquisition?.fromRun !== fromRun ||
      result.acquisition?.mode !== (fromRun === undefined ? "fetch" : "offline-reuse")
    ) throw new Error("service did not produce matching successful evidence");
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
