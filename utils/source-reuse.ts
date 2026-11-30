import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, opendir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type GitRunner, limits } from "./source-acquisition-core";
import { validateDirectories } from "./xfs-workspace";

interface Identity {
  repository: string;
  ref: string;
  commit: string;
}

export interface RetainedRun {
  anchor: string;
  runId: string;
  checkout: string;
  report: string;
}

const maximumPackFiles = 1024;
const metadataBytes = 64 * 1024;

async function regular(path: string, device: number) {
  const before = await lstat(path);
  if (!before.isFile() || before.dev !== device || before.uid !== process.getuid?.()) {
    throw new Error(`unsafe retained file: ${path}`);
  }
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() || stat.dev !== device || stat.uid !== process.getuid?.() ||
      stat.ino !== before.ino
    ) {
      throw new Error(`unsafe retained file: ${path}`);
    }
    return { file, stat };
  } catch (error) {
    await file.close();
    throw error;
  }
}

async function smallFile(path: string, device: number, maximum = metadataBytes) {
  const { file, stat } = await regular(path, device);
  try {
    if (stat.size > maximum) throw new Error("retained metadata limit exceeded");
    const buffer = Buffer.alloc(maximum + 1);
    let used = 0;
    for (;;) {
      const { bytesRead } = await file.read(buffer, used, buffer.length - used, null);
      used += bytesRead;
      if (used > maximum) throw new Error("retained metadata limit exceeded");
      if (!bytesRead) return buffer.subarray(0, used);
    }
  } finally {
    await file.close();
  }
}

export async function inspectRetained(retained: RetainedRun, identity: Identity) {
  if (!/^[a-f0-9]{40}$/.test(identity.commit)) throw new Error("invalid pinned commit");
  const device = (await lstat(retained.anchor)).dev;
  const git = join(retained.checkout, ".git");
  const objects = join(git, "objects");
  const pack = join(objects, "pack");
  // This also rejects symlinked ancestors and paths outside the supplied anchor.
  await validateDirectories(retained.anchor, [retained.checkout, git, objects, pack, join(retained.report, "..")], device);
  for (const directory of [git, objects, pack]) {
    if (!(await lstat(directory)).isDirectory()) throw new Error("missing retained object directory");
  }
  const reportBytes = await smallFile(retained.report, device);
  const report = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(reportBytes));
  if (
    report.status !== "failed" || report.runId !== retained.runId ||
    report.source?.repository !== identity.repository ||
    report.source?.ref !== identity.ref || report.source?.commit !== identity.commit
  ) throw new Error("retained report does not identify a matching failed run");
  const fetched = (await smallFile(join(git, "FETCH_HEAD"), device)).toString();
  if (!new RegExp(`^${identity.commit}\\t[^\\r\\n]*\\n?$`).test(fetched)) {
    throw new Error("retained FETCH_HEAD does not match pinned commit");
  }
  const shallow = (await smallFile(join(git, "shallow"), device)).toString();
  if (shallow !== `${identity.commit}\n`) throw new Error("retained shallow boundary does not match pin");
  // Reuse deliberately supports only standalone packed objects, not loose
  // objects, alternates, promisor packs or ancillary object databases.
  for await (const entry of await opendir(objects)) {
    if (!["pack", "info"].includes(entry.name) || !entry.isDirectory() || entry.isSymbolicLink()) {
      throw new Error("unsupported retained object layout");
    }
    if (entry.name === "info") {
      const info = join(objects, "info");
      await validateDirectories(retained.anchor, [info], device);
      for await (const _ of await opendir(info)) {
        throw new Error("retained object info must be empty (no alternates)");
      }
    }
  }
  const files: { name: string; size: number }[] = [];
  let total = 0;
  for await (const entry of await opendir(pack)) {
    if (!/^pack-[a-f0-9]{40}\.(pack|idx|rev)$/.test(entry.name)) {
      throw new Error("unsupported retained pack entry");
    }
    const { file, stat } = await regular(join(pack, entry.name), device);
    await file.close();
    total += stat.size;
    files.push({ name: entry.name, size: stat.size });
    if (files.length > maximumPackFiles || total > limits.gitBytes) {
      throw new Error("retained object storage limit exceeded");
    }
  }
  const names = new Set(files.map(file => file.name));
  if (!files.length) throw new Error("no retained packs");
  for (const file of files) {
    const base = file.name.replace(/\.(pack|idx|rev)$/, "");
    if (!names.has(`${base}.pack`) || !names.has(`${base}.idx`)) {
      throw new Error("retained pack/index pair is incomplete");
    }
  }
  return {
    device, pack, files: files.sort((a, b) => a.name.localeCompare(b.name)),
    bytes: total,
    failedReportSha256: createHash("sha256").update(reportBytes).digest("hex"),
  };
}

export async function reusePinned(
  git: GitRunner,
  retained: RetainedRun,
  identity: Identity,
  guard: () => Promise<void>,
) {
  if (git.environment.GIT_ALLOW_PROTOCOL !== "") throw new Error("reuse requires all Git transports disabled");
  git.signal.throwIfAborted();
  await guard();
  const inspected = await inspectRetained(retained, identity);
  for await (const _ of await opendir(git.cwd)) {
    throw new Error("reuse destination must be empty");
  }
  await git.run(["init", "--quiet"]);
  const copied: { name: string; bytes: number; sha256: string }[] = [];
  const buffer = Buffer.alloc(1024 * 1024);
  for (const entry of inspected.files) {
    await guard();
    git.signal.throwIfAborted();
    const { file: input, stat: before } = await regular(join(inspected.pack, entry.name), inspected.device);
    try {
      if (before.size !== entry.size) throw new Error("retained pack changed before copy");
      const output = await open(join(git.cwd, ".git", "objects", "pack", entry.name), "wx", 0o600);
      const hash = createHash("sha256");
      let bytes = 0;
      try {
        for (;;) {
          git.signal.throwIfAborted();
          const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
          if (!bytesRead) break;
          bytes += bytesRead;
          if (bytes > entry.size) throw new Error("retained pack grew during copy");
          const chunk = buffer.subarray(0, bytesRead);
          hash.update(chunk);
          let written = 0;
          while (written < bytesRead) {
            const result = await output.write(chunk, written, bytesRead - written, null);
            if (!result.bytesWritten) throw new Error("zero-length object write");
            written += result.bytesWritten;
          }
        }
        const after = await input.stat();
        if (
          bytes !== entry.size || before.size !== after.size ||
          before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs
        ) throw new Error("retained pack changed during copy");
        await output.chmod(0o444);
      } finally {
        await output.close();
      }
      copied.push({ name: entry.name, bytes, sha256: hash.digest("hex") });
    } finally {
      await input.close();
    }
    await guard();
  }
  git.signal.throwIfAborted();
  // Copy no source config, refs, hooks, worktree or arbitrary shallow state.
  await writeFile(join(git.cwd, ".git", "shallow"), `${identity.commit}\n`, { flag: "wx", mode: 0o600 });
  const commit = (await git.run(["rev-parse", `${identity.commit}^{commit}`])).toString().trim();
  if (commit !== identity.commit) throw new Error("copied objects do not contain pinned commit");
  await git.run(["fsck", "--full", "--strict", identity.commit]);
  await guard();
  await git.tree(identity.commit);
  await git.run(["checkout", "--detach", identity.commit]);
  return {
    fromRun: retained.runId,
    failedReportSha256: inspected.failedReportSha256,
    copiedBytes: inspected.bytes,
    packs: copied,
    transport: "disabled",
    sharing: "independent-copies",
  };
}
