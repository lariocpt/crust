import { existsSync, realpathSync } from "node:fs";
import { chmod, copyFile, cp, mkdir, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { EMBEDDED_SKILLS } from "../../src/skillsData";

const root = resolve(import.meta.dir, "../..");
export const LOADED_BUN_VERSION = "1.4.4";

function packageRoot(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(dir) === dir) throw new Error(`missing locked dependency ${name} from ${from}`);
  }
}

export async function buildLoadedPackage(
  destination = join(root, "out/crust-loaded"),
): Promise<string> {
  if (Bun.version !== LOADED_BUN_VERSION) {
    throw new Error(`loaded requires pinned Bun ${LOADED_BUN_VERSION}; running ${Bun.version}`);
  }
  if (!["linux", "darwin"].includes(process.platform))
    throw new Error("unsupported loaded platform");
  const out = resolve(destination);
  if (existsSync(out)) throw new Error(`refusing to overwrite immutable loaded directory: ${out}`);
  const source = await Bun.file(join(root, "package.json")).json();
  const packages: { name: string; version: string; path: string }[] = [];
  const copyPackage = async (from: string, to: string, ancestors: Set<string>): Promise<void> => {
    const pkg = await Bun.file(join(from, "package.json")).json();
    if (ancestors.has(`${pkg.name}@${pkg.version}`)) {
      throw new Error(`dependency cycle requires explicit packaging support: ${pkg.name}`);
    }
    const next = new Set(ancestors).add(`${pkg.name}@${pkg.version}`);
    await cp(from, to, {
      recursive: true,
      dereference: true,
      filter: (path) => {
        const part = relative(from, path).split("/");
        return !part.some((name) =>
          ["node_modules", ".git", ".crust", "tests", "out", ".DS_Store"].includes(name),
        );
      },
    });
    packages.push({ name: pkg.name, version: pkg.version, path: relative(out, to) });
    for (const name of Object.keys(pkg.dependencies ?? {})) {
      await copyPackage(packageRoot(name, from), join(to, "node_modules", name), next);
    }
    for (const name of Object.keys(pkg.optionalDependencies ?? {})) {
      let optional: string;
      try {
        optional = packageRoot(name, from);
      } catch {
        continue;
      }
      await copyPackage(optional, join(to, "node_modules", name), next);
    }
  };
  await mkdir(join(out, "runtime"), { recursive: true });
  await copyFile(process.execPath, join(out, "runtime/bun"));
  await chmod(join(out, "runtime/bun"), 0o755);
  await cp(join(import.meta.dir, "BUN-NOTICE.md"), join(out, "runtime/BUN-NOTICE.md"));
  if (process.env.CRUST_BUN_REDISTRIBUTION_DIR) {
    await cp(process.env.CRUST_BUN_REDISTRIBUTION_DIR, join(out, "runtime/licenses"), {
      recursive: true,
      dereference: true,
    });
  }
  await copyPackage(
    join(root, "packages/site"),
    join(out, "app/node_modules/@lariocpt/crust-site"),
    new Set(),
  );
  await copyPackage(packageRoot("mongodb", root), join(out, "app/node_modules/mongodb"), new Set());
  const built = await Bun.build({
    entrypoints: [join(root, "src/index-loaded.ts")],
    outdir: join(out, "app"),
    naming: "crust.js",
    target: "bun",
    format: "esm",
    minify: true,
    external: ["mongodb"],
  });
  if (!built.success) throw new AggregateError(built.logs, "loaded build failed");
  await Bun.write(join(out, "app/package.json"), '{"private":true,"type":"module"}\n');
  await Bun.write(
    join(out, "bin/crust"),
    `#!/bin/sh
set -eu
entry=$0
while [ -L "$entry" ]; do
  base=$(CDPATH= cd -P -- "$(dirname -- "$entry")" && pwd)
  link=$(readlink "$entry")
  case "$link" in /*) entry=$link ;; *) entry=$base/$link ;; esac
done
base=$(CDPATH= cd -P -- "$(dirname -- "$entry")/.." && pwd)
exec "$base/runtime/bun" --no-install "$base/app/crust.js" "$@"
`,
  );
  await chmod(join(out, "bin/crust"), 0o755);
  await Bun.write(join(out, "LICENSE"), Bun.file(join(root, "LICENSE")));
  await Bun.write(join(out, "README.md"), Bun.file(join(import.meta.dir, "README.md")));
  for (const skill of EMBEDDED_SKILLS) {
    await Bun.write(join(out, "skills", skill.name, "SKILL.md"), skill.content);
  }
  const files: Record<string, string> = {};
  const inventory = async (dir: string): Promise<void> => {
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await inventory(path);
      else if (entry.isFile()) {
        files[relative(out, path)] = new Bun.CryptoHasher("sha256")
          .update(await Bun.file(path).arrayBuffer())
          .digest("hex");
      } else {
        throw new Error(`unsupported loaded artifact member: ${path}`);
      }
    }
  };
  await inventory(out);
  await Bun.write(
    join(out, "versions.json"),
    `${JSON.stringify(
      {
        edition: "loaded",
        version: source.version,
        gitCommit: source.gitCommit,
        bun: Bun.version,
        platform: `${process.platform}-${process.arch}`,
        packages,
        files,
      },
      null,
      2,
    )}\n`,
  );
  return out;
}

if (import.meta.main) console.log(await buildLoadedPackage(process.argv[2]));
