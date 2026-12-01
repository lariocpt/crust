import { createHash } from "node:crypto";
import { resolve } from "node:path";

export const BUN_PACKAGE = "@lariocpt/crust-bun";

function parseVersion(version: string): { core: bigint[]; pre: string[] } {
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(
      version,
    );
  if (!match) throw new Error(`invalid release version: ${version}`);
  const pre = match[4]?.split(".") ?? [];
  if (pre.some((part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith("0"))) {
    throw new Error(`invalid release version: ${version}`);
  }
  return { core: match.slice(1, 4).map((part) => BigInt(part)), pre };
}

export function shouldPromote(version: string, current: unknown): boolean {
  const candidate = parseVersion(version);
  if (current === undefined) return true;
  if (typeof current !== "string") throw new Error("invalid registry channel version");
  const existing = parseVersion(current);
  for (let i = 0; i < 3; i++) {
    if (candidate.core[i] !== existing.core[i]) return candidate.core[i] > existing.core[i];
  }
  if (!candidate.pre.length || !existing.pre.length) {
    return !candidate.pre.length && existing.pre.length > 0;
  }
  for (let i = 0; i < Math.max(candidate.pre.length, existing.pre.length); i++) {
    const a = candidate.pre[i];
    const b = existing.pre[i];
    if (a === undefined) return false;
    if (b === undefined) return true;
    if (a === b) continue;
    const numericA = /^\d+$/.test(a);
    const numericB = /^\d+$/.test(b);
    if (numericA && numericB) return BigInt(a) > BigInt(b);
    if (numericA !== numericB) return !numericA;
    return a > b;
  }
  return false;
}

export function checkExisting(
  metadata: {
    name?: string;
    version?: string;
    gitCommit?: string;
    dist?: { integrity?: string };
  },
  version: string,
  commit: string,
  integrity: string,
): void {
  if (
    metadata.name !== BUN_PACKAGE ||
    metadata.version !== version ||
    metadata.gitCommit !== commit ||
    metadata.dist?.integrity !== integrity
  ) {
    throw new Error("existing publication differs from the verified package; refusing replacement");
  }
}

export function isMissingVersion(stdout: string): boolean {
  try {
    return JSON.parse(stdout).error?.code === "E404";
  } catch {
    return false;
  }
}

export async function checkRegistryExisting(
  metadata: Parameters<typeof checkExisting>[0],
  version: string,
  commit: string,
  integrity: string,
  registry: string,
  readManifest: () => Promise<{ name?: string; version?: string; gitCommit?: string }>,
): Promise<void> {
  if (registry === "https://npm.pkg.github.com" && metadata.gitCommit === undefined) {
    // GitHub strips custom manifest fields. An exact archive digest proves the
    // registry serves these same bytes; verify their embedded identity too.
    checkExisting({ ...metadata, gitCommit: commit }, version, commit, integrity);
    const manifest = await readManifest();
    checkExisting({ ...manifest, dist: { integrity } }, version, commit, integrity);
    return;
  }
  checkExisting(metadata, version, commit, integrity);
}

async function readArchiveManifest(archive: string) {
  // Read only the named member to stdout; never extract files to the worktree.
  const proc = Bun.spawn(["tar", "-xOzf", archive, "--", "package/package.json"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`cannot verify archive manifest: ${stderr}`);
  const manifest = JSON.parse(stdout);
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("invalid archive manifest");
  }
  return manifest as { name?: string; version?: string; gitCommit?: string };
}

type NpmRunner = (args: string[]) => Promise<{ stdout: string; stderr: string; code: number }>;

export function parseRegistryChannels(stdout: string, allowText = false): Record<string, string> {
  let channels: unknown;
  try {
    channels = JSON.parse(stdout);
  } catch {
    if (!allowText || !stdout.trim()) throw new Error("invalid registry channel map");
    const parsed: Record<string, string> = Object.create(null);
    for (const line of stdout.trim().split(/\r?\n/)) {
      const match = /^([A-Za-z0-9][A-Za-z0-9._-]*): ([^\s]+)$/.exec(line);
      if (!match || Object.hasOwn(parsed, match[1])) {
        throw new Error("invalid registry channel map");
      }
      parsed[match[1]] = match[2];
    }
    channels = parsed;
  }
  // npm 12 wraps `view PACKAGE dist-tags --json` in a singleton array.
  // Never select among multiple maps, even when their entries agree.
  if (Array.isArray(channels)) {
    if (channels.length !== 1) throw new Error("invalid registry channel map");
    channels = channels[0];
  }
  if (!channels || typeof channels !== "object" || Array.isArray(channels)) {
    throw new Error("invalid registry channel map");
  }
  for (const value of Object.values(channels)) {
    if (typeof value !== "string") throw new Error("invalid registry channel version");
    parseVersion(value);
  }
  return channels as Record<string, string>;
}

const runNpm: NpmRunner = async (args) => {
  const proc = Bun.spawn(["npm", ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, CI: "1" },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, code };
};

export async function publishBunPackage(
  archive: string,
  version: string,
  commit: string,
  registry: string,
  npm: NpmRunner = runNpm,
): Promise<void> {
  if (
    !/^[0-9a-f]{40}$/.test(commit) ||
    !["https://registry.npmjs.org", "https://npm.pkg.github.com"].includes(registry)
  ) {
    throw new Error("invalid release identity or registry");
  }
  parseVersion(version);
  if (!process.env.NODE_AUTH_TOKEN) throw new Error("publication token is required");
  const archivePath = resolve(archive);
  const bytes = await Bun.file(archivePath).arrayBuffer();
  const integrity = `sha512-${createHash("sha512").update(Buffer.from(bytes)).digest("base64")}`;
  const view = await npm(["view", `${BUN_PACKAGE}@${version}`, "--json", "--registry", registry]);
  if (view.code === 0) {
    await checkRegistryExisting(JSON.parse(view.stdout), version, commit, integrity, registry, () =>
      readArchiveManifest(archivePath),
    );
    console.log(`Verified existing immutable ${BUN_PACKAGE}@${version} on ${registry}`);
  } else {
    // Authentication, connectivity and malformed responses must never mean "not published".
    if (!isMissingVersion(view.stdout)) {
      throw new Error(`registry lookup failed: ${view.stderr || view.stdout}`);
    }
    const publish = await npm([
      "publish",
      archivePath,
      "--ignore-scripts",
      "--access",
      "public",
      "--tag",
      `release-${version}`,
      "--registry",
      registry,
    ]);
    if (publish.code !== 0) throw new Error(`npm publication failed: ${publish.stderr}`);
  }
  // The caller must serialize this read/compare/write per package and registry.
  const channel = version.includes("-") ? "next" : "latest";
  let tags = await npm(["view", BUN_PACKAGE, "dist-tags", "--json", "--registry", registry]);
  if (tags.code !== 0) throw new Error(`channel lookup failed: ${tags.stderr || tags.stdout}`);
  // GitHub Packages can omit dist-tags from its package metadata even after
  // accepting publication. Query the actual dist-tag endpoint in that case.
  const explicitTags = !tags.stdout.trim();
  if (explicitTags) {
    tags = await npm(["dist-tag", "ls", BUN_PACKAGE, "--json", "--registry", registry]);
    if (tags.code !== 0) throw new Error(`channel lookup failed: ${tags.stderr || tags.stdout}`);
  }
  const channels = parseRegistryChannels(tags.stdout, explicitTags);
  if (shouldPromote(version, channels[channel])) {
    const promote = await npm([
      "dist-tag",
      "add",
      `${BUN_PACKAGE}@${version}`,
      channel,
      "--registry",
      registry,
    ]);
    if (promote.code !== 0) throw new Error(`channel promotion failed: ${promote.stderr}`);
    console.log(`Advanced ${channel} to ${version} on ${registry}`);
  } else {
    console.log(`Preserved ${channel}=${channels[channel]} on ${registry}`);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const [archive, version, commit, registry] = args;
  if (args.length !== 4 || !archive || !version || !commit || !registry) {
    throw new Error("usage: publish-bun-package.ts ARCHIVE VERSION COMMIT REGISTRY");
  }
  await publishBunPackage(archive, version, commit, registry);
}
