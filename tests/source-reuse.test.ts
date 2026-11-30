import { afterEach, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, parseArguments, serviceCommand } from "../utils/acquire-webkit";
import {
  fetchPinned,
  GitRunner,
  gitEnvironment,
  limits,
  verifyCheckout,
} from "../utils/source-acquisition-core";
import { inspectRetained, reusePinned } from "../utils/source-reuse";

const directories: string[] = [];
afterEach(async () => {
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "crust-reuse-"));
  directories.push(root);
  for (const path of ["origin", "old", "new", "home", "tmp"]) await mkdir(join(root, path));
  const controller = new AbortController();
  const environment = {
    ...gitEnvironment(join(root, "home"), join(root, "tmp")),
    GIT_ALLOW_PROTOCOL: "file",
  };
  const runner = (name: string, offline = false) =>
    new GitRunner(
      join(root, name),
      { ...environment, GIT_ALLOW_PROTOCOL: offline ? "" : "file", GIT_NO_LAZY_FETCH: "1" },
      join(root, `${name}.log`),
      controller.signal,
    );
  const origin = runner("origin");
  await origin.run(["init", "--quiet"]);
  await writeFile(join(root, "origin", "hello.txt"), "hello\n");
  await origin.run(["add", "hello.txt"]);
  await origin.run([
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "fixture",
  ]);
  await origin.run(["tag", "pinned"]);
  const commit = (await origin.run(["rev-parse", "HEAD"])).toString().trim();
  const identity = {
    repository: `file://${join(root, "origin")}`,
    ref: "refs/tags/pinned",
    commit,
  };
  const old = runner("old");
  await old.run(["init", "--quiet"]);
  await old.run(["config", "fetch.unpackLimit", "1"]);
  await fetchPinned(old, identity.repository, identity.ref, commit);
  const retained = {
    anchor: root,
    runId: "old",
    checkout: join(root, "old"),
    report: join(root, "result.json"),
  };
  const report = {
    source: identity,
    runId: "old",
    status: "failed",
    reason: "fixture failure",
    approval: false,
  };
  await writeFile(retained.report, JSON.stringify(report));
  return { root, identity, retained, report, old, git: runner("new", true), controller };
}

async function packName(directory: string) {
  const name = (await readdir(directory)).find((entry) => entry.endsWith(".pack"));
  if (!name) throw new Error("fixture did not retain a pack");
  return name;
}

describe("guarded retained-object reuse", () => {
  test("copies independently, stays offline, verifies inventory and preserves failed evidence", async () => {
    const f = await fixture();
    const originalReport = await readFile(f.retained.report, "utf8");
    await f.old.run(["config", "core.hooksPath", "/untrusted/hooks"]);
    const result = await reusePinned(f.git, f.retained, f.identity, async () => {});
    expect(result.transport).toBe("disabled");
    expect(result.sharing).toBe("independent-copies");
    expect(result.failedReportSha256).toBe(Bun.CryptoHasher.hash("sha256", originalReport, "hex"));
    expect(result.copiedBytes).toBeGreaterThan(0);
    for (const pack of result.packs) {
      const src = join(f.retained.checkout, ".git", "objects", "pack", pack.name);
      const dst = join(f.git.cwd, ".git", "objects", "pack", pack.name);
      expect((await stat(src)).ino).not.toBe((await stat(dst)).ino);
      expect(Bun.CryptoHasher.hash("sha256", await readFile(src), "hex")).toBe(pack.sha256);
      expect(await readFile(dst)).toEqual(await readFile(src));
    }
    const config = (await f.git.run(["config", "--local", "--list"])).toString();
    expect(config).not.toContain("/untrusted/hooks");
    expect(config).not.toContain("remote.");
    expect(await readFile(f.retained.report, "utf8")).toBe(originalReport);
    expect(
      (await verifyCheckout(f.git, f.identity.commit, join(f.root, "inventory.jsonl"))).files,
    ).toBe(1);
    const log = await readFile(f.git.logPath, "utf8");
    expect(log).not.toContain('"fetch"');
    expect(log).not.toContain('"clone"');
    await expect(f.git.run(["ls-remote", f.identity.repository])).rejects.toThrow("Git exited");
  });

  for (const field of ["status", "runId", "commit", "repository", "ref"]) {
    test(`rejects mismatching failed-run evidence: ${field}`, async () => {
      const f = await fixture();
      const report = { ...f.report, source: { ...f.identity } };
      if (field === "status") report.status = "source-snapshot-acquired";
      else if (field === "runId") report.runId = "other";
      else report.source[field as "commit" | "repository" | "ref"] = "wrong";
      await writeFile(f.retained.report, JSON.stringify(report));
      await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("matching failed run");
    });
  }

  test("rejects changed FETCH_HEAD and shallow boundary", async () => {
    const f = await fixture();
    await writeFile(
      join(f.retained.checkout, ".git", "FETCH_HEAD"),
      `${"0".repeat(40)}\t\twrong\n`,
    );
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("FETCH_HEAD");
    await writeFile(
      join(f.retained.checkout, ".git", "FETCH_HEAD"),
      `${f.identity.commit}\t\tfixture\n`,
    );
    await writeFile(join(f.retained.checkout, ".git", "shallow"), `${"0".repeat(40)}\n`);
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("shallow boundary");
  });

  test("rejects a symlinked Git directory", async () => {
    const f = await fixture();
    await rename(join(f.retained.checkout, ".git"), join(f.root, "real-git"));
    await symlink(join(f.root, "real-git"), join(f.retained.checkout, ".git"));
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("unsafe workspace");
  });

  test("rejects named-pipe evidence without opening a blocking reader", async () => {
    const f = await fixture();
    await rm(f.retained.report);
    const result = Bun.spawnSync(["/usr/bin/mkfifo", f.retained.report], { timeout: 5000 });
    expect(result.exitCode).toBe(0);
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("unsafe retained file");
  });

  test("rejects symlinked report and pack files", async () => {
    const f = await fixture();
    const packDir = join(f.retained.checkout, ".git", "objects", "pack");
    const name = await packName(packDir);
    await rename(join(packDir, name), join(f.root, "real-pack"));
    await symlink(join(f.root, "real-pack"), join(packDir, name));
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow();
    await rename(f.retained.report, join(f.root, "real-report"));
    await symlink(join(f.root, "real-report"), f.retained.report);
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow();
  });

  test("rejects alternates, promisor markers and incomplete pack pairs", async () => {
    const f = await fixture();
    const objects = join(f.retained.checkout, ".git", "objects");
    await writeFile(join(objects, "info", "alternates"), "/other\n");
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("alternates");
    await rm(join(objects, "info", "alternates"));
    const name = await packName(join(objects, "pack"));
    const marker = join(objects, "pack", name.replace(".pack", ".promisor"));
    await writeFile(marker, "");
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow(
      "unsupported retained pack",
    );
    await rm(marker);
    await rm(join(objects, "pack", name.replace(".pack", ".idx")));
    await expect(inspectRetained(f.retained, f.identity)).rejects.toThrow("pair is incomplete");
  });

  test("rejects oversized objects before copying", async () => {
    const f = await fixture();
    const packDir = join(f.retained.checkout, ".git", "objects", "pack");
    const name = await packName(packDir);
    await chmod(join(packDir, name), 0o600);
    await truncate(join(packDir, name), limits.gitBytes + 1);
    await expect(reusePinned(f.git, f.retained, f.identity, async () => {})).rejects.toThrow(
      "storage limit",
    );
    expect(await readdir(f.git.cwd)).toEqual([]);
  });

  test("corrupt pack fails integrity validation before checkout", async () => {
    const f = await fixture();
    const packDir = join(f.retained.checkout, ".git", "objects", "pack");
    const name = await packName(packDir);
    await chmod(join(packDir, name), 0o600);
    await writeFile(join(packDir, name), "corrupted pack");
    await expect(reusePinned(f.git, f.retained, f.identity, async () => {})).rejects.toThrow(
      "Git exited",
    );
    await expect(readFile(join(f.git.cwd, "hello.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("refuses nonempty destinations, enabled transports and failed guards", async () => {
    const f = await fixture();
    f.git.environment.GIT_ALLOW_PROTOCOL = "https";
    await expect(reusePinned(f.git, f.retained, f.identity, async () => {})).rejects.toThrow(
      "transports disabled",
    );
    f.git.environment.GIT_ALLOW_PROTOCOL = "";
    await expect(
      reusePinned(f.git, f.retained, f.identity, async () => {
        throw new Error("guard refused");
      }),
    ).rejects.toThrow("guard refused");
    expect(await readdir(f.git.cwd)).toEqual([]);
    await writeFile(join(f.git.cwd, "existing"), "preserve");
    await expect(reusePinned(f.git, f.retained, f.identity, async () => {})).rejects.toThrow(
      "destination must be empty",
    );
    expect(await readFile(join(f.git.cwd, "existing"), "utf8")).toBe("preserve");
  });

  test("already-cancelled reuse performs no writes", async () => {
    const f = await fixture();
    f.controller.abort(new Error("cancel reuse"));
    await expect(reusePinned(f.git, f.retained, f.identity, async () => {})).rejects.toThrow(
      "cancel reuse",
    );
    expect(await readdir(f.git.cwd)).toEqual([]);
  });

  test("cancellation after an object copy preserves source and never checks out", async () => {
    const f = await fixture();
    const report = await readFile(f.retained.report);
    let checks = 0;
    await expect(
      reusePinned(f.git, f.retained, f.identity, async () => {
        if (++checks === 3) f.controller.abort(new Error("cancel after first copy"));
      }),
    ).rejects.toThrow("cancel after first copy");
    expect(await readFile(f.retained.report)).toEqual(report);
    expect((await inspectRetained(f.retained, f.identity)).bytes).toBeGreaterThan(0);
    await expect(readFile(join(f.git.cwd, "hello.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("CLI requires a distinct source run and explicit disk acknowledgment", async () => {
    const valid = ["reuse", "new-run", "--from", "old-run", "--allow-monitored-disk"];
    expect(parseArguments(valid)).toEqual({
      command: "reuse",
      runId: "new-run",
      fromRun: "old-run",
    });
    expect(parseArguments(["plan", "new-run", "--from", "old-run"]).fromRun).toBe("old-run");
    expect(serviceCommand("new-run", "old-run").slice(-3)).toEqual([
      "worker-reuse",
      "new-run",
      "old-run",
    ]);
    for (const args of [
      ["reuse", "new-run"],
      ["reuse", "new-run", "--from", "old-run"],
      ["reuse", "same", "--from", "same", "--allow-monitored-disk"],
      ["reuse", "new-run", "--from", "../escape", "--allow-monitored-disk"],
      [...valid, "extra"],
    ])
      expect(() => parseArguments(args)).toThrow();
    await expect(main(["worker-reuse", "new-run", "old-run"])).rejects.toThrow("systemd service");
  });
});
