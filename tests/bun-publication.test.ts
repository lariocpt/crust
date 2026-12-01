import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  BUN_PACKAGE,
  checkExisting,
  checkRegistryExisting,
  isMissingVersion,
  parseRegistryChannels,
  publishBunPackage,
  shouldPromote,
} from "../utils/publish-bun-package";

test("publication retries require exact name, version, commit and archive integrity", () => {
  const metadata = {
    name: BUN_PACKAGE,
    version: "0.4.2",
    gitCommit: "a".repeat(40),
    dist: { integrity: "sha512-example" },
  };
  const verify = (value: typeof metadata) =>
    checkExisting(value, "0.4.2", "a".repeat(40), "sha512-example");
  expect(() => verify(metadata)).not.toThrow();
  for (const value of [
    { ...metadata, name: "other" },
    { ...metadata, version: "0.4.1" },
    { ...metadata, gitCommit: "b".repeat(40) },
    { ...metadata, dist: { integrity: "sha512-other" } },
  ]) {
    expect(() => verify(value)).toThrow("refusing replacement");
  }
});

test("GitHub stripped commit metadata requires exact checksum and embedded identity", async () => {
  const commit = "a".repeat(40);
  const manifest = { name: BUN_PACKAGE, version: "0.4.2", gitCommit: commit };
  const metadata = {
    name: BUN_PACKAGE,
    version: "0.4.2",
    dist: { integrity: "sha512-verified" },
  };
  let reads = 0;
  const readManifest = async () => {
    reads++;
    return manifest;
  };
  await checkRegistryExisting(
    metadata,
    "0.4.2",
    commit,
    "sha512-verified",
    "https://npm.pkg.github.com",
    readManifest,
  );
  expect(reads).toBe(1);
  for (const value of [
    { ...metadata, name: "other" },
    { ...metadata, version: "0.4.1" },
    { ...metadata, gitCommit: "b".repeat(40) },
    { ...metadata, dist: { integrity: "sha512-other" } },
  ]) {
    reads = 0;
    await expect(
      checkRegistryExisting(
        value,
        "0.4.2",
        commit,
        "sha512-verified",
        "https://npm.pkg.github.com",
        readManifest,
      ),
    ).rejects.toThrow("refusing replacement");
    expect(reads).toBe(0);
  }
  for (const value of [
    { ...manifest, name: "other" },
    { ...manifest, version: "0.4.1" },
    { ...manifest, gitCommit: "b".repeat(40) },
    { name: BUN_PACKAGE, version: "0.4.2" },
  ]) {
    await expect(
      checkRegistryExisting(
        metadata,
        "0.4.2",
        commit,
        "sha512-verified",
        "https://npm.pkg.github.com",
        async () => value,
      ),
    ).rejects.toThrow("refusing replacement");
  }
  reads = 0;
  await expect(
    checkRegistryExisting(
      metadata,
      "0.4.2",
      commit,
      "sha512-verified",
      "https://registry.npmjs.org",
      readManifest,
    ),
  ).rejects.toThrow("refusing replacement");
  expect(reads).toBe(0);
  await expect(
    checkRegistryExisting(
      metadata,
      "0.4.2",
      commit,
      "sha512-verified",
      "https://npm.pkg.github.com",
      async () => {
        throw new Error("unreadable archive");
      },
    ),
  ).rejects.toThrow("unreadable archive");
});

test("registry failures are not mistaken for absent versions", () => {
  expect(isMissingVersion('{"error":{"code":"E404"}}')).toBe(true);
  for (const text of ["", "network failed", '{"error":{"code":"E401"}}', "{}", "null"]) {
    expect(isMissingVersion(text)).toBe(false);
  }
});

test("channel precedence never regresses and implements SemVer prerelease ordering", () => {
  const ordered = [
    "0.4.2-alpha",
    "0.4.2-alpha.1",
    "0.4.2-alpha.2",
    "0.4.2-alpha.10",
    "0.4.2-beta",
    "0.4.2-rc.1",
    "0.4.2",
    "0.4.3",
    "0.10.0",
    "1.0.0",
  ];
  for (let i = 0; i < ordered.length; i++) {
    expect(shouldPromote(ordered[i], undefined)).toBe(true);
    for (let j = 0; j < ordered.length; j++) {
      expect(shouldPromote(ordered[i], ordered[j])).toBe(i > j);
    }
  }
  for (const invalid of ["01.2.3", "1.2.3-01", "1.2.3-", "1.2.3-a..b", "garbage"]) {
    expect(() => shouldPromote(invalid, undefined)).toThrow();
    expect(() => shouldPromote("1.2.3", invalid)).toThrow();
  }
  expect(() => shouldPromote("1.2.3", null)).toThrow();
});

test("publisher stages new versions and retries promotion without republishing", async () => {
  const archive = new URL("../LICENSE", import.meta.url).pathname;
  const integrity = `sha512-${createHash("sha512")
    .update(await Bun.file(archive).bytes())
    .digest("base64")}`;
  const originalToken = process.env.NODE_AUTH_TOKEN;
  process.env.NODE_AUTH_TOKEN = "test-only-not-a-real-token";
  try {
    for (const version of ["0.4.2", "0.4.3-rc.2"]) {
      const channel = version.includes("-") ? "next" : "latest";
      for (const existing of [false, true]) {
        for (const current of [undefined, "0.4.1", version, "9.0.0"]) {
          const calls: string[][] = [];
          await publishBunPackage(
            archive,
            version,
            "a".repeat(40),
            "https://registry.npmjs.org",
            async (args) => {
              calls.push(args);
              if (args[0] === "view" && args[1] === `${BUN_PACKAGE}@${version}`) {
                return {
                  code: existing ? 0 : 1,
                  stderr: "",
                  stdout: JSON.stringify(
                    existing
                      ? {
                          name: BUN_PACKAGE,
                          version,
                          gitCommit: "a".repeat(40),
                          dist: { integrity },
                        }
                      : { error: { code: "E404" } },
                  ),
                };
              }
              return {
                code: 0,
                stderr: "",
                stdout: args[0] === "view" ? JSON.stringify({ [channel]: current }) : "",
              };
            },
          );
          const publishes = calls.filter((args) => args[0] === "publish");
          expect(publishes.length).toBe(existing ? 0 : 1);
          if (!existing) expect(publishes[0]).toContain(`release-${version}`);
          const promotions = calls.filter((args) => args[0] === "dist-tag");
          expect(promotions.length).toBe(shouldPromote(version, current) ? 1 : 0);
          if (promotions.length) expect(promotions[0][3]).toBe(channel);
        }
      }
    }
    for (const failure of ["lookup", "publish", "channel", "promote"]) {
      const calls: string[][] = [];
      await expect(
        publishBunPackage(
          archive,
          "0.4.2",
          "a".repeat(40),
          "https://registry.npmjs.org",
          async (args) => {
            calls.push(args);
            if (args[0] === "view" && args[1].includes("@0.4.2")) {
              return {
                code: 1,
                stderr: "",
                stdout: JSON.stringify({ error: { code: failure === "lookup" ? "E401" : "E404" } }),
              };
            }
            const fail =
              (failure === "publish" && args[0] === "publish") ||
              (failure === "channel" && args[0] === "view") ||
              (failure === "promote" && args[0] === "dist-tag");
            return { code: fail ? 1 : 0, stderr: "simulated", stdout: "{}" };
          },
        ),
      ).rejects.toThrow();
      if (failure === "lookup") expect(calls.length).toBe(1);
      if (failure === "channel") expect(calls.some((args) => args[0] === "dist-tag")).toBe(false);
    }
  } finally {
    if (originalToken === undefined) delete process.env.NODE_AUTH_TOKEN;
    else process.env.NODE_AUTH_TOKEN = originalToken;
  }
});

test("publisher passes absolute local archive paths to npm on both registries", async () => {
  const archive = new URL("../LICENSE", import.meta.url).pathname;
  const relativeArchive = relative(process.cwd(), archive);
  expect(isAbsolute(relativeArchive)).toBe(false);
  const originalToken = process.env.NODE_AUTH_TOKEN;
  process.env.NODE_AUTH_TOKEN = "test-only-not-a-real-token";
  try {
    for (const registry of ["https://registry.npmjs.org", "https://npm.pkg.github.com"]) {
      for (const input of [relativeArchive, `./${relativeArchive}`, archive]) {
        const calls: string[][] = [];
        await publishBunPackage(input, "0.4.2", "a".repeat(40), registry, async (args) => {
          calls.push(args);
          if (args[0] === "view" && args[1] === `${BUN_PACKAGE}@0.4.2`) {
            return { code: 1, stderr: "", stdout: '{"error":{"code":"E404"}}' };
          }
          return { code: 0, stderr: "", stdout: "{}" };
        });
        expect(calls.find((args) => args[0] === "publish")).toEqual([
          "publish",
          resolve(input),
          "--ignore-scripts",
          "--access",
          "public",
          "--tag",
          "release-0.4.2",
          "--registry",
          registry,
        ]);
      }
    }
  } finally {
    if (originalToken === undefined) delete process.env.NODE_AUTH_TOKEN;
    else process.env.NODE_AUTH_TOKEN = originalToken;
  }
});

test("registry channels accept explicit npm text but reject ambiguous or malformed output", () => {
  expect(parseRegistryChannels("{}")).toEqual({});
  expect(parseRegistryChannels('{"latest":"0.4.2"}')).toEqual({ latest: "0.4.2" });
  expect(parseRegistryChannels('[{"latest":"0.0.0-stage","release-0.4.2":"0.4.2"}]')).toEqual({
    latest: "0.0.0-stage",
    "release-0.4.2": "0.4.2",
  });
  expect(
    parseRegistryChannels("latest: 0.4.2\nnext: 0.4.3-rc.1\nrelease-0.4.2: 0.4.2\n", true),
  ).toEqual({ latest: "0.4.2", next: "0.4.3-rc.1", "release-0.4.2": "0.4.2" });
  expect(() => parseRegistryChannels("latest: 0.4.2")).toThrow();
  for (const invalid of [
    "",
    "null",
    "[]",
    "[null]",
    "[[]]",
    '[{"latest":"0.4.2"},{"latest":"0.4.2"}]',
    '[{"latest":"0.4.2"},{"latest":"9.0.0"}]',
    '[{"latest":null}]',
    '[{"latest":"garbage"}]',
    '["latest: 0.4.2"]',
    '"latest"',
    '{"latest":null}',
    '{"latest":"garbage"}',
    "npm warning: unavailable",
    "latest: 0.4.2\nlatest: 0.4.1",
    "latest: 0.4.2\nunrecognized output",
    "latest: 0.4.2 extra",
    "latest: 01.4.2",
  ]) {
    expect(() => parseRegistryChannels(invalid, true)).toThrow();
  }
});

test("empty metadata tags require a valid explicit dist-tag lookup before promotion", async () => {
  const archive = new URL("../LICENSE", import.meta.url).pathname;
  const original = process.env.NODE_AUTH_TOKEN;
  process.env.NODE_AUTH_TOKEN = "test-only";
  try {
    for (const response of [
      { code: 0, stdout: "{}", stderr: "" },
      { code: 0, stdout: '{"latest":"9.0.0"}', stderr: "" },
      { code: 0, stdout: "release-0.4.2: 0.4.2\n", stderr: "" },
      { code: 0, stdout: "latest: 9.0.0\nrelease-0.4.2: 0.4.2\n", stderr: "" },
      { code: 1, stdout: "", stderr: "unauthorized" },
      { code: 0, stdout: "", stderr: "" },
      { code: 0, stdout: "null", stderr: "" },
    ]) {
      const calls: string[][] = [];
      const run = publishBunPackage(
        archive,
        "0.4.2",
        "a".repeat(40),
        "https://npm.pkg.github.com",
        async (args) => {
          calls.push(args);
          if (args[0] === "view" && args[1] === `${BUN_PACKAGE}@0.4.2`) {
            return { code: 1, stdout: '{"error":{"code":"E404"}}', stderr: "" };
          }
          if (args[0] === "dist-tag" && args[1] === "ls") return response;
          return { code: 0, stdout: "", stderr: "" };
        },
      );
      if (response.code === 0 && response.stdout && response.stdout !== "null") await run;
      else await expect(run).rejects.toThrow();
      expect(calls.find((args) => args[0] === "dist-tag" && args[1] === "ls")).toEqual([
        "dist-tag",
        "ls",
        BUN_PACKAGE,
        "--json",
        "--registry",
        "https://npm.pkg.github.com",
      ]);
      expect(calls.some((args) => args[0] === "dist-tag" && args[1] === "add")).toBe(
        response.code === 0 &&
          (response.stdout === "{}" || response.stdout === "release-0.4.2: 0.4.2\n"),
      );
    }
  } finally {
    if (original === undefined) delete process.env.NODE_AUTH_TOKEN;
    else process.env.NODE_AUTH_TOKEN = original;
  }
});

test("Bun-native publication pins identity, serializes channels and preserves runtime gates", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL("../.github/workflows/release.yml", import.meta.url)).text(),
  ) as {
    jobs: Record<
      string,
      {
        needs?: string | string[];
        concurrency?: { group: string; queue?: string; "cancel-in-progress"?: boolean };
        steps: { with?: { ref?: string }; run?: string }[];
      }
    >;
  };
  const jobs = workflow.jobs;
  expect(jobs.identity.steps.map((step) => step.run).join("\n")).toContain(
    "refs/tags/$TAG^{commit}",
  );
  expect(jobs.test.needs).toBe("identity");
  expect(jobs.test.steps[0].with?.ref).toBe(`\${{ needs.identity.outputs.commit }}`);
  expect(jobs["bun-package"].needs).toEqual(["identity", "test"]);
  expect(jobs["bun-package"].steps[0].with?.ref).toBe(`\${{ needs.identity.outputs.commit }}`);
  expect(jobs["bun-npm"].needs).toBe("bun-package");
  expect(jobs["bun-npm"].concurrency).toEqual({
    group: "bun-native-npm",
    queue: "max",
    "cancel-in-progress": false,
  });
  expect(jobs["bun-mirror"].concurrency).toEqual({
    group: "bun-native-mirror",
    queue: "max",
    "cancel-in-progress": false,
  });
  expect(jobs["bun-mirror"].needs).toEqual(["bun-package", "bun-npm"]);
  expect(JSON.stringify(jobs.readiness)).toContain("CRUST_BUN_REDISTRIBUTION_DIR");
  expect(jobs.loaded.needs).toBe("readiness");
  expect(jobs.release.needs).toEqual(["readiness", "loaded"]);
  expect(JSON.stringify(jobs.npm)).not.toContain("out/crust-bun");
});

test("release resolver rejects branch-only refs and pins lightweight and annotated tags", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crust-tag-resolution-"));
  try {
    const git = async (...args: string[]) => {
      const proc = Bun.spawn(["git", ...args], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.invalid",
        },
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      if (code) throw new Error(stderr);
      return stdout.trim();
    };
    await git("init", "-q");
    await git("-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", "one");
    const first = await git("rev-parse", "HEAD");
    await git("branch", "v0.4.2");
    const workflow = Bun.YAML.parse(
      await Bun.file(new URL("../.github/workflows/release.yml", import.meta.url)).text(),
    ) as { jobs: { identity: { steps: { run?: string }[] } } };
    const script = workflow.jobs.identity.steps.find((step) => step.run)?.run;
    expect(script).toBeDefined();
    await git("remote", "add", "origin", dir);
    const resolve = async () => {
      const output = join(dir, "outputs");
      await Bun.write(output, "");
      const proc = Bun.spawn(["bash", "-c", script ?? "exit 99"], {
        cwd: dir,
        env: { ...process.env, TAG: "v0.4.2", GITHUB_OUTPUT: output },
        stdout: "pipe",
        stderr: "pipe",
      });
      await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
      return { code: await proc.exited, text: await Bun.file(output).text() };
    };
    expect((await resolve()).code).not.toBe(0);
    await git("tag", "v0.4.2", first);
    expect(await resolve()).toEqual({ code: 0, text: `version=0.4.2\ncommit=${first}\n` });
    await git("tag", "-d", "v0.4.2");
    await git("-c", "tag.gpgsign=false", "tag", "-a", "v0.4.2", "-m", "release", first);
    expect(await resolve()).toEqual({ code: 0, text: `version=0.4.2\ncommit=${first}\n` });
    await git("-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", "two");
    expect(await git("rev-parse", "HEAD")).not.toBe(first);
    expect(await resolve()).toEqual({ code: 0, text: `version=0.4.2\ncommit=${first}\n` });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
