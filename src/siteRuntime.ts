import { existsSync, lstatSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export interface SiteSelection {
  root: string;
  cli: string;
  version: string;
  origin: "project" | "bundled";
}

interface Manifest {
  name?: string;
  version?: string;
  bin?: string | Record<string, string>;
  engines?: { bun?: string };
  crust?: { siteAdapter?: number };
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

let nativeSite: { bundledSite?: string } | undefined;

/** Only native edition entries enable execution; compiled entries retain the redirect. */
export function setSiteRuntime(options: { bundledSite?: string } = {}): void {
  nativeSite = options;
}

export function siteRuntime(): typeof nativeSite {
  return nativeSite;
}

async function manifestAt(dir: string): Promise<Manifest | undefined> {
  const file = Bun.file(join(dir, "package.json"));
  if (!(await file.exists())) return undefined;
  try {
    return await file.json();
  } catch (error) {
    throw new Error(`site: cannot read ${file.name}: ${String(error)}`);
  }
}

function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function declaration(manifest: Manifest): string | undefined {
  return (
    manifest.dependencies?.["@lariocpt/crust-site"] ??
    manifest.devDependencies?.["@lariocpt/crust-site"] ??
    manifest.optionalDependencies?.["@lariocpt/crust-site"] ??
    manifest.peerDependencies?.["@lariocpt/crust-site"]
  );
}

/** Find the package owning the config, and a matching workspace root if any. */
async function projectContext(configDir: string): Promise<{
  boundary: string;
  declarations: string[];
}> {
  const chain: { dir: string; manifest: Manifest }[] = [];
  let gitRoot: string | undefined;
  for (let dir = configDir; ; dir = dirname(dir)) {
    const manifest = await manifestAt(dir);
    if (manifest) chain.push({ dir, manifest });
    if (!gitRoot && existsSync(join(dir, ".git"))) gitRoot = dir;
    if (dirname(dir) === dir) break;
  }
  const owner = chain[0];
  let boundary = owner?.dir ?? gitRoot ?? configDir;
  const declarations: string[] = [];
  if (owner) {
    const requested = declaration(owner.manifest);
    if (requested) declarations.push(requested);
    for (const ancestor of chain.slice(1)) {
      const ws = ancestor.manifest.workspaces;
      const patterns = Array.isArray(ws) ? ws : ws?.packages;
      const member = relative(ancestor.dir, owner.dir).replaceAll("\\", "/");
      if (!patterns?.some((pattern) => new Bun.Glob(pattern).match(member))) continue;
      boundary = ancestor.dir;
      const requested = declaration(ancestor.manifest);
      if (requested) declarations.push(requested);
      break;
    }
  }
  return { boundary, declarations };
}

async function validateSelection(
  path: string,
  origin: SiteSelection["origin"],
  requested: string[],
): Promise<SiteSelection> {
  let root: string;
  try {
    root = realpathSync(path);
  } catch {
    throw new Error(
      `site: broken ${origin} @lariocpt/crust-site installation at ${path}; reinstall it`,
    );
  }
  const pkg = await manifestAt(root);
  const version = pkg?.version ?? "";
  if (
    pkg?.name !== "@lariocpt/crust-site" ||
    !Bun.semver.satisfies(version, "^0.4.2") ||
    pkg.crust?.siteAdapter !== 1
  ) {
    throw new Error(
      `site: incompatible ${origin} @lariocpt/crust-site ${version || "(unknown version)"}; ` +
        "requires ^0.4.2 with crust.siteAdapter=1. Update the package; bundled fallback is not used",
    );
  }
  for (const range of requested) {
    // Bare workspace selectors express linkage; explicit workspace ranges
    // still constrain the installed version.
    if (/^(file:|link:)/.test(range) || /^workspace:[*^~]$/.test(range)) continue;
    const constraint = range.replace(/^workspace:/, "");
    if (!Bun.semver.satisfies(version, constraint)) {
      throw new Error(
        `site: installed @lariocpt/crust-site ${version} does not satisfy ${range}; reinstall it`,
      );
    }
  }
  const engine = pkg.engines?.bun ?? ">=1.4";
  if (!Bun.semver.satisfies(Bun.version, engine)) {
    throw new Error(
      `site: @lariocpt/crust-site ${version} requires Bun ${engine}; running ${Bun.version}`,
    );
  }
  const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.["crust-site"];
  const cli = bin && resolve(root, bin);
  if (!cli || !existsSync(cli)) {
    throw new Error(`site: broken ${origin} @lariocpt/crust-site CLI; reinstall it`);
  }
  return { root, cli, version, origin };
}

export async function selectSite(configFile: string, bundledSite?: string): Promise<SiteSelection> {
  const supplied = resolve(configFile);
  if (!(await Bun.file(supplied).exists())) throw new Error(`site: config not found: ${supplied}`);
  const config = realpathSync(supplied);
  const configDir = dirname(config);
  const { boundary, declarations } = await projectContext(configDir);
  for (let dir = configDir; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules/@lariocpt/crust-site");
    if (present(candidate)) return validateSelection(candidate, "project", declarations);
    if (dir === boundary || dirname(dir) === dir) break;
  }
  if (declarations.length) {
    throw new Error(
      "site: project declares @lariocpt/crust-site but it is not installed; install project dependencies. " +
        "Bundled fallback is not used",
    );
  }
  if (bundledSite) return validateSelection(bundledSite, "bundled", []);
  throw new Error(
    "site: @lariocpt/crust-site is not installed in this project; run bun add -d @lariocpt/crust-site " +
      "or use @lariocpt/crust-loaded",
  );
}

/** NODE_PATH exposes ONLY the chosen public package, not loaded's dependency tree. */
export async function withSiteBridge<T>(
  selected: SiteSelection,
  run: (env: Record<string, string | undefined>) => Promise<T>,
): Promise<T> {
  const bridge = await mkdtemp(join(tmpdir(), "crust-site-api-"));
  try {
    await mkdir(join(bridge, "@lariocpt"));
    await symlink(selected.root, join(bridge, "@lariocpt/crust-site"), "dir");
    return await run({ ...process.env, NODE_PATH: bridge });
  } finally {
    await rm(bridge, { recursive: true, force: true });
  }
}

export async function runNativeSite(
  command: "build" | "dev",
  configFile: string,
  bundledSite?: string,
): Promise<number> {
  const selected = await selectSite(configFile, bundledSite);
  const config = realpathSync(resolve(configFile));
  process.stderr.write(`site: using ${selected.origin} @lariocpt/crust-site ${selected.version}\n`);
  return withSiteBridge(selected, async (env) => {
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        "--config=/dev/null",
        "--no-install",
        selected.cli,
        command,
        config,
      ],
      {
        env: { ...env, CRUST_SITE_NO_INSTALL: "1" },
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    const onInt = (): void => child.kill("SIGINT");
    const onTerm = (): void => child.kill("SIGTERM");
    process.on("SIGINT", onInt);
    process.on("SIGTERM", onTerm);
    try {
      return await child.exited;
    } finally {
      process.off("SIGINT", onInt);
      process.off("SIGTERM", onTerm);
      child.kill();
    }
  });
}
