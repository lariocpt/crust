import { afterEach, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { selectSite, withSiteBridge } from "../src/siteRuntime";

const site = resolve(import.meta.dir, "../packages/site");
const dirs: string[] = [];

async function project(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "crust site consumer "));
  dirs.push(dir);
  await Bun.write(join(dir, "package.json"), '{"private":true}');
  await Bun.write(join(dir, "site.config.ts"), "export default {};");
  return dir;
}

async function local(dir: string): Promise<void> {
  await mkdir(join(dir, "node_modules/@lariocpt"), { recursive: true });
  await symlink(site, join(dir, "node_modules/@lariocpt/crust-site"), "dir");
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

test("strict selection uses the config project, not cwd, and prefers its canonical package", async () => {
  const dir = await project();
  await local(dir);
  const result = await selectSite(join(dir, "site.config.ts"), "/missing/bundled/site");
  expect(result.origin).toBe("project");
  expect(result.root).toBe(site);
});

test("symlinked config selects its actual owning project", async () => {
  const dir = await project();
  const other = await project();
  await local(dir);
  await rm(join(other, "site.config.ts"));
  await symlink(join(dir, "site.config.ts"), join(other, "site.config.ts"));
  expect((await selectSite(join(other, "site.config.ts"))).root).toBe(site);
});

test("no selection allows bundled fallback; native without one fails", async () => {
  const dir = await project();
  expect((await selectSite(join(dir, "site.config.ts"), site)).origin).toBe("bundled");
  await expect(selectSite(join(dir, "site.config.ts"))).rejects.toThrow("bun add -d");
});

test("a declared but missing dependency never falls back", async () => {
  const dir = await project();
  await Bun.write(
    join(dir, "package.json"),
    '{"devDependencies":{"@lariocpt/crust-site":"^0.4.2"}}',
  );
  await expect(selectSite(join(dir, "site.config.ts"), site)).rejects.toThrow("not installed");
});

test("broken symlinks and incompatible packages never fall back", async () => {
  const dir = await project();
  await mkdir(join(dir, "node_modules/@lariocpt"), { recursive: true });
  const path = join(dir, "node_modules/@lariocpt/crust-site");
  await symlink(join(dir, "missing"), path);
  await expect(selectSite(join(dir, "site.config.ts"), site)).rejects.toThrow("broken project");
  await rm(path);
  await Bun.write(join(path, "package.json"), '{"name":"@lariocpt/crust-site","version":"9.0.0"}');
  await expect(selectSite(join(dir, "site.config.ts"), site)).rejects.toThrow(
    "incompatible project",
  );
});

test("workspace declarations and hoisted package selection are respected", async () => {
  const dir = await project();
  await Bun.write(join(dir, "package.json"), '{"workspaces":["apps/*"]}');
  const member = join(dir, "apps/docs");
  await Bun.write(
    join(member, "package.json"),
    '{"name":"docs","devDependencies":{"@lariocpt/crust-site":"^0.4.2"}}',
  );
  await Bun.write(join(member, "site.config.ts"), "export default {};");
  await expect(selectSite(join(member, "site.config.ts"), site)).rejects.toThrow("not installed");
  await local(dir);
  expect((await selectSite(join(member, "site.config.ts"), site)).origin).toBe("project");
  await Bun.write(
    join(member, "package.json"),
    '{"name":"docs","devDependencies":{"@lariocpt/crust-site":"workspace:^0.5.0"}}',
  );
  await expect(selectSite(join(member, "site.config.ts"), site)).rejects.toThrow(
    "does not satisfy",
  );
});

test("unsupported Bun requirements fail before executing project code", async () => {
  const dir = await project();
  const path = join(dir, "node_modules/@lariocpt/crust-site");
  await cp(site, path, { recursive: true });
  const pkg = await Bun.file(join(path, "package.json")).json();
  pkg.engines.bun = ">=99";
  await Bun.write(join(path, "package.json"), JSON.stringify(pkg));
  await expect(selectSite(join(dir, "site.config.ts"), site)).rejects.toThrow("requires Bun");
});

test("external config and separate layout share the selected HTML brand via the narrow bridge", async () => {
  const dir = await project();
  await Bun.write(join(dir, "layout.ts"), 'export {html} from "@lariocpt/crust-site";');
  await Bun.write(
    join(dir, "probe.ts"),
    `import {html} from "@lariocpt/crust-site";
import {html as layoutHtml} from "./layout.ts";
import {isHtml} from ${JSON.stringify(join(site, "src/html.ts"))};
if (html !== layoutHtml || !isHtml(layoutHtml(["<p>ok</p>"]))) throw new Error("identity lost");
try { await import("mongodb"); throw new Error("private driver leaked"); }
catch(e) { if (String(e).includes("private driver leaked")) throw e; }
console.log("shared-brand; private dependencies hidden");`,
  );
  const selected = await selectSite(join(dir, "site.config.ts"), site);
  const result = await withSiteBridge(selected, async (env) => {
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        "--config=/dev/null",
        "--no-install",
        join(dir, "probe.ts"),
      ],
      { cwd: dir, env, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { stdout, stderr, code };
  });
  expect(result).toEqual({
    code: 0,
    stdout: "shared-brand; private dependencies hidden\n",
    stderr: "",
  });
});
