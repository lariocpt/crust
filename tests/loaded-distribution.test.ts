import { afterAll, beforeAll, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readlink, rename, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildLoadedPackage } from "../packages/crust-loaded/build";
import { stageLoadedNpm } from "../packages/crust-loaded/stage-npm";

let dir: string;
let loaded: string;
let project: string;
let tools: string;
const root = resolve(import.meta.dir, "..");

async function run(args: string[], stdin?: string, env: Record<string, string> = {}) {
  const child = Bun.spawn([join(loaded, "bin/crust"), ...args], {
    cwd: project,
    env: {
      ...process.env,
      ...env,
      PATH: tools,
      NODE_PATH: "",
      CRUST_CONFIG: "/dev/null",
      CRUST_GLOBAL_PREFIX: join(dir, "no-globals"),
    },
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
    stdout: "pipe",
    stderr: "pipe",
    detached: true,
  });
  const timeout = setTimeout(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill();
    }
  }, 15_000);
  try {
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { code, stdout, stderr };
  } finally {
    clearTimeout(timeout);
  }
}

beforeAll(async () => {
  dir = realpathSync(await mkdtemp(join(tmpdir(), "crust loaded consumer ")));
  loaded = await buildLoadedPackage(join(dir, "original"));
  await rename(loaded, join(dir, "moved artifact"));
  loaded = join(dir, "moved artifact");
  tools = join(dir, "tools");
  await mkdir(tools);
  for (const command of ["dirname", "readlink", "sh"]) {
    const executable = Bun.which(command);
    if (!executable) throw new Error(`test needs ${command}`);
    await symlink(executable, join(tools, command));
  }
  project = join(dir, "project");
  await cp(join(root, "packages/site/tests/fixtures/docs-example"), project, { recursive: true });
  await Bun.write(join(project, "package.json"), '{"private":true}');
  const config = join(project, "site.config.ts");
  await Bun.write(
    config,
    (await Bun.file(config).text()).replaceAll('"../../../src/index.ts"', '"@lariocpt/crust-site"'),
  );
}, 60_000);

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

test("loaded runs after relocation without system Bun, Node or npm", async () => {
  const result = await run(["--build-info"]);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout).bun).toBe("1.4.4");
  expect(result.stderr).toBe("");
  const pipeline = await run(["-c", "range(1,2) | (n => n * 7)"]);
  expect(pipeline).toEqual({ code: 0, stdout: "7\n14\n", stderr: "" });
});

test("loaded inventory hashes every shipped file and records the full required closure", async () => {
  const inventory = await Bun.file(join(loaded, "versions.json")).json();
  expect(inventory.edition).toBe("loaded");
  expect(inventory.packages.map((pkg: { name: string }) => pkg.name)).toContain("bson");
  expect(inventory.packages.map((pkg: { name: string }) => pkg.name)).toContain("markdown-it");
  for (const [path, expected] of Object.entries(inventory.files)) {
    const hash = new Bun.CryptoHasher("sha256")
      .update(await readFile(join(loaded, path)))
      .digest("hex");
    expect(hash).toBe(expected as string);
  }
});

test("loaded builds an external site's real CSS and browser assets using fallback", async () => {
  const result = await run(["site", "build", join(project, "site.config.ts")]);
  expect(result.code).toBe(0);
  expect(result.stderr).toContain("using bundled @lariocpt/crust-site");
  expect(result.stdout).toContain("built 2 pages");
  expect(await Bun.file(join(project, "dist/index.html")).text()).toContain("<title>Home</title>");
  expect(await Bun.file(join(project, "dist/assets/main-8f1a92802d4c9533.js")).exists()).toBe(true);
});

test("loaded prefers installed project site over its bundled copy", async () => {
  const scope = join(project, "node_modules/@lariocpt");
  await mkdir(scope, { recursive: true });
  await symlink(join(root, "packages/site"), join(scope, "crust-site"), "dir");
  try {
    const result = await run(["site", "build", join(project, "site.config.ts")]);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain("using project @lariocpt/crust-site");
    expect(result.stderr).not.toContain("using bundled");
    expect(result.stdout).toContain("built 2 pages");
  } finally {
    await rm(join(project, "node_modules"), { recursive: true, force: true });
  }
});

test("a layout importing a conflicting HTML brand fails rather than passing", async () => {
  const config = join(project, "site.config.ts");
  const original = await Bun.file(config).text();
  await Bun.write(
    config,
    original.replace(
      'import { defineSite, html } from "@lariocpt/crust-site";',
      `import { defineSite } from "@lariocpt/crust-site";\nimport { html } from ${JSON.stringify(join(root, "packages/site/src/index.ts"))};`,
    ),
  );
  try {
    const result = await run(["site", "build", config]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("render.bad-result");
    expect(result.stdout).not.toContain("built ");
  } finally {
    await Bun.write(config, original);
  }
});

test("loaded driver reaches Mongo and fails honestly without a database", async () => {
  const result = await run(["-c", 'mongo "db.x.find({})"'], undefined, {
    MONGODB_URI: "mongodb://127.0.0.1:1/test?serverSelectionTimeoutMS=100&connectTimeoutMS=100",
  });
  expect(result.code).not.toBe(0);
  expect(result.stderr).not.toContain("install the mongo variant");
  expect(result.stderr).not.toContain("bun add mongodb");
  expect(result.stderr).toMatch(/connect|ECONNREFUSED|selection/i);
});

test("loaded skills install protects modified copies", async () => {
  const installed = await run(["skills", "install"]);
  expect(installed.code).toBe(0);
  const target = join(project, ".agents/skills/crust-site/SKILL.md");
  expect(await Bun.file(target).text()).toContain("project/workspace");
  await Bun.write(target, "# local changes\n");
  const again = await run(["skills", "install"]);
  expect(again.code).toBe(1);
  expect(await Bun.file(target).text()).toBe("# local changes\n");
  expect((await run(["skills", "install", "--force"])).code).toBe(0);
});

test("loaded site dev restarts on config edits and releases its port on SIGTERM", async () => {
  const child = Bun.spawn(
    [join(loaded, "bin/crust"), "site", "dev", join(project, "site.config.ts")],
    {
      cwd: project,
      env: { ...process.env, PATH: tools, NODE_PATH: "", CRUST_CONFIG: "/dev/null" },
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
  const until = async (condition: () => boolean) => {
    const deadline = Date.now() + 10_000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error(`dev readiness timeout: ${output}\n${errors}`);
      await Bun.sleep(25);
    }
  };
  const config = join(project, "site.config.ts");
  const original = await Bun.file(config).text();
  let urls: string[] = [];
  try {
    await until(() => /http:\/\/[^\s]+/.test(output));
    urls = output.match(/http:\/\/[^\s]+/g) ?? [];
    expect((await fetch(urls[0])).status).toBe(200);
    await Bun.write(config, `${original}\n// restart probe\n`);
    await until(() => (output.match(/http:\/\/[^\s]+/g) ?? []).length >= 2);
    urls = output.match(/http:\/\/[^\s]+/g) ?? [];
    expect(errors).toContain("restarting");
    expect((await fetch(urls.at(-1) as string)).status).toBe(200);
    child.kill("SIGTERM");
    const exit = await Promise.race([child.exited, Bun.sleep(5_000).then(() => -1)]);
    expect(exit).toBe(143);
    await Promise.all(streams);
    for (const url of urls) {
      await expect(fetch(url)).rejects.toThrow();
    }
  } finally {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      /* already stopped */
    }
    await child.exited;
    await Promise.all(streams);
    await Bun.write(config, original);
  }
}, 30_000);

test("declared missing project site fails through MCP per-call cwd without corrupting stdout", async () => {
  const missing = join(dir, "missing-project");
  await Bun.write(
    join(missing, "package.json"),
    '{"devDependencies":{"@lariocpt/crust-site":"^0.4.2"}}',
  );
  await Bun.write(join(missing, "site.config.ts"), "export default {};");
  const frames = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "loaded", version: "0" },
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
        arguments: { line: "site build", cwd: missing },
      },
    },
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "crust_run_line",
        arguments: { line: "site build", cwd: project },
      },
    },
  ];
  const result = await run(["mcp"], `${frames.map((frame) => JSON.stringify(frame)).join("\n")}\n`);
  expect(result.code).toBe(0);
  const replies = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(replies[1].result.tools).toHaveLength(16);
  expect(replies[2].result.isError).toBe(true);
  expect(replies[2].result.content[0].text).toContain("not installed");
  expect(replies[3].result.isError).toBeUndefined();
  expect(replies[3].result.content[0].text).toContain("built 2 pages");
});

test("loaded npm wrapper has no runtime lazy download and ships the shared installer", async () => {
  const stage = await stageLoadedNpm(join(dir, "npm"));
  const pkg = await Bun.file(join(stage, "package.json")).json();
  expect(pkg.crust.variant).toBe("loaded");
  expect(pkg.scripts.postinstall).toBe("node lib/loaded-install.mjs");
  expect(await Bun.file(join(stage, "lib/install.mjs")).text()).toBe(
    await Bun.file(join(root, "npm/lib/install.mjs")).text(),
  );
  const child = Bun.spawn([join(stage, "bin/crust"), "--version"], {
    env: { ...process.env, PATH: tools },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code).toBe(1);
  expect(stderr).toContain("node");
  expect(stderr).toContain("loaded-install.mjs");
});

test("loaded archive installation verifies before switching and rejects corrupt upgrades", async () => {
  const stage = await stageLoadedNpm(join(dir, "archive-npm"));
  const pkg = await Bun.file(join(stage, "package.json")).json();
  const base = pkg.version;
  pkg.version = `${base}-ci.1.abcdef0`;
  pkg.crust.source = "apps";
  await Bun.write(join(stage, "package.json"), JSON.stringify(pkg));
  const tree = join(dir, "archive-tree");
  await cp(loaded, tree, { recursive: true });
  const manifest = await Bun.file(join(tree, "versions.json")).json();
  manifest.version = `${base}+abcdef0`;
  await Bun.write(join(tree, "versions.json"), JSON.stringify(manifest));
  const tar = Bun.which("tar");
  if (!tar) throw new Error("archive integration requires tar");
  const archive = join(dir, "loaded.tar.gz");
  const pack = async () => {
    const proc = Bun.spawn([tar, "-czf", archive, "-C", tree, "."], {
      stdout: "ignore",
      stderr: "pipe",
    });
    expect(await proc.exited).toBe(0);
    return new Uint8Array(await Bun.file(archive).arrayBuffer());
  };
  let bytes = await pack();
  let digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  const asset = `crust-${process.platform}-${process.arch}-loaded.tar.gz`;
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/index.tsv") {
        return new Response(
          `tool\tcrust-loaded\t${base}+abcdef0\t${asset}\t${digest}\t${bytes.length}\tartifacts/${asset}\n`,
        );
      }
      return new Response(bytes);
    },
  });
  const install = async () => {
    const child = Bun.spawn([process.execPath, join(stage, "lib/loaded-install.mjs")], {
      env: { ...process.env, CRUST_SOURCE: "apps", CRUST_APPS_URL: server.url.toString() },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    return { code, stderr };
  };
  try {
    expect(await install()).toEqual({ code: 0, stderr: "" });
    const original = await readlink(join(stage, "current"));
    const child = Bun.spawn([join(stage, "bin/crust"), "--version"], {
      env: { ...process.env, PATH: tools },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(0);
    expect(await new Response(child.stdout).text()).toBe(`crust ${base}\n`);

    await Bun.write(join(tree, "app/crust.js"), "// tampered");
    bytes = await pack();
    digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    const failed = await install();
    expect(failed.code).not.toBe(0);
    expect(failed.stderr).toContain("integrity failure");
    expect(await readlink(join(stage, "current"))).toBe(original);
  } finally {
    server.stop(true);
  }
}, 60_000);
