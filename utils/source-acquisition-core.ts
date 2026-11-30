import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, readFile, readlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { type TreeEntry, TreeValidator, treeLimits } from "./source-tree";

export { validateTree } from "./source-tree";

export const limits = Object.freeze({
  runtimeSeconds: 1800,
  memoryBytes: 4 * 1024 ** 3,
  tasks: 128,
  gitBytes: 4 * 1024 ** 3,
  diskBytes: 12 * 1024 ** 3,
  logBytes: 8 * 1024 ** 2,
  outputBytes: 32 * 1024 ** 2,
  treeBytes: treeLimits.bytes,
  members: treeLimits.members,
  treeRecordBytes: treeLimits.recordBytes,
  treePrefixes: treeLimits.prefixes,
  treePrefixBytes: treeLimits.prefixBytes,
});

export function gitEnvironment(home: string, temporary: string): Record<string, string> {
  return {
    PATH: "/usr/bin:/bin",
    HOME: home,
    XDG_CONFIG_HOME: home,
    XDG_CACHE_HOME: home,
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "/bin/false",
    GIT_ALLOW_PROTOCOL: "https",
    GIT_LFS_SKIP_SMUDGE: "1",
  };
}

export class GitRunner {
  private logged = 0;

  constructor(
    readonly cwd: string,
    readonly environment: Record<string, string>,
    readonly logPath: string,
    readonly signal: AbortSignal,
  ) {}

  async run(args: string[]): Promise<Buffer> {
    return this.execute(args);
  }

  async tree(ref: string, consume: (entry: TreeEntry) => Promise<void> = async () => {}): Promise<number> {
    const validator = new TreeValidator();
    await this.execute(["ls-tree", "-rz", "--full-tree", ref], async chunk => {
      for (const entry of validator.push(chunk)) {
        this.signal.throwIfAborted();
        await consume(entry);
      }
    });
    return validator.finish();
  }

  private async execute(
    args: string[],
    consume?: (chunk: Uint8Array) => Promise<void>,
  ): Promise<Buffer> {
    this.signal.throwIfAborted();
    const log = await open(this.logPath, "a", 0o600);
    const append = async (bytes: Uint8Array) => {
      if (this.logged + bytes.length > limits.logBytes) throw new Error("diagnostic log limit exceeded");
      this.logged += bytes.length;
      await log.write(bytes);
    };
    let processHandle: ReturnType<typeof Bun.spawn> | undefined;
    let output = Buffer.alloc(0);
    let failure: unknown;
    const stop = () => {
      if (!processHandle) return;
      try {
        process.kill(-processHandle.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    };
    try {
      await append(Buffer.from(`${JSON.stringify(["git", ...args])}\n`));
      processHandle = Bun.spawn(
        [
          "/usr/bin/git",
          "-c", "core.hooksPath=/dev/null",
          "-c", "init.templateDir=",
          "-c", "maintenance.auto=false",
          "-c", "gc.auto=0",
          "-c", "fetch.recurseSubmodules=false",
          "-c", "pack.threads=2",
          "-c", "http.sslVerify=true",
          ...args,
        ],
        { cwd: this.cwd, env: this.environment, detached: true, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
      );
      this.signal.addEventListener("abort", stop, { once: true });
      if (this.signal.aborted) stop();
      const drain = async (stream: ReadableStream<Uint8Array>, diagnostic: boolean) => {
        try {
          for await (const chunk of stream) {
            if (diagnostic) await append(chunk);
            else if (consume) await consume(chunk);
            else {
              if (output.length + chunk.length > limits.outputBytes) throw new Error("Git output limit exceeded");
              output = Buffer.concat([output, chunk]);
            }
          }
        } catch (error) {
          failure ??= error;
          stop();
        }
      };
      const stdout = drain(processHandle.stdout as ReadableStream<Uint8Array>, false);
      const stderr = drain(processHandle.stderr as ReadableStream<Uint8Array>, true);
      const code = await processHandle.exited;
      await Promise.all([stdout, stderr]);
      this.signal.throwIfAborted();
      if (failure) throw failure;
      if (code !== 0) throw new Error(`Git exited ${code}: ${args[0]}`);
      return output;
    } finally {
      this.signal.removeEventListener("abort", stop);
      await log.close();
    }
  }
}

export function validateLink(path: string, target: string): void {
  const root = "/source";
  const destination = resolve(root, path, "..", target);
  const rel = relative(root, destination);
  if (!target || isAbsolute(target) || rel === ".." || rel.startsWith(`..${sep}`)) {
    throw new Error(`escaping source symlink: ${path}`);
  }
}

export async function validateLinkChain(
  root: string,
  path: string,
  target: string,
  signal?: AbortSignal,
): Promise<void> {
  const resolved = path.split("/").slice(0, -1);
  let pending = target.split("/");
  let expansions = 0;
  let steps = 0;
  if (!target || isAbsolute(target)) throw new Error(`escaping source symlink: ${path}`);
  while (pending.length) {
    signal?.throwIfAborted();
    if (++steps > 4096) throw new Error(`source symlink traversal limit: ${path}`);
    const component = pending.shift();
    if (!component || component === ".") continue;
    if (component === "..") {
      if (!resolved.length) throw new Error(`escaping source symlink: ${path}`);
      resolved.pop();
      continue;
    }
    const candidate = join(root, ...resolved, component);
    let stat: Awaited<ReturnType<typeof lstat>>;
    try {
      stat = await lstat(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // A dangling destination is allowed, but remaining components still
      // undergo containment checks (including any return to existing paths).
      resolved.push(component);
      continue;
    }
    if (stat.isSymbolicLink()) {
      if (++expansions > 40) throw new Error(`source symlink cycle or expansion limit: ${path}`);
      const next = await readlink(candidate);
      if (!next || isAbsolute(next)) throw new Error(`escaping source symlink: ${path}`);
      pending = [...next.split("/"), ...pending];
    } else {
      resolved.push(component);
    }
  }
}

export async function verifyCheckout(git: GitRunner, expected: string, inventoryPath: string) {
  const head = (await git.run(["rev-parse", "HEAD"])).toString().trim();
  if (head !== expected) throw new Error("checkout commit mismatch");
  if ((await git.run(["rev-parse", "--is-shallow-repository"])).toString().trim() !== "true") {
    throw new Error("repository is not shallow");
  }
  for (const path of [".git/objects/info/alternates", ".git/objects/info/http-alternates"]) {
    try {
      await lstat(join(git.cwd, path));
      throw new Error("external object alternates are forbidden");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const config = (await git.run(["config", "--local", "--list"])).toString();
  if (/promisor|partialclone|filter\./i.test(config)) throw new Error("partial clone or filters are forbidden");
  await git.run(["fsck", "--full", "--strict"]);
  const inventory = await open(inventoryPath, "wx", 0o600);
  const inventoryHash = createHash("sha256");
  let files = 0;
  try {
    files = await git.tree("HEAD", async entry => {
      git.signal.throwIfAborted();
      const path = join(git.cwd, entry.path);
      const stat = await lstat(path);
      let data: object;
      if (entry.mode === "120000") {
        if (!stat.isSymbolicLink()) throw new Error("expected source symlink");
        const target = await readlink(path);
        validateLink(entry.path, target);
        await validateLinkChain(git.cwd, entry.path, target, git.signal);
        data = { ...entry, target };
      } else {
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("expected regular source file");
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(path)) {
          git.signal.throwIfAborted();
          hash.update(chunk);
        }
        data = { ...entry, bytes: stat.size, sha256: hash.digest("hex") };
      }
      const line = `${JSON.stringify(data)}\n`;
      inventoryHash.update(line);
      await inventory.write(line);
    });
  } finally {
    await inventory.close();
  }
  await git.run(["diff", "--exit-code", "HEAD", "--"]);
  if ((await git.run(["ls-files", "--others", "-z"])).length) {
    throw new Error("unexpected untracked source files");
  }
  return {
    commit: head,
    tree: (await git.run(["rev-parse", "HEAD^{tree}"])).toString().trim(),
    files,
    inventorySha256: inventoryHash.digest("hex"),
  };
}

export async function fetchPinned(git: GitRunner, repository: string, ref: string, expected: string) {
  await git.run(["init", "--quiet"]);
  await git.run(["remote", "add", "origin", repository]);
  await git.run(["fetch", "--depth=1", "--no-tags", "origin", ref]);
  const fetched = (await git.run(["rev-parse", "FETCH_HEAD^{commit}"])).toString().trim();
  if (fetched !== expected) throw new Error("fetched ref does not match pinned commit");
  // Inspect paths before creating source files; gitlinks are a loud closure gap.
  await git.tree(fetched);
  await git.run(["checkout", "--detach", fetched]);
}

export async function assertCgroup(): Promise<void> {
  const membership = await readFile("/proc/self/cgroup", "utf8");
  const path = membership.trim().match(/^0::(\/[^\n]+)$/)?.[1];
  if (!path || !path.includes("/crust-acquire-")) throw new Error("acquisition requires its systemd service");
  const root = join("/sys/fs/cgroup", path);
  const value = async (name: string) => (await readFile(join(root, name), "utf8")).trim();
  if (await value("memory.max") !== String(limits.memoryBytes) ||
      await value("memory.swap.max") !== "0" ||
      await value("pids.max") !== String(limits.tasks)) throw new Error("cgroup limits not applied");
  const [quota, period] = (await value("cpu.max")).split(" ").map(Number);
  if (!Number.isFinite(quota) || !Number.isFinite(period) || quota <= 0 || period <= 0 || quota / period > 2) {
    throw new Error("CPU quota not applied");
  }
}

export async function writeReport(path: string, report: object): Promise<void> {
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}
