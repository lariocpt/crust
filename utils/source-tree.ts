export interface TreeEntry {
  mode: string;
  object: string;
  path: string;
}

export const treeLimits = Object.freeze({
  bytes: 128 * 1024 ** 2,
  members: 600_000,
  recordBytes: 16 * 1024,
  prefixes: 1_200_000,
  prefixBytes: 256 * 1024 ** 2,
});

export type TreeLimits = { [K in keyof typeof treeLimits]: number };

// Only the unfinished record and bounded collision index survive between chunks.
// Completed entries are yielded to the caller, never accumulated here.
export class TreeValidator {
  private pending = Buffer.alloc(0);
  private seen = new Map<string, string>();
  private prefixBytes = 0;
  private decoder = new TextDecoder("utf-8", { fatal: true });
  bytes = 0;
  files = 0;

  constructor(private readonly policy: TreeLimits = treeLimits) {}

  *push(chunk: Uint8Array): Generator<TreeEntry> {
    this.bytes += chunk.byteLength;
    if (this.bytes > this.policy.bytes) throw new Error("tree metadata byte limit exceeded");
    const input = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    let offset = 0;
    while (offset < input.length) {
      const end = input.indexOf(0, offset);
      const stop = end === -1 ? input.length : end;
      const length = this.pending.length + stop - offset;
      if (length > this.policy.recordBytes) throw new Error("tree record byte limit exceeded");
      const part = input.subarray(offset, stop);
      if (end === -1) {
        this.pending = Buffer.concat([this.pending, part]);
        break;
      }
      const record = this.pending.length ? Buffer.concat([this.pending, part]) : part;
      this.pending = Buffer.alloc(0);
      offset = end + 1;
      const text = this.decoder.decode(record);
      const match = /^(100644|100755|120000) blob ([a-f0-9]{40})\t([\s\S]+)$/.exec(text);
      if (!match) throw new Error("unsupported tree entry (including submodule)");
      const [, mode, object, path] = match;
      const parts = path.split("/");
      if (
        parts.some(p => !p || p === "." || p === ".." || p.toLowerCase() === ".git") ||
        /[\\\x00-\x1f\x7f]/.test(path)
      ) throw new Error("unsafe tree path");
      if (++this.files > this.policy.members) throw new Error("tree member limit exceeded");
      for (let i = 1; i <= parts.length; i++) {
        const prefix = parts.slice(0, i).join("/");
        const folded = prefix.toLowerCase();
        const previous = this.seen.get(folded);
        if (previous !== undefined && previous !== prefix) throw new Error("case-colliding tree paths");
        if (previous === undefined) {
          this.prefixBytes += Buffer.byteLength(prefix) + Buffer.byteLength(folded);
          if (
            this.seen.size >= this.policy.prefixes ||
            this.prefixBytes > this.policy.prefixBytes
          ) throw new Error("tree path index limit exceeded");
          this.seen.set(folded, prefix);
        } else if (i === parts.length) {
          throw new Error("duplicate or conflicting tree path");
        }
      }
      yield { mode, object, path };
    }
  }

  finish(): number {
    if (this.pending.length) throw new Error("unterminated tree inventory");
    return this.files;
  }
}

// Compatibility helper for small test inputs. Production uses GitRunner.tree().
export function validateTree(tree: Buffer): TreeEntry[] {
  const validator = new TreeValidator();
  const entries = [...validator.push(tree)];
  validator.finish();
  return entries;
}
