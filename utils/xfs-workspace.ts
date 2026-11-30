import { constants } from "node:fs";
import { access, lstat, statfs } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

export const workspace = Object.freeze({
  mount: "/mnt/xfs",
  uuid: "39c62da2-7fd6-491f-a88f-ed160ed8d3df",
  root: "/mnt/xfs/crust-builds",
  minimumFreeBytes: 30n * 1024n ** 3n,
  webkitCommit: "d6375c72affe0f70222cdcb45012b10f0bf3a9d5",
});

export interface MountIdentity {
  target: string;
  fstype: string;
  uuid: string;
  options: string;
}

export function validateMount(mount: MountIdentity, availableBytes: bigint): void {
  if (
    mount.target !== workspace.mount ||
    mount.fstype !== "xfs" ||
    mount.uuid !== workspace.uuid
  ) {
    throw new Error("expected XFS mount and UUID are not present");
  }
  const options = new Set(mount.options.split(","));
  if (!options.has("rw") || options.has("ro") || options.has("noexec")) {
    throw new Error("workspace mount must be read/write and permit execution");
  }
  if (availableBytes < workspace.minimumFreeBytes) {
    throw new Error("workspace requires at least 30 GiB available");
  }
}

export function configuration(runId: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(runId)) {
    throw new Error("run ID must be 1-64 ASCII letters, digits, underscores or hyphens");
  }
  const root = workspace.root;
  const paths = {
    sources: join(root, "sources"),
    downloads: join(root, "downloads"),
    cache: join(root, "cache"),
    toolchains: join(root, "toolchains"),
    temporary: join(root, "tmp", runId),
    run: join(root, "runs", runId),
    staging: join(root, "staging", runId),
    artifacts: join(root, "artifacts", runId),
  };
  const environment = {
    TMPDIR: paths.temporary,
    TMP: paths.temporary,
    TEMP: paths.temporary,
    BUN_INSTALL_CACHE_DIR: join(paths.cache, "bun"),
    CARGO_HOME: join(paths.cache, "cargo"),
    RUSTUP_HOME: join(paths.toolchains, "rustup"),
    CCACHE_DIR: join(paths.cache, "ccache"),
    XDG_CACHE_HOME: join(paths.cache, "xdg"),
    BUN_WEBKIT_PATH: join(paths.sources, "webkit", workspace.webkitCommit),
  };
  return { root, runId, paths, environment };
}

// Existing path components must be real directories on the mount's device.
// Missing components are allowed because this command never creates them.
export async function validateDirectories(
  base: string,
  paths: string[],
  expectedDevice: number,
): Promise<void> {
  const anchor = resolve(base);
  for (const path of [anchor, ...paths]) {
    const destination = resolve(path);
    const suffix = relative(anchor, destination);
    if (suffix === ".." || suffix.startsWith(`..${sep}`) || suffix.startsWith(sep)) {
      throw new Error("workspace path escapes mount");
    }
    let current = anchor;
    for (const component of ["", ...suffix.split(sep).filter(Boolean)]) {
      if (component) current = join(current, component);
      try {
        const info = await lstat(current);
        if (!info.isDirectory() || info.isSymbolicLink() || info.dev !== expectedDevice) {
          throw new Error(`unsafe workspace directory: ${current}`);
        }
        await access(current, constants.R_OK | constants.W_OK | constants.X_OK);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") break;
        throw error;
      }
    }
  }
}

export async function inspect(runId: string) {
  const config = configuration(runId);
  if (process.platform !== "linux") throw new Error("XFS workspace requires Linux");
  const result = Bun.spawnSync(
    ["findmnt", "--json", "--mountpoint", workspace.mount, "--output", "TARGET,FSTYPE,UUID,OPTIONS"],
    { timeout: 5000, maxBuffer: 64 * 1024 },
  );
  if (result.exitCode !== 0) throw new Error("cannot inspect expected mount using findmnt");
  const data = JSON.parse(new TextDecoder().decode(result.stdout));
  if (!Array.isArray(data.filesystems) || data.filesystems.length !== 1) {
    throw new Error("expected exactly one mount");
  }
  const mount = data.filesystems[0] as MountIdentity;
  // Reject wrong identity before inspecting or exposing workspace paths.
  validateMount(mount, workspace.minimumFreeBytes);
  const info = await statfs(workspace.mount, { bigint: true });
  if (info.type !== 0x58465342n) throw new Error("filesystem is not XFS");
  const availableBytes = info.bavail * info.bsize;
  validateMount(mount, availableBytes);
  const device = (await lstat(workspace.mount)).dev;
  await validateDirectories(
    workspace.mount,
    [config.root, ...Object.values(config.paths), ...Object.values(config.environment)],
    device,
  );
  return { mount, availableBytes: availableBytes.toString(), ...config };
}

export async function main(argv: string[]): Promise<void> {
  const [command, runId, ...extra] = argv;
  if (
    extra.length ||
    (command !== "check" && command !== "env") ||
    (command === "check" && runId !== undefined) ||
    (command === "env" && !runId)
  ) {
    throw new Error("usage: bun utils/xfs-workspace.ts check | env <run-id>");
  }
  const report = await inspect(runId ?? "preflight");
  console.log(JSON.stringify(report, null, 2));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
