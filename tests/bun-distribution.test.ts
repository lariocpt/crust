import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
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

async function run(
  argv: string[],
  options: { cwd?: string; stdin?: string; env?: Record<string, string> } = {},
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
  const timeout = setTimeout(() => proc.kill("SIGKILL"), 15_000);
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
  return run([command, ...args], options);
}

beforeAll(async () => {
  dir = realpathSync(await mkdtemp(join(tmpdir(), "crust-bun-package-")));
  project = join(dir, "consumer");
  await mkdir(project);
  const tarball = process.env.CRUST_BUN_TEST_TARBALL ?? join(dir, "crust-bun.tgz");
  if (!process.env.CRUST_BUN_TEST_TARBALL) {
    stage = await buildBunPackage(join(dir, "stage"));
    const packed = await run(
      [process.execPath, "pm", "pack", "--ignore-scripts", "--filename", tarball],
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
  const added = await run([process.execPath, "install", "--ignore-scripts", "--offline"]);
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

  test("the installed bin runs directly and reports the source stamp and running runtime", async () => {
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
