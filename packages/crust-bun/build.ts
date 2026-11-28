import { chmod, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { EMBEDDED_SKILLS } from "../../src/skillsData";

const root = resolve(import.meta.dir, "../..");

/** Build a publishable package, not a compiled executable or a source-tree shim. */
export async function buildBunPackage(destination = join(root, "out/crust-bun")): Promise<string> {
  const outdir = resolve(destination);
  const source = await Bun.file(join(root, "package.json")).json();
  const manifest = await Bun.file(join(import.meta.dir, "package.json")).json();
  const result = await Bun.build({
    entrypoints: [join(root, "src/index-bun.ts")],
    outdir: join(outdir, "dist"),
    naming: "crust.js",
    target: "bun",
    format: "esm",
    minify: true,
    // Keep the optional driver out of the clean bundle, even if installed for development.
    external: ["mongodb"],
  });
  if (!result.success) throw new AggregateError(result.logs, "Bun-native crust build failed");
  await chmod(join(outdir, "dist/crust.js"), 0o755);

  manifest.version = source.version;
  manifest.gitCommit = source.gitCommit ?? "dev";
  // Build tooling lives in the checkout, never in the published CLI package.
  delete manifest.scripts;
  await Bun.write(join(outdir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await Bun.write(join(outdir, "README.md"), Bun.file(join(import.meta.dir, "README.md")));
  await Bun.write(join(outdir, "LICENSE"), Bun.file(join(root, "LICENSE")));
  for (const skill of EMBEDDED_SKILLS) {
    const dir = join(outdir, "skills", skill.name);
    await mkdir(dir, { recursive: true });
    await Bun.write(join(dir, "SKILL.md"), skill.content);
  }
  return outdir;
}

if (import.meta.main) {
  if (process.argv.length > 3) throw new Error("usage: bun build.ts [staging-directory]");
  console.log(await buildBunPackage(process.argv[2]));
}
