import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initializeRunDirectories,
  main,
  serviceCommand,
  source,
  withRunFailureReport,
} from "../utils/acquire-webkit";
import {
  fetchPinned,
  GitRunner,
  gitEnvironment,
  limits,
  validateLink,
  validateLinkChain,
  validateTree,
  verifyCheckout,
} from "../utils/source-acquisition-core";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "crust-source-acquisition-"));
  directories.push(root);
  for (const name of ["origin", "checkout", "home", "tmp"]) await mkdir(join(root, name));
  const environment = {
    ...gitEnvironment(join(root, "home"), join(root, "tmp")),
    GIT_ALLOW_PROTOCOL: "file", // Test-only local fixture; production is HTTPS-only.
  };
  const controller = new AbortController();
  const origin = new GitRunner(
    join(root, "origin"),
    environment,
    join(root, "origin.log"),
    controller.signal,
  );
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
  const git = new GitRunner(
    join(root, "checkout"),
    environment,
    join(root, "git.log"),
    controller.signal,
  );
  return { root, origin, git, commit, controller, repository: `file://${join(root, "origin")}` };
}

describe("bounded source acquisition", () => {
  test("initialization succeeds and claims only the fresh report directory", async () => {
    const f = await fixture();
    const paths = {
      run: join(f.root, "run"),
      staging: join(f.root, "staging"),
      temporary: join(f.root, "temporary"),
    };
    let checks = 0;
    let claims = 0;
    await initializeRunDirectories(
      paths,
      async () => {
        checks++;
      },
      () => {
        claims++;
      },
    );
    expect(checks).toBe(3);
    expect(claims).toBe(1);
    for (const path of Object.values(paths)) await writeFile(join(path, "control"), "created");
  });

  for (const failure of ["run", "staging", "temporary", "check-1", "check-2", "check-3"]) {
    test(`initialization preserves ownership and failure evidence: ${failure}`, async () => {
      const f = await fixture();
      const paths = {
        run: join(f.root, "run"),
        staging: join(f.root, "staging"),
        temporary: join(f.root, "temporary"),
      };
      if (failure in paths) {
        const path = paths[failure as keyof typeof paths];
        await mkdir(path);
        await writeFile(join(path, "existing"), "preserve");
      }
      let owned = false;
      let checks = 0;
      const initialize = () =>
        withRunFailureReport(
          paths.run,
          async (claimReport) => {
            await initializeRunDirectories(
              paths,
              async () => {
                if (failure === `check-${++checks}`) throw new Error("check refused");
              },
              () => {
                claimReport();
                owned = true;
              },
            );
          },
          async (error) => ({ status: "failed", reason: String(error), approval: false }),
        );
      await expect(initialize()).rejects.toThrow();
      expect(owned).toBe(!["run", "check-1"].includes(failure));
      if (owned) {
        expect(JSON.parse(await readFile(join(paths.run, "result.json"), "utf8"))).toMatchObject({
          status: "failed",
          reason: expect.any(String),
          approval: false,
        });
      } else {
        await expect(readFile(join(paths.run, "result.json"))).rejects.toMatchObject({
          code: "ENOENT",
        });
      }
      if (failure in paths) {
        expect(await readFile(join(paths[failure as keyof typeof paths], "existing"), "utf8")).toBe(
          "preserve",
        );
      }
    });
  }

  test("worker reporting boundary preserves post-initialization failure and success", async () => {
    const f = await fixture();
    const paths = {
      run: join(f.root, "run"),
      staging: join(f.root, "staging"),
      temporary: join(f.root, "temporary"),
    };
    const reason = new Error("injected after initialization");
    let failureCalls = 0;
    await expect(
      withRunFailureReport(
        paths.run,
        async (claimReport) => {
          await initializeRunDirectories(paths, async () => {}, claimReport);
          throw reason;
        },
        async (error) => {
          failureCalls++;
          expect(error).toBe(reason);
          return { status: "failed", reason: String(error), approval: false };
        },
      ),
    ).rejects.toBe(reason);
    expect(failureCalls).toBe(1);
    expect(JSON.parse(await readFile(join(paths.run, "result.json"), "utf8"))).toEqual({
      status: "failed",
      reason: String(reason),
      approval: false,
    });
    const success = join(f.root, "success");
    await mkdir(success);
    await withRunFailureReport(
      success,
      async (claimReport) => {
        claimReport();
      },
      async () => {
        throw new Error("success must not invoke failure reporting");
      },
    );
    await expect(readFile(join(success, "result.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("streams real Git entries and propagates consumer failure", async () => {
    const f = await fixture();
    await fetchPinned(f.git, f.repository, "refs/tags/pinned", f.commit);
    const paths: string[] = [];
    expect(
      await f.git.tree("HEAD", async (entry) => {
        paths.push(entry.path);
      }),
    ).toBe(1);
    expect(paths).toEqual(["hello.txt"]);
    await expect(
      f.git.tree("HEAD", async () => {
        throw new Error("inventory consumer failed");
      }),
    ).rejects.toThrow("inventory consumer failed");
    expect(limits.outputBytes).toBe(32 * 1024 ** 2);
    expect(limits.treeBytes).toBe(128 * 1024 ** 2);
    expect(limits.members).toBe(600_000);
  });

  test("shallow fetch verifies commit and inventories real source bytes", async () => {
    const f = await fixture();
    await fetchPinned(f.git, f.repository, "refs/tags/pinned", f.commit);
    const result = await verifyCheckout(f.git, f.commit, join(f.root, "inventory.jsonl"));
    expect(result.commit).toBe(f.commit);
    expect(result.files).toBe(1);
    expect(result.inventorySha256).toMatch(/^[a-f0-9]{64}$/);
    const entry = JSON.parse((await readFile(join(f.root, "inventory.jsonl"), "utf8")).trim());
    expect(entry.path).toBe("hello.txt");
    expect(entry.bytes).toBe(6);
    expect(entry.sha256).toBe(Bun.CryptoHasher.hash("sha256", "hello\n", "hex"));
    expect(
      (
        await f.git.run(["symbolic-ref", "-q", "HEAD"]).catch(() => Buffer.from("detached"))
      ).toString(),
    ).toBe("detached");
  });

  test("rejects moved ref before checkout", async () => {
    const f = await fixture();
    await expect(
      fetchPinned(f.git, f.repository, "refs/tags/pinned", "0".repeat(40)),
    ).rejects.toThrow("pinned commit");
    await expect(readFile(join(f.root, "checkout", "hello.txt"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  test("rejects modified checkout and never reports it as verified", async () => {
    const f = await fixture();
    await fetchPinned(f.git, f.repository, "refs/tags/pinned", f.commit);
    await writeFile(join(f.root, "checkout", "hello.txt"), "modified\n");
    await expect(verifyCheckout(f.git, f.commit, join(f.root, "inventory.jsonl"))).rejects.toThrow(
      "Git exited",
    );
  });

  for (const ignored of [false, true]) {
    test(`rejects extra files (ignored=${ignored})`, async () => {
      const f = await fixture();
      await fetchPinned(f.git, f.repository, "refs/tags/pinned", f.commit);
      if (ignored) {
        await mkdir(join(f.root, "checkout", ".git", "info"), { recursive: true });
        await writeFile(join(f.root, "checkout", ".git", "info", "exclude"), "extra.txt\n");
      }
      await writeFile(join(f.root, "checkout", "extra.txt"), "unexpected\n");
      await expect(
        verifyCheckout(f.git, f.commit, join(f.root, "inventory.jsonl")),
      ).rejects.toThrow("untracked");
    });
  }

  test("rejects external object alternates", async () => {
    const f = await fixture();
    await fetchPinned(f.git, f.repository, "refs/tags/pinned", f.commit);
    await writeFile(
      join(f.root, "checkout", ".git", "objects", "info", "alternates"),
      "/unexpected\n",
    );
    await expect(verifyCheckout(f.git, f.commit, join(f.root, "inventory.jsonl"))).rejects.toThrow(
      "alternates",
    );
  });

  test("already-aborted runner never starts Git", async () => {
    const f = await fixture();
    f.controller.abort(new Error("test cancellation"));
    await expect(f.git.run(["version"])).rejects.toThrow("test cancellation");
  });

  test("cancellation stops a running Git helper and closes its pipes", async () => {
    const f = await fixture();
    const timer = setTimeout(() => f.controller.abort(new Error("active cancellation")), 100);
    try {
      await expect(f.git.run(["-c", "alias.pause=!sleep 20", "pause"])).rejects.toThrow(
        "active cancellation",
      );
    } finally {
      clearTimeout(timer);
      f.controller.abort();
    }
  }, 3000);

  test("production environment does not inherit Git configuration or credentials", () => {
    const env = gitEnvironment("/isolated/home", "/isolated/tmp");
    expect(env.GIT_ALLOW_PROTOCOL).toBe("https");
    expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
    expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
    expect(env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(env.GIT_OBJECT_DIRECTORY).toBeUndefined();
    expect(env.GIT_CONFIG_COUNT).toBeUndefined();
    expect(env.SSH_AUTH_SOCK).toBeUndefined();
  });

  test("systemd command enforces cgroup and lifetime policy", () => {
    const args = serviceCommand("fixture-01");
    for (const value of [
      `--property=MemoryMax=${limits.memoryBytes}`,
      "--property=MemorySwapMax=0",
      "--property=TasksMax=128",
      "--property=CPUQuota=200%",
      "--property=RuntimeMaxSec=1800",
      "--property=KillMode=control-group",
      "--property=OOMPolicy=stop",
    ])
      expect(args).toContain(value);
    expect(source.repository).toBe("https://github.com/oven-sh/WebKit.git");
    expect(source.ref).toEndWith(source.commit);
  });

  for (const args of [
    [],
    ["acquire", "run"],
    ["acquire", "run", "--strict"],
    ["plan", "../escape"],
    ["plan", "run", "extra"],
  ]) {
    test(`rejects unsafe CLI ${JSON.stringify(args)}`, async () => {
      await expect(main(args)).rejects.toThrow();
    });
  }

  test("worker cannot be invoked outside the acquisition cgroup", async () => {
    await expect(main(["worker", "fixture"])).rejects.toThrow("systemd service");
  });

  test("accepts regular and executable entries", () => {
    expect(
      validateTree(
        Buffer.from(
          `100644 blob ${"a".repeat(40)}\ta.txt\0` + `100755 blob ${"b".repeat(40)}\tbin/tool\0`,
        ),
      ),
    ).toHaveLength(2);
  });

  for (const path of ["../escape", "/absolute", ".git/config", "a\\b", "a\nb"]) {
    test(`rejects unsafe tree path ${JSON.stringify(path)}`, () => {
      expect(() => validateTree(Buffer.from(`100644 blob ${"a".repeat(40)}\t${path}\0`))).toThrow();
    });
  }

  test("rejects gitlinks rather than silently omitting submodules", () => {
    expect(() => validateTree(Buffer.from(`160000 commit ${"a".repeat(40)}\tdep\0`))).toThrow(
      "submodule",
    );
  });

  test("rejects case collisions including directory components", () => {
    expect(() =>
      validateTree(
        Buffer.from(
          `100644 blob ${"a".repeat(40)}\tDir/a\0` + `100644 blob ${"b".repeat(40)}\tdir/b\0`,
        ),
      ),
    ).toThrow("case-colliding");
  });

  test("rejects invalid UTF-8 and unterminated inventories", () => {
    expect(() => validateTree(Buffer.from([255]))).toThrow();
    expect(() => validateTree(Buffer.from("missing terminator"))).toThrow();
  });

  test("resolves contained chains and rejects chained escapes and cycles", async () => {
    const f = await fixture();
    const root = f.git.cwd;
    await writeFile(join(root, "hello.txt"), "existing target\n");
    await mkdir(join(root, "d"));
    await symlink("..", join(root, "d", "up"));
    await symlink("d/up", join(root, "safe"));
    await symlink("cycle-b", join(root, "cycle-a"));
    await symlink("cycle-a", join(root, "cycle-b"));
    await validateLinkChain(root, "link", "safe/hello.txt");
    expect(await readFile(join(root, "safe", "hello.txt"), "utf8")).toBe("existing target\n");
    await validateLinkChain(root, "link", "missing/child");
    await expect(validateLinkChain(root, "escape", "d/up/..")).rejects.toThrow("escaping");
    await expect(validateLinkChain(root, "link", "cycle-a")).rejects.toThrow("cycle");
    await expect(validateLinkChain(root, "link", "/outside")).rejects.toThrow("escaping");
  });

  test("accepts 40 symlink expansions and rejects 41", async () => {
    const f = await fixture();
    const root = f.git.cwd;
    await writeFile(join(root, "target"), "contained\n");
    for (let index = 40; index >= 0; index--) {
      await symlink(index === 40 ? "target" : `chain-${index + 1}`, join(root, `chain-${index}`));
    }
    await expect(validateLinkChain(root, "link", "chain-1")).resolves.toBeUndefined();
    await expect(validateLinkChain(root, "link", "chain-0")).rejects.toThrow("expansion limit");
  });

  test("accepts 4096 traversal components and rejects 4097", async () => {
    const f = await fixture();
    await expect(
      validateLinkChain(f.git.cwd, "link", Array(4096).fill(".").join("/")),
    ).resolves.toBeUndefined();
    await expect(
      validateLinkChain(f.git.cwd, "link", Array(4097).fill(".").join("/")),
    ).rejects.toThrow("traversal limit");
  });

  test("already-cancelled symlink traversal preserves the cancellation reason", async () => {
    const f = await fixture();
    const reason = new Error("symlink traversal cancelled");
    f.controller.abort(reason);
    await expect(validateLinkChain(f.git.cwd, "link", ".", f.controller.signal)).rejects.toBe(
      reason,
    );
  });

  test("checkout verification rejects a committed chained escape", async () => {
    const f = await fixture();
    await mkdir(join(f.origin.cwd, "d"));
    await symlink("..", join(f.origin.cwd, "d", "up"));
    await symlink("d/up/..", join(f.origin.cwd, "escape"));
    await f.origin.run(["add", "."]);
    await f.origin.run([
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-qm",
      "links",
    ]);
    const commit = (await f.origin.run(["rev-parse", "HEAD"])).toString().trim();
    await fetchPinned(f.git, f.repository, "HEAD", commit);
    await expect(verifyCheckout(f.git, commit, join(f.root, "links.jsonl"))).rejects.toThrow(
      "escaping",
    );
  });

  test("rejects escaping source symlinks", () => {
    expect(() => validateLink("dir/link", "../target")).not.toThrow();
    expect(() => validateLink("link", "../outside")).toThrow("escaping");
    expect(() => validateLink("dir/link", "/etc/passwd")).toThrow("escaping");
  });
});
