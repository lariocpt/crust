import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import source from "../package.json" with { type: "json" };
import { buildBunPackage } from "../packages/crust-bun/build";
import { EMBEDDED_SKILLS } from "../src/skillsData";

let dir: string;
let stage: string;
let project: string;
let installed: string;
let command: string;
let installedSite: string;
const root = join(import.meta.dir, "..");
const guards = ["--no-env-file", "--config=/dev/null"];

async function run(
  argv: string[],
  options: {
    cwd?: string;
    stdin?: string;
    env?: Record<string, string>;
    timeoutMs?: number;
  } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(argv, {
    cwd: options.cwd ?? project,
    stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin),
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      CI: "1",
      CRUST_CONFIG: "/dev/null",
      CRUST_GLOBAL_PREFIX: join(dir, "no-global-packages"),
      // The executable shebang must find the running Bun, not a Node shim.
      PATH: `${join(process.execPath, "..")}:${process.env.PATH ?? ""}`,
      ...options.env,
    },
  });
  const timeout = setTimeout(() => proc.kill("SIGKILL"), options.timeoutMs ?? 15_000);
  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { code, stdout, stderr };
  } finally {
    clearTimeout(timeout);
    proc.kill();
  }
}

async function cli(
  args: string[],
  options: Parameters<typeof run>[1] = {},
): ReturnType<typeof run> {
  return run([process.execPath, ...guards, "--no-install", command, ...args], options);
}

beforeAll(async () => {
  dir = realpathSync(await mkdtemp(join(tmpdir(), "crust-bun-package-")));
  project = join(dir, "consumer");
  await mkdir(project);
  const tarball = process.env.CRUST_BUN_TEST_TARBALL ?? join(dir, "crust-bun.tgz");
  if (!process.env.CRUST_BUN_TEST_TARBALL) {
    stage = await buildBunPackage(join(dir, "stage"));
    const packed = await run(
      [process.execPath, ...guards, "pm", "pack", "--ignore-scripts", "--filename", tarball],
      { cwd: stage },
    );
    expect(packed.code).toBe(0);
  }
  expect(await Bun.file(tarball).exists()).toBe(true);
  await Bun.write(
    join(project, "package.json"),
    JSON.stringify({
      private: true,
      dependencies: { "@lariocpt/crust-bun": `file:${tarball}` },
    }),
  );
  const added = await run([
    process.execPath,
    ...guards,
    "install",
    "--ignore-scripts",
    "--offline",
  ]);
  expect(added.code).toBe(0);
  installed = join(project, "node_modules/@lariocpt/crust-bun");
  command = join(project, "node_modules/.bin/crust");
}, 30_000);

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe("Bun-native installed distribution", () => {
  test("ships only the CLI bundle, skills, license, readme and dependency-free manifest", async () => {
    expect((await readdir(installed)).filter((name) => name !== ".bun-tag").sort()).toEqual([
      "LICENSE",
      "README.md",
      "dist",
      "package.json",
      "skills",
    ]);
    expect(await readdir(join(installed, "dist"))).toEqual(["crust.js"]);
    const manifest = await Bun.file(join(installed, "package.json")).json();
    expect(manifest.name).toBe("@lariocpt/crust-bun");
    expect(manifest.version).toBe(source.version);
    expect(manifest.gitCommit).toBe(source.gitCommit);
    expect(manifest.engines.bun).toBe(">=1.4");
    expect(manifest.os).toEqual(["linux", "darwin"]);
    expect(manifest.bin).toEqual({ crust: "./dist/crust.js" });
    expect(manifest.dependencies).toBeUndefined();
    expect(manifest.optionalDependencies).toBeUndefined();
    expect(manifest.scripts).toBeUndefined();
    const bundle = await Bun.file(join(installed, "dist/crust.js")).text();
    expect(bundle.startsWith("#!/usr/bin/env bun\n")).toBe(true);
    expect(Buffer.byteLength(bundle)).toBeLessThan(5_000_000);
    expect(bundle).not.toContain("class MongoClient");
    expect(bundle).not.toContain(join(import.meta.dir, "..", "src"));
    expect(existsSync(join(installed, "install-manifest.json"))).toBe(false);
    expect(await Bun.file(join(installed, "LICENSE")).text()).toBe(
      await Bun.file(join(import.meta.dir, "../LICENSE")).text(),
    );
    expect(await Bun.file(join(installed, "README.md")).text()).toContain("Bun >= 1.4");
  });

  test("the installed bin targets an executable bundle with the Bun shebang", async () => {
    const target = join(installed, "dist/crust.js");
    expect(realpathSync(command)).toBe(realpathSync(target));
    const metadata = await stat(command);
    expect(metadata.isFile()).toBe(true);
    expect(metadata.mode & 0o111).toBe(0o111);
    expect((await Bun.file(command).text()).split("\n")[0]).toBe("#!/usr/bin/env bun");
  });

  test("the installed bin runs under guarded Bun and reports the source stamp and running runtime", async () => {
    expect(await cli(["--version"])).toEqual({
      code: 0,
      stdout: `crust ${source.version}\n`,
      stderr: "",
    });
    const info = await cli(["--build-info"]);
    expect(info.code).toBe(0);
    expect(info.stderr).toBe("");
    expect(JSON.parse(info.stdout)).toEqual({
      version: source.version,
      gitCommit: source.gitCommit,
      bun: Bun.version,
      platform: `${process.platform}-${process.arch}`,
    });
    const help = await cli(["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("--build-info");
  });

  test("pipelines, scripts, stdin, checking and honest exit codes survive bundling", async () => {
    const pipeline = await cli(["-c", "range(1,3) | (n => n * 10)"]);
    expect(pipeline.code).toBe(0);
    expect(pipeline.stdout).toBe("10\n20\n30\n");
    const script = join(project, "probe.crust");
    await Bun.write(script, '#!/usr/bin/env crust\n{"arg":"$1"}\n');
    const scripted = await cli([script, "present"]);
    expect(scripted.code).toBe(0);
    expect(JSON.parse(scripted.stdout)).toEqual({ arg: "present" });
    const piped = await cli([], { stdin: "range(2,3)\n" });
    expect(piped.code).toBe(0);
    expect(piped.stdout).toBe("2\n3\n");
    expect((await cli(["--check", "range(1,3) | (n => n * 10)"])).code).toBe(0);
    expect((await cli(["--check", "GET :3000 | expect"])).code).toBe(1);
    expect((await cli(["-c", "sh -c 'exit 7'\necho unreachable"])).code).toBe(7);
    const failed = await cli(["-c", "range(1,1) | assert (n => n === 2)"]);
    expect(failed.code).not.toBe(0);
    expect((await cli(["--unsupported"])).code).toBe(2);
  });

  test("all skills ship byte-for-byte and install without a checkout or postinstall", async () => {
    expect((await readdir(join(installed, "skills"))).sort()).toEqual(
      EMBEDDED_SKILLS.map((skill) => skill.name).sort(),
    );
    for (const skill of EMBEDDED_SKILLS) {
      expect(await Bun.file(join(installed, "skills", skill.name, "SKILL.md")).text()).toBe(
        skill.content,
      );
    }
    const listed = await cli(["skills", "list"]);
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain("crust-mcp");
    // Installation must use embedded text, not rely on the loose packaged files.
    await rm(join(installed, "skills"), { recursive: true });
    try {
      const result = await cli(["skills", "install", "--all"]);
      expect(result.code).toBe(0);
      for (const skill of EMBEDDED_SKILLS) {
        expect(await Bun.file(join(project, ".agents/skills", skill.name, "SKILL.md")).text()).toBe(
          skill.content,
        );
        expect(realpathSync(join(project, ".claude/skills", skill.name))).toBe(
          realpathSync(join(project, ".agents/skills", skill.name)),
        );
      }
    } finally {
      // Restore for other artifact assertions if test ordering changes.
      for (const skill of EMBEDDED_SKILLS) {
        await Bun.write(join(installed, "skills", skill.name, "SKILL.md"), skill.content);
      }
    }
  });

  test("init.ts and fixtures resolve project packages with transitive dependencies", async () => {
    await Bun.write(
      join(project, "node_modules/user-leaf/package.json"),
      '{"name":"user-leaf","type":"module","exports":"./index.js"}',
    );
    await Bun.write(join(project, "node_modules/user-leaf/index.js"), "export const value = 42;");
    await Bun.write(
      join(project, "node_modules/user-helper/package.json"),
      '{"name":"user-helper","type":"module","exports":"./index.js"}',
    );
    await Bun.write(
      join(project, "node_modules/user-helper/index.js"),
      'import {value} from "user-leaf"; export const answer = () => value;',
    );
    const config = join(project, "init.ts");
    await Bun.write(
      config,
      'import {answer} from "user-helper"; crust.fn("projectAnswer", () => answer());',
    );
    const configured = await cli(["-c", "projectAnswer"], { env: { CRUST_CONFIG: config } });
    expect(configured.code).toBe(0);
    expect(configured.stderr).not.toContain("failed to load");
    expect(configured.stdout).toBe("42\n");

    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => Response.json({ answer: 42 }),
    });
    try {
      const fixture = join(project, "external.crust.ts");
      await Bun.write(
        fixture,
        `import {answer} from "user-helper";
export default {
  setup: () => ({expected: answer()}),
  input: {url: "http://127.0.0.1:${server.port}/"},
  output: {status: 200, data: (actual, ctx) => actual.answer === ctx.expected}
};`,
      );
      const result = await cli(["test-fixture", fixture]);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain("1 pass, 0 fail, 0 error");
      expect(result.stderr).not.toContain("Cannot find");
    } finally {
      server.stop(true);
    }
  });

  test("missing optional mongo fails loudly; a project-local driver can load its own dependency", async () => {
    const env = { MONGODB_URI: "mongodb://127.0.0.1:1/test" };
    const cwd = join(dir, "mongo-project");
    await mkdir(cwd);
    const missing = await cli(["-c", 'mongo "db.widgets.find({})"'], { env, cwd });
    expect(missing.code).not.toBe(0);
    expect(missing.stderr).toContain("bun add mongodb");
    // No server needed: a driver-shaped fixture proves lookup and transitive imports.
    await Bun.write(
      join(cwd, "node_modules/driver-leaf/package.json"),
      '{"name":"driver-leaf","type":"module","exports":"./index.js"}',
    );
    await Bun.write(join(cwd, "node_modules/driver-leaf/index.js"), "export const value = 42;");
    await Bun.write(
      join(cwd, "node_modules/mongodb/package.json"),
      '{"name":"mongodb","type":"module","exports":"./index.js"}',
    );
    await Bun.write(
      join(cwd, "node_modules/mongodb/index.js"),
      `import {value} from "driver-leaf";
export class MongoClient {
  async connect() {}
  db() { return {collection() { return {find() {
    return {async toArray() { return [{native: value}]; }};
  }}; }}; }
}`,
    );
    try {
      const found = await cli(["-c", 'mongo "db.widgets.find({})"'], { env, cwd });
      expect(found.code).toBe(0);
      expect(JSON.parse(found.stdout)).toEqual({ native: 42 });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  test("MCP lists tools and re-invokes this installed bundle from another cwd", async () => {
    const frames = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "bun-package-test", version: "0" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "crust_run_line",
          arguments: { line: "range(1,2) | (n => n * 7)", cwd: dir },
        },
      },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "crust_run_line", arguments: { line: "sh -c 'exit 7'", cwd: dir } },
      },
    ];
    const result = await cli(["mcp"], {
      cwd: dir,
      stdin: `${frames.map((frame) => JSON.stringify(frame)).join("\n")}\n`,
    });
    expect(result.code).toBe(0);
    const replies = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(replies.map((reply) => reply.id)).toEqual([1, 2, 3, 4]);
    expect(replies[0].result.serverInfo).toMatchObject({ name: "crust", version: source.version });
    expect(replies[1].result.tools).toHaveLength(16);
    expect(replies[2].result.isError).toBeUndefined();
    expect(replies[2].result.content[0].text).toContain("exit 0");
    expect(replies[2].result.content[0].text).toContain("7\n14");
    expect(replies[3].result.isError).toBe(true);
    expect(replies[3].result.content[0].text).toContain("exit 7");
  });
});

describe("native artifact site compatibility", () => {
  beforeAll(async () => {
    const tarball = join(dir, "site.tgz");
    const packed = await run(
      [process.execPath, ...guards, "pm", "pack", "--ignore-scripts", "--filename", tarball],
      { cwd: join(root, "packages/site") },
    );
    expect(packed.code).toBe(0);
    const host = join(dir, "site-dependency-host");
    await Bun.write(
      join(host, "package.json"),
      JSON.stringify({
        private: true,
        dependencies: { "@lariocpt/crust-site": `file:${tarball}` },
      }),
    );
    const added = await run(
      // Unlike the dependency-free native archive, site needs registry dependencies.
      [process.execPath, ...guards, "install", "--ignore-scripts"],
      { cwd: host, timeoutMs: 120_000 },
    );
    if (added.code !== 0) {
      throw new Error(
        `site fixture install failed (${added.code})\n${added.stdout}${added.stderr}`,
      );
    }
    installedSite = join(host, "node_modules/@lariocpt/crust-site");
  }, 150_000);

  async function siteProject(name: string, dependency = true): Promise<string> {
    const cwd = join(dir, name);
    await cp(join(root, "packages/site/tests/fixtures/docs-example"), cwd, {
      recursive: true,
    });
    await Bun.write(
      join(cwd, "package.json"),
      JSON.stringify({
        private: true,
        devDependencies: { "@lariocpt/crust-site": "^0.4.2" },
      }),
    );
    const config = join(cwd, "site.config.ts");
    await Bun.write(
      config,
      (await Bun.file(config).text()).replaceAll(
        '"../../../src/index.ts"',
        '"@lariocpt/crust-site"',
      ),
    );
    if (dependency) {
      await mkdir(join(cwd, "node_modules/@lariocpt"), { recursive: true });
      await symlink(installedSite, join(cwd, "node_modules/@lariocpt/crust-site"), "dir");
    }
    return cwd;
  }

  test("native artifact declares only the canonical optional site peer", async () => {
    const pkg = await Bun.file(join(installed, "package.json")).json();
    expect(pkg.peerDependencies["@lariocpt/crust-site"]).toBe("^0.4.2");
    expect(pkg.peerDependenciesMeta["@lariocpt/crust-site"]).toEqual({ optional: true });
    expect(pkg.peerDependencies).not.toHaveProperty("@crust/site");
    expect(pkg.peerDependenciesMeta).not.toHaveProperty("@crust/site");
  });

  test("native artifact builds real assets with one config/layout HTML identity", async () => {
    const cwd = await siteProject("native-site-build");
    const config = join(cwd, "site.config.ts");
    await Bun.write(
      join(cwd, "layout.ts"),
      'import {html} from "@lariocpt/crust-site";\nexport const badge = html`<aside>shared-layout-brand</aside>`;\n',
    );
    await Bun.write(
      config,
      `import {badge} from "./layout.ts";\n${(await Bun.file(config).text()).replace(
        "<footer>",
        `\${badge}<footer>`,
      )}`,
    );
    const result = await cli(["site", "build", config], { cwd: project });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain("using project @lariocpt/crust-site");
    expect(result.stdout).toContain("built 2 pages");
    const html = await Bun.file(join(cwd, "dist/index.html")).text();
    expect(html).toContain("<title>Home</title>");
    expect(html).toContain("<aside>shared-layout-brand</aside>");
    const assets = await readdir(join(cwd, "dist/assets"));
    expect(assets.some((name) => /^main-.+\.js$/.test(name))).toBe(true);
    expect(assets.some((name) => /^site-.+\.css$/.test(name))).toBe(true);
  });

  test("native artifact rejects a layout from another HTML module instance", async () => {
    const cwd = await siteProject("native-site-conflicting-brand");
    const config = join(cwd, "site.config.ts");
    await Bun.write(
      config,
      (await Bun.file(config).text()).replace(
        'import { defineSite, html } from "@lariocpt/crust-site";',
        `import { defineSite } from "@lariocpt/crust-site";\nimport { html } from ${JSON.stringify(join(root, "packages/site/src/index.ts"))};`,
      ),
    );
    const result = await cli(["site", "build", config]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("render.bad-result");
    expect(result.stdout).not.toContain("built ");
    expect(await Bun.file(join(cwd, "dist/index.html")).exists()).toBe(false);
  });

  test("native artifact enforces the project's declared site version range", async () => {
    const cwd = await siteProject("native-site-declared-range");
    await Bun.write(
      join(cwd, "package.json"),
      JSON.stringify({ devDependencies: { "@lariocpt/crust-site": "^0.5.0" } }),
    );
    const result = await cli(["site", "build", join(cwd, "site.config.ts")]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("does not satisfy ^0.5.0");
    expect(await Bun.file(join(cwd, "dist/index.html")).exists()).toBe(false);
  });

  test("native artifact resolves a hoisted workspace peer from the config, not cwd", async () => {
    const workspace = join(dir, "native-site-workspace");
    const cwd = await siteProject("native-site-workspace/apps/docs", false);
    await Bun.write(
      join(workspace, "package.json"),
      JSON.stringify({ private: true, workspaces: ["apps/*"] }),
    );
    await mkdir(join(workspace, "node_modules/@lariocpt"), { recursive: true });
    await symlink(installedSite, join(workspace, "node_modules/@lariocpt/crust-site"), "dir");
    const result = await cli(["site", "build", join(cwd, "site.config.ts")]);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain("using project @lariocpt/crust-site");
    expect(await Bun.file(join(cwd, "dist/index.html")).exists()).toBe(true);
  });

  for (const [name, changes, diagnostic] of [
    ["identity", { name: "@crust/site" }, "incompatible project"],
    ["version", { version: "9.0.0" }, "incompatible project"],
    ["adapter", { crust: { siteAdapter: 999 } }, "incompatible project"],
    ["engine", { engines: { bun: ">=99" } }, "requires Bun"],
    ["entry", { bin: { "crust-site": "./missing.ts" } }, "broken project"],
  ] as const) {
    test(`native artifact rejects incompatible site ${name} before running its CLI`, async () => {
      const cwd = await siteProject(`native-site-invalid-${name}`, false);
      const target = join(cwd, "node_modules/@lariocpt/crust-site");
      const manifest = await Bun.file(join(installedSite, "package.json")).json();
      await Bun.write(join(target, "package.json"), JSON.stringify({ ...manifest, ...changes }));
      await Bun.write(
        join(target, "src/cli.ts"),
        'console.log("UNEXPECTED_SITE_EXECUTION"); process.exit(0);',
      );
      const result = await cli(["site", "build", join(cwd, "site.config.ts")]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(diagnostic);
      expect(result.stdout).not.toContain("UNEXPECTED_SITE_EXECUTION");
      expect(await Bun.file(join(cwd, "dist/index.html")).exists()).toBe(false);
    });
  }

  test("native artifact never falls back for missing or broken declared peers", async () => {
    const cwd = await siteProject("native-site-missing", false);
    const args = ["site", "build", join(cwd, "site.config.ts")];
    const missing = await cli(args);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("not installed");
    await mkdir(join(cwd, "node_modules/@lariocpt"), { recursive: true });
    await symlink(join(dir, "nonexistent-site"), join(cwd, "node_modules/@lariocpt/crust-site"));
    const broken = await cli(args);
    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain("broken project");
    expect(await Bun.file(join(cwd, "dist/index.html")).exists()).toBe(false);
  });

  test("native artifact dev restarts on config edits and stops its worker", async () => {
    const cwd = await siteProject("native-site-dev");
    const config = join(cwd, "site.config.ts");
    await Bun.write(
      config,
      `if (process.env.CRUST_SITE_DEV_WORKER !== "1") throw new Error("Expected dev worker");
console.error("NATIVE_WORKER_PROBE " + JSON.stringify({pid: process.pid, args: process.execArgv}));
${await Bun.file(config).text()}`,
    );
    const child = Bun.spawn(
      [process.execPath, ...guards, "--no-install", command, "site", "dev", config],
      {
        cwd,
        env: { ...process.env, CRUST_CONFIG: "/dev/null", NODE_PATH: "" },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        detached: true,
      },
    );
    let output = "";
    let errors = "";
    const pump = async (stream: ReadableStream<Uint8Array>, append: (text: string) => void) => {
      for await (const part of stream) append(new TextDecoder().decode(part));
    };
    const streams = [
      pump(child.stdout, (text) => {
        output += text;
      }),
      pump(child.stderr, (text) => {
        errors += text;
      }),
    ];
    const until = async (ready: () => boolean) => {
      const deadline = Date.now() + 10_000;
      while (!ready()) {
        if (Date.now() > deadline || child.exitCode !== null) {
          throw new Error(`native dev readiness failed: ${output}\n${errors}`);
        }
        await Bun.sleep(25);
      }
    };
    const workers = (text = errors): { pid: number; args: string[] }[] =>
      [...text.matchAll(/^NATIVE_WORKER_PROBE ([^\r\n]+)\r?\n/gm)].map((match) =>
        JSON.parse(match[1]),
      );
    const assertGuards = (worker: { pid: number; args: string[] }): void => {
      expect(worker.pid).not.toBe(child.pid);
      for (const flag of [...guards, "--no-install"]) expect(worker.args).toContain(flag);
    };
    try {
      const record = { pid: 123, args: [...guards, "--no-install"] };
      const probe = `NATIVE_WORKER_PROBE ${JSON.stringify(record)}`;
      expect(workers(probe.slice(0, -2))).toEqual([]);
      expect(workers(probe)).toEqual([]);
      expect(workers(`${probe}\n${probe.slice(0, -2)}`)).toEqual([record]);
      expect(workers(`${probe}\r\n`)).toEqual([record]);
      await until(() => /http:\/\/[^\s]+/.test(output) && workers().length > 0);
      const firstWorker = workers()[0];
      assertGuards(firstWorker);
      const first = output.match(/http:\/\/[^\s]+/)?.[0] as string;
      expect((await fetch(first)).status).toBe(200);
      await Bun.write(config, `${await Bun.file(config).text()}\n// native restart probe\n`);
      await until(
        () =>
          (output.match(/http:\/\/[^\s]+/g) ?? []).length >= 2 &&
          workers().some((worker) => worker.pid !== firstWorker.pid),
      );
      const restartedWorker = workers().find((worker) => worker.pid !== firstWorker.pid);
      expect(restartedWorker).toBeDefined();
      assertGuards(restartedWorker as { pid: number; args: string[] });
      expect(errors).toContain("restarting the dev worker");
      const urls = output.match(/http:\/\/[^\s]+/g) ?? [];
      expect((await fetch(urls.at(-1) as string)).status).toBe(200);
      child.kill("SIGTERM");
      expect(await Promise.race([child.exited, Bun.sleep(5_000).then(() => -1)])).toBe(143);
      await Promise.all(streams);
      for (const url of urls) await expect(fetch(url)).rejects.toThrow();
    } finally {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // The process group already stopped.
      }
      await child.exited;
      await Promise.all(streams);
    }
  }, 30_000);
});
