import { existsSync } from "node:fs";
import { readdir, realpath } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

async function command(argv: string[], cwd: string): Promise<string> {
  const child = Bun.spawn(argv, { cwd, stdout: "pipe", stderr: "pipe" });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (code !== 0 || /\bSKIPPED\b/i.test(`${stdout}\n${stderr}`)) {
    throw new Error(`release readiness failed: ${argv.join(" ")}\n${stdout}\n${stderr}`);
  }
  return stdout;
}

export async function validateRedistribution(directory: string): Promise<void> {
  const dir = await realpath(directory);
  const review = await Bun.file(join(dir, "review.json")).json();
  if (
    review.bun !== "1.4.4" ||
    typeof review.reviewedBy !== "string" || !review.reviewedBy.trim() ||
    typeof review.sourceProvision !== "string" || !review.sourceProvision.trim() ||
    !review.files || typeof review.files !== "object" || Array.isArray(review.files)
  ) {
    throw new Error("redistribution review must identify Bun 1.4.4, reviewer, sourceProvision and file hashes");
  }
  for (const required of ["LICENSE.md", "SOURCE-PROVISION.md"]) {
    if (!review.files[required]) throw new Error(`missing reviewed redistribution material: ${required}`);
  }
  let licenses = 0;
  const seen = new Set<string>();
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const file = join(current, entry.name);
      const key = relative(dir, file).replaceAll("\\", "/");
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) {
        if (key === "review.json") continue;
        const hash = new Bun.CryptoHasher("sha256")
          .update(await Bun.file(file).arrayBuffer())
          .digest("hex");
        if (review.files[key] !== hash) throw new Error(`unreviewed redistribution file: ${key}`);
        if (key.startsWith("LICENSES/")) licenses++;
        seen.add(key);
      } else throw new Error(`redistribution material cannot be a symlink or special file: ${key}`);
    }
  };
  await walk(dir);
  if (!licenses) throw new Error("reviewed LICENSES/ texts are required");
  if (Object.keys(review.files).some((key) => !seen.has(key))) {
    throw new Error("redistribution review references missing files");
  }
}

export async function releaseReadiness(): Promise<void> {
  const website = process.env.CRUST_WEBSITE_DIR;
  const commit = process.env.CRUST_WEBSITE_COMMIT;
  const materials = process.env.CRUST_BUN_REDISTRIBUTION_DIR;
  const binary = process.env.CRUST_RELEASE_CHECK_BINARY;
  if (!website || !commit || !materials || !binary) {
    throw new Error(
      "set CRUST_WEBSITE_DIR, CRUST_WEBSITE_COMMIT (full SHA), " +
      "CRUST_BUN_REDISTRIBUTION_DIR and CRUST_RELEASE_CHECK_BINARY; publication is blocked",
    );
  }
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("website readiness requires an exact full commit SHA");
  const dir = await realpath(website);
  const actual = (await command(["git", "rev-parse", "HEAD"], dir)).trim();
  if (actual !== commit) throw new Error("website checkout does not match approved commit");
  if ((await command(["git", "status", "--porcelain", "--untracked-files=normal"], dir)).trim()) {
    throw new Error("website checkout is dirty; commit and review its edition documentation first");
  }
  await validateRedistribution(materials);
  const pages = [
    "src/pages/docs/binary-vs-npm.mdx",
    "src/pages/docs/npm-packages.mdx",
    "src/pages/docs/mcp.mdx",
    "src/pages/docs/site/intro.mdx",
    "src/pages/docs/agent-skills/cli.mdx",
    "src/pages/docs/agent-skills/mcp.mdx",
    "src/pages/docs/agent-skills/index.mdx",
  ];
  for (const page of pages) {
    const text = await Bun.file(join(dir, page)).text();
    if (!/loaded/i.test(text) || !/(native|crust-bun)/i.test(text)) {
      throw new Error(`website editions not documented: ${page}`);
    }
  }
  if (!existsSync(resolve(binary))) throw new Error("release check binary is missing");
  await command([process.execPath, "run", "build"], dir);
  await command([process.execPath, "scripts/lint-examples.mjs", resolve(binary)], dir);
  await command([process.execPath, "scripts/lint-site-examples.mjs", join(root, "packages/site")], dir);
  await command([process.execPath, "scripts/check-links.mjs"], dir);
  console.log(`release readiness verified: website ${commit}; Bun 1.4.4 redistribution reviewed`);
}

if (import.meta.main) {
  await releaseReadiness();
}
