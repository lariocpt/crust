import { createGunzip } from "node:zlib";
import { posix } from "node:path";
import { fail, portablePath } from "./records";

export interface ArchiveLimits {
  compressedBytes: number;
  expandedBytes: number;
  members: number;
  depth: number;
}
export const defaultLimits: Readonly<ArchiveLimits> = Object.freeze({
  compressedBytes: 256 * 1024 * 1024,
  expandedBytes: 1024 * 1024 * 1024,
  members: 200_000,
  depth: 64,
});
export interface ArchiveEntry {
  path: string;
  type: "file" | "directory" | "symlink" | "hardlink";
  mode: number;
  data: Buffer;
  link?: string;
}
export interface Budget {
  bytes: number;
  members: number;
}
export function sha256(bytes: Uint8Array | string): string {
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}
export function checkLimits(limits: ArchiveLimits): void {
  for (const key of ["compressedBytes", "expandedBytes", "members", "depth"] as const) {
    const value = limits[key];
    if (!Number.isSafeInteger(value) || value <= 0) fail(key, "limit must be a positive safe integer");
  }
}
async function inflate(bytes: Uint8Array, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const gunzip = createGunzip();
    const chunks: Buffer[] = [];
    let size = 0;
    gunzip.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) gunzip.destroy(new Error("archive expansion limit exceeded"));
      else chunks.push(chunk);
    });
    gunzip.on("error", reject);
    gunzip.on("end", () => resolve(Buffer.concat(chunks, size)));
    gunzip.end(bytes);
  });
}
function string(bytes: Buffer, at: string): string {
  const end = bytes.indexOf(0);
  if (end >= 0 && bytes.subarray(end).some((byte) => byte !== 0)) fail(at, "nonzero bytes after NUL");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(end < 0 ? bytes : bytes.subarray(0, end));
  } catch {
    return fail(at, "invalid UTF-8");
  }
}
function octal(bytes: Buffer, at: string): number {
  const text = bytes.toString("latin1");
  if (!/^[ 0-7]+\0? *$/.test(text)) fail(at, "invalid/unsupported tar numeric field");
  const value = text.replace(/\0.*$/, "").trim();
  if (!/^[0-7]+$/.test(value)) fail(at, "invalid/unsupported tar numeric field");
  const result = Number.parseInt(value, 8);
  if (!Number.isSafeInteger(result)) fail(at, "tar numeric overflow");
  return result;
}
function pax(data: Buffer): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(32, offset);
    if (space < 0) fail("tar.pax", "missing length separator");
    const number = data.subarray(offset, space).toString("ascii");
    if (!/^[1-9]\d*$/.test(number)) fail("tar.pax", "invalid length");
    const length = Number(number);
    if (!Number.isSafeInteger(length) || length <= space - offset + 2 ||
        offset + length > data.length || data[offset + length - 1] !== 10) {
      fail("tar.pax", "invalid record length");
    }
    const field = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(space + 1, offset + length - 1));
    const equals = field.indexOf("=");
    const key = field.slice(0, equals);
    if (equals < 1 || Object.hasOwn(result, key)) fail("tar.pax", "duplicate/invalid field");
    if (!["path", "linkpath", "mtime", "atime", "ctime", "uid", "gid", "uname", "gname", "comment"].includes(key)) {
      fail("tar.pax", `unsupported field ${key}`);
    }
    result[key] = field.slice(equals + 1);
    offset += length;
  }
  return result;
}

/**
 * Index an archive in memory. Limits apply cumulatively when a Budget is shared with
 * nested archives. Unsupported formats fail closed (including sparse/device entries).
 */
export async function inspectArchive(
  bytes: Uint8Array,
  options: { source?: boolean; limits?: ArchiveLimits; budget?: Budget; allowGnuZeroMetadata?: boolean } = {},
): Promise<Map<string, ArchiveEntry>> {
  const limits = options.limits ?? defaultLimits;
  checkLimits(limits);
  if (bytes.byteLength > limits.compressedBytes) fail("archive", "compressed size limit exceeded");
  const budget = options.budget ?? { bytes: 0, members: 0 };
  if (!Number.isSafeInteger(budget.bytes) || budget.bytes < 0 ||
      !Number.isSafeInteger(budget.members) || budget.members < 0) {
    fail("archive", "invalid cumulative budget");
  }
  const tar = await inflate(bytes, Math.max(0, limits.expandedBytes - budget.bytes));
  budget.bytes += tar.length;
  if (tar.length % 512 || tar.length < 1024) fail("tar", "truncated or unaligned archive");
  const entries = new Map<string, ArchiveEntry>();
  const folded = new Map<string, string>();
  const implied = new Map<string, string>();
  const rawLinks = new Map<string, string>();
  let offset = 0;
  let pending: Record<string, string> = {};
  let global: Record<string, string> = {};
  let hasPending = false;
  let terminated = false;
  while (offset < tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      if (tar.length - offset < 1024 || tar.subarray(offset).some((byte) => byte !== 0)) {
        fail("tar", "missing end blocks or nonzero trailer");
      }
      terminated = true;
      break;
    }
    const expected = octal(header.subarray(148, 156), "tar.checksum");
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
    if (sum !== expected) fail("tar", "header checksum mismatch");
    const restrictedGnu = options.allowGnuZeroMetadata === true &&
      header.subarray(257, 265).toString() === "ustar  \0" &&
      header.subarray(345, 512).every((byte) => byte === 0);
    if (!restrictedGnu && (header.subarray(257, 263).toString() !== "ustar\0" ||
        header.subarray(263, 265).toString() !== "00")) fail("tar", "unsupported tar format");
    const size = octal(header.subarray(124, 136), "tar.size");
    const mode = octal(header.subarray(100, 108), "tar.mode");
    const next = offset + 512 + Math.ceil(size / 512) * 512;
    if (!Number.isSafeInteger(next) || next > tar.length) fail("tar", "truncated member");
    const data = tar.subarray(offset + 512, offset + 512 + size);
    if (tar.subarray(offset + 512 + size, next).some((byte) => byte !== 0)) {
      fail("tar", "nonzero member padding");
    }
    offset = next;
    if (++budget.members > limits.members) fail("tar", "member count limit exceeded");
    const type = String.fromCharCode(header[156] || 48);
    if (type === "x" || type === "g") {
      const fields = pax(data);
      if (type === "g") {
        if (fields.path || fields.linkpath) fail("tar.pax", "global path/link override forbidden");
        global = { ...global, ...fields };
      } else {
        if (hasPending) fail("tar.pax", "stacked local extensions");
        pending = fields;
        hasPending = true;
      }
      continue;
    }
    const metadata = { ...global, ...pending };
    pending = {};
    hasPending = false;
    const prefix = string(header.subarray(345, 500), "tar.prefix");
    let name = metadata.path ?? [prefix, string(header.subarray(0, 100), "tar.name")].filter(Boolean).join("/");
    if (type === "5" && name.endsWith("/")) name = name.slice(0, -1);
    portablePath(name, "tar.path");
    if (name.split("/").length > limits.depth) fail(name, "path depth limit exceeded");
    if (folded.has(name.toLowerCase())) fail(name, "duplicate/case-colliding archive member");
    folded.set(name.toLowerCase(), name);
    for (let i = 1; i <= name.split("/").length; i++) {
      const part = name.split("/").slice(0, i).join("/");
      const previous = implied.get(part.toLowerCase());
      if (previous && previous !== part) fail(name, "case-colliding ancestor");
      implied.set(part.toLowerCase(), part);
    }
    const types: Record<string, ArchiveEntry["type"]> = {
      "0": "file", "5": "directory", "2": "symlink", "1": "hardlink",
    };
    const entryType = types[type];
    if (!entryType || (!options.source && !["file", "directory"].includes(entryType))) {
      fail(name, "symlink or special archive member forbidden");
    }
    if (entryType !== "file" && size !== 0) fail(name, "non-file member has data");
    const entry: ArchiveEntry = { path: name, type: entryType, mode, data };
    if (entryType === "symlink" || entryType === "hardlink") {
      const link = metadata.linkpath ?? string(header.subarray(157, 257), "tar.link");
      if (!link || link.startsWith("/") || /[\\:\x00-\x1f]/.test(link)) fail(name, "unsafe link");
      rawLinks.set(name, entryType === "symlink" ? `${posix.dirname(name)}/${link}` : link);
      const target = entryType === "symlink" ? posix.join(posix.dirname(name), link) : link;
      const normalized = posix.normalize(target);
      if (normalized === ".." || normalized.startsWith("../")) fail(name, "escaping link");
      if (normalized !== ".") portablePath(normalized, name);
      entry.link = normalized;
    }
    entries.set(name, entry);
  }
  if (!terminated || hasPending) fail("tar", "missing terminator or dangling PAX extension");
  for (const entry of entries.values()) {
    const segments = entry.path.split("/");
    for (let i = 1; i < segments.length; i++) {
      const ancestor = entries.get(segments.slice(0, i).join("/"));
      if (ancestor && ancestor.type !== "directory") fail(entry.path, "non-directory ancestor");
    }
    if (entry.link) {
      // Resolve components in filesystem order, including ancestors that ".."
      // later removes. Chains are deliberately unsupported, not followed.
      const stack: string[] = [];
      for (const part of (rawLinks.get(entry.path) as string).split("/")) {
        if (stack.length) {
          const path = stack.join("/");
          const ancestor = entries.get(path);
          if (ancestor ? ancestor.type !== "directory" : implied.get(path.toLowerCase()) !== path) {
            fail(entry.path, "missing or non-directory link ancestor");
          }
        }
        if (!part || part === ".") continue;
        if (part === "..") {
          if (!stack.length) fail(entry.path, "escaping link");
          stack.pop();
        } else {
          stack.push(part);
          const traversed = entries.get(stack.join("/"));
          if (traversed?.type === "symlink" || traversed?.type === "hardlink") {
            fail(entry.path, "link chains are unsupported");
          }
        }
      }
      if (entry.link !== "." && !entries.has(entry.link) &&
          implied.get(entry.link.toLowerCase()) !== entry.link) {
        fail(entry.path, "dangling link");
      }
      const parts = entry.link.split("/");
      for (let i = 1; i <= parts.length; i++) {
        const target = entries.get(parts.slice(0, i).join("/"));
        if (target?.type === "symlink" || target?.type === "hardlink") {
          fail(entry.path, "link chains are unsupported");
        }
      }
      if (entry.type === "hardlink") {
        const target = entries.get(entry.link);
        if (target?.type !== "file") fail(entry.path, "hardlink target must be a regular file");
        entry.data = target.data;
      }
    }
  }
  return entries;
}

/** Remove exactly one archive root; reject siblings and files outside it. */
export function rooted(entries: Map<string, ArchiveEntry>): Map<string, ArchiveEntry> {
  const roots = new Set([...entries.keys()].map((path) => path.split("/")[0]));
  if (roots.size !== 1) fail("tar", "expected exactly one archive root directory");
  const root = [...roots][0];
  if (entries.get(root)?.type === "file") fail("tar", "archive root is a file");
  const result = new Map<string, ArchiveEntry>();
  for (const [path, entry] of entries) {
    if (path !== root) result.set(path.slice(root.length + 1), entry);
  }
  if (!result.size) fail("tar", "empty archive root");
  return result;
}
