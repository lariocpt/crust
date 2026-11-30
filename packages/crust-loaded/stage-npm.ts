import { chmod, cp, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { EMBEDDED_SKILLS } from "../../src/skillsData";

const root = resolve(import.meta.dir, "../..");

export async function stageLoadedNpm(destination = join(root, "out/npm-loaded")): Promise<string> {
  const out = resolve(destination);
  const source = await Bun.file(join(root, "package.json")).json();
  const pkg = await Bun.file(join(import.meta.dir, "npm/package.json")).json();
  pkg.version = source.version;
  pkg.gitCommit = source.gitCommit;
  pkg.crust.source = process.env.CRUST_SOURCE ?? pkg.crust.source;
  await mkdir(join(out, "lib"), { recursive: true });
  await Bun.write(join(out, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  await cp(join(root, "npm/lib/install.mjs"), join(out, "lib/install.mjs"));
  await cp(join(import.meta.dir, "loaded-install.mjs"), join(out, "lib/loaded-install.mjs"));
  await cp(join(import.meta.dir, "README.md"), join(out, "README.md"));
  await cp(join(root, "LICENSE"), join(out, "LICENSE"));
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
if [ ! -x "$base/current/bin/crust" ]; then
  echo "crust-loaded is not installed. Run: node $base/lib/loaded-install.mjs" >&2
  exit 1
fi
exec "$base/current/bin/crust" "$@"
`,
  );
  await chmod(join(out, "bin/crust"), 0o755);
  for (const skill of EMBEDDED_SKILLS) {
    await Bun.write(join(out, "skills", skill.name, "SKILL.md"), skill.content);
  }
  return out;
}

if (import.meta.main) console.log(await stageLoadedNpm(process.argv[2]));
