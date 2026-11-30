import { lstat, readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { inspectArchive, sha256 } from "../source-kit/archive";
import { parseJson, portablePath } from "../source-kit/records";
import type { Acquisition, Selection } from "./catalog";

export const limits = { response: 16 * 1024 * 1024, total: 128 * 1024 * 1024 };
const hashPattern = /^[0-9a-f]{64}$/;
const version = String.raw`(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?`;
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export interface Observation {
  item: Acquisition;
  sourceSha256?: string;
  payloadSha256?: string;
  selectedSha256?: string;
  localSha256?: string;
  finalUrl?: string;
  acquiredAt?: string;
  comparison: "exact" | "whitespace-only" | "different" | "missing" | "not-compared" | "error";
  baseline: "not-supplied" | "matched" | "missing" | "changed";
  error?: string;
}
export interface Collection {
  schemaVersion: 1;
  kind: "crust.redistribution-collection";
  status: "draft-unapproved";
  catalogSha256: string;
  observations: Observation[];
  errors: string[];
}
export interface Collected {
  report: Collection;
  objects: Map<string, Buffer>;
}
export function validateUrl(value: string): void {
  const u = new URL(value);
  const raw = /^\/[^/]+\/[^/]+\/[0-9a-f]{40}\/[^?#]+$/;
  const crate = new RegExp(`^/crates/([a-zA-Z0-9_-]+)/\\1-${version}\\.crate$`);
  const npm = new RegExp(`^/([a-zA-Z0-9._-]+)/-/\\1-${version}\\.tgz$`);
  const api = u.hostname === "api.github.com" &&
    /^\/repos\/[^/]+\/[^/]+\/contents\/[^?#]+$/.test(u.pathname) &&
    /^\?ref=[0-9a-f]{40}$/.test(u.search);
  if (u.protocol !== "https:" || u.username || u.password || u.port || (!api && u.search) || u.hash ||
      !((u.hostname === "raw.githubusercontent.com" && raw.test(u.pathname)) ||
        (u.hostname === "static.crates.io" && crate.test(u.pathname)) ||
        (u.hostname === "registry.npmjs.org" && npm.test(u.pathname)) || api) ||
      /%|\\|(?:^|\/)\.{1,2}(?:\/|$)/.test(value)) {
    throw new Error(`unsupported or unpinned acquisition URL: ${value}`);
  }
}
export function validateCatalog(items: Acquisition[]): void {
  if (!Array.isArray(items) || !items.length || items.length > 1000) throw new Error("invalid catalog size");
  const paths = new Set<string>();
  for (const item of items) {
    portablePath(item.path);
    const key = item.path.toLowerCase();
    if (paths.has(key)) throw new Error(`duplicate material path: ${item.path}`);
    paths.add(key);
    if (item.path === "review.json" || !item.component?.trim() || !item.identity?.trim() ||
        !["notice", "input"].includes(item.role)) throw new Error("invalid acquisition identity/role");
    validateUrl(item.url);
    if (item.member) portablePath(item.member);
    const api = item.url.startsWith("https://api.github.com/");
    if (api !== (item.encoding === "github-base64")) throw new Error("GitHub API requires explicit base64 decoding");
    const packageUrl = !api && !item.url.startsWith("https://raw.githubusercontent.com/");
    if (packageUrl !== Boolean(item.member)) throw new Error("package acquisition requires an explicit archive member");
    const selection = item.selection;
    if (!selection || !["full", "lines", "comments"].includes(selection.kind)) throw new Error("invalid selection");
    if (selection.kind === "lines" &&
        (!Number.isSafeInteger(selection.first) || !Number.isSafeInteger(selection.last) ||
         selection.first < 1 || selection.last < selection.first)) throw new Error("invalid line selection");
    if (selection.kind === "comments" &&
        (!Array.isArray(selection.indexes) || !selection.indexes.length ||
         selection.indexes.some((n, i, all) => !Number.isSafeInteger(n) || n < 0 || (i > 0 && n <= all[i - 1])))) {
      throw new Error("invalid comment selection");
    }
  }
}
export function select(bytes: Buffer, selection: Selection): Buffer {
  if (selection.kind === "full") return bytes;
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (selection.kind === "lines") {
    const parts = text.split("\n");
    if (parts.at(-1) === "") parts.pop();
    if (selection.last > parts.length) throw new Error("line selection exceeds source");
    return Buffer.from(`${parts.slice(selection.first - 1, selection.last).join("\n")}\n`);
  }
  const comments = [...text.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => m[0]);
  const result = selection.indexes.map((index) => {
    if (!comments[index]) throw new Error(`missing complete comment ${index}`);
    return comments[index];
  });
  return Buffer.from(`${result.join("\n\n")}\n`);
}
function decodedSource(source: Buffer, item: Acquisition): Buffer {
  if (!item.encoding) return source;
  const doc = parseJson(new TextDecoder("utf-8", { fatal: true }).decode(source)) as Record<string, unknown>;
  const content = typeof doc.content === "string" ? doc.content.replace(/\n/g, "") : "";
  if (doc.encoding !== "base64" || !content || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(content)) {
    throw new Error("invalid GitHub base64 file response");
  }
  return Buffer.from(content, "base64");
}
export async function safeRead(root: string, path: string): Promise<Buffer> {
  portablePath(path);
  const base = await realpath(root);
  let current = base;
  const parts = path.split("/");
  for (let i = 0; i < parts.length; i++) {
    current = join(current, parts[i]);
    const stat = await lstat(current);
    if (stat.isSymbolicLink() || (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error(`not a regular contained file: ${path}`);
    }
    if (stat.size > limits.response) throw new Error(`oversized local file: ${path}`);
  }
  const actual = await realpath(current);
  if (!actual.startsWith(`${base}${sep}`)) throw new Error("file escaped root");
  return readFile(actual);
}
export function catalogHash(items: Acquisition[]): string {
  return sha256(JSON.stringify(items));
}
export async function collect(
  items: Acquisition[],
  materials: string,
  options: { fetcher?: Fetcher; baseline?: Collection; now?: () => string } = {},
): Promise<Collected> {
  validateCatalog(items);
  if (options.baseline && (options.baseline.kind !== "crust.redistribution-collection" ||
      options.baseline.schemaVersion !== 1 || options.baseline.catalogSha256 !== catalogHash(items) ||
      options.baseline.errors.length)) throw new Error("baseline must be an error-free collection of this catalog");
  const report: Collection = {
    schemaVersion: 1, kind: "crust.redistribution-collection", status: "draft-unapproved",
    catalogSha256: catalogHash(items), observations: [], errors: [],
  };
  const objects = new Map<string, Buffer>();
  const cache = new Map<string, { bytes: Buffer; finalUrl: string; acquiredAt: string }>();
  const archives = new Map<string, Awaited<ReturnType<typeof inspectArchive>>>();
  const budget = { bytes: 0, members: 0 };
  let total = 0;
  let storedBytes = 0;
  const remember = (bytes: Buffer): string => {
    const hash = sha256(bytes);
    if (!objects.has(hash)) {
      storedBytes += bytes.length;
      if (storedBytes > limits.total * 2) throw new Error("stored object size limit exceeded");
    }
    objects.set(hash, bytes);
    return hash;
  };
  const acquire = async (url: string) => {
    const previous = cache.get(url);
    if (previous) return previous;
    const signal = AbortSignal.timeout(30_000);
    let current = url;
    for (let redirects = 0; redirects <= 4; redirects++) {
      validateUrl(current);
      const response = await (options.fetcher ?? fetch)(current, { redirect: "manual", signal });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get("location");
        await response.body?.cancel();
        if (!next) throw new Error("redirect has no location");
        const target = new URL(next, current).href;
        // Do not allow an exact-version request to redirect to a different identity.
        if (target !== url) throw new Error("redirect changes pinned acquisition identity");
        current = target;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status} for ${url}`);
      }
      if (!response.body) throw new Error("empty acquisition response");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.length;
          total += part.value.length;
          if (size > limits.response || total > limits.total) throw new Error("download size limit exceeded");
          chunks.push(part.value);
        }
      } finally {
        await reader.cancel();
      }
      const value = {
        bytes: Buffer.concat(chunks), finalUrl: current,
        acquiredAt: (options.now ?? (() => new Date().toISOString()))(),
      };
      cache.set(url, value);
      return value;
    }
    throw new Error("redirect limit exceeded");
  };
  for (const item of items) {
    const observation: Observation = {
      item, comparison: "error", baseline: options.baseline ? "missing" : "not-supplied",
    };
    report.observations.push(observation);
    try {
      const source = await acquire(item.url);
      observation.sourceSha256 = remember(source.bytes);
      observation.finalUrl = source.finalUrl;
      observation.acquiredAt = source.acquiredAt;
      let payload = decodedSource(source.bytes, item);
      if (item.member) {
        let archive = archives.get(item.url);
        if (!archive) {
          archive = await inspectArchive(source.bytes, {
            source: true, budget, allowGnuZeroMetadata: true,
            limits: { compressedBytes: limits.response, expandedBytes: 64 * 1024 * 1024, members: 50_000, depth: 64 },
          });
          archives.set(item.url, archive);
        }
        const member = archive.get(item.member);
        if (member?.type !== "file") throw new Error(`missing regular archive member: ${item.member}`);
        payload = member.data;
      }
      observation.payloadSha256 = remember(payload);
      const selected = select(payload, item.selection);
      observation.selectedSha256 = remember(selected);
      const baseline = options.baseline?.observations.find((entry) => entry.item.path === item.path);
      if (options.baseline) {
        observation.baseline = !baseline?.sourceSha256 ? "missing"
          : baseline.sourceSha256 === observation.sourceSha256 &&
            baseline.selectedSha256 === observation.selectedSha256 ? "matched" : "changed";
        if (observation.baseline !== "matched") throw new Error(`baseline ${observation.baseline}`);
      }
      if (item.role === "input") {
        observation.comparison = "not-compared";
        continue;
      }
      let local: Buffer;
      try {
        local = await safeRead(materials, item.path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        observation.comparison = "missing";
        throw new Error("local material missing");
      }
      observation.localSha256 = remember(local);
      observation.comparison = local.equals(selected) ? "exact" : "different";
      if (observation.comparison !== "exact") {
        const decoder = new TextDecoder("utf-8", { fatal: true });
        if (decoder.decode(local).replace(/\s/g, "") === decoder.decode(selected).replace(/\s/g, "")) {
          observation.comparison = "whitespace-only";
        } else throw new Error("local material differs from selected upstream bytes");
      }
    } catch (error) {
      observation.error = error instanceof Error ? error.message : String(error);
      report.errors.push(`${item.path}: ${observation.error}`);
    }
  }
  return { report, objects };
}
export async function readCollection(directory: string): Promise<Collected> {
  const report = parseJson(new TextDecoder("utf-8", { fatal: true }).decode(
    await safeRead(directory, "collection.json"),
  )) as Collection;
  if (report?.kind !== "crust.redistribution-collection" || report.schemaVersion !== 1 ||
      report.status !== "draft-unapproved" || !Array.isArray(report.observations) ||
      !Array.isArray(report.errors)) throw new Error("invalid collection report");
  const items = report.observations.map((entry) => entry.item);
  validateCatalog(items);
  if (report.catalogSha256 !== catalogHash(items)) throw new Error("catalog hash mismatch");
  const objects = new Map<string, Buffer>();
  let objectBytes = 0;
  const archives = new Map<string, Awaited<ReturnType<typeof inspectArchive>>>();
  const budget = { bytes: 0, members: 0 };
  const declaredErrors = report.observations.filter((entry) => entry.error)
    .map((entry) => `${entry.item.path}: ${entry.error}`);
  if (JSON.stringify(declaredErrors) !== JSON.stringify(report.errors)) throw new Error("inconsistent collection errors");
  for (const entry of report.observations) {
    for (const key of ["sourceSha256", "payloadSha256", "selectedSha256", "localSha256"] as const) {
      const hash = entry[key];
      if (hash === undefined) continue;
      if (!hashPattern.test(hash)) throw new Error("invalid object hash");
      if (!objects.has(hash)) {
        const bytes = await safeRead(resolve(directory), `objects/${hash}`);
        objectBytes += bytes.length;
        if (bytes.length > limits.response || objectBytes > limits.total * 2) throw new Error("saved object size limit exceeded");
        if (sha256(bytes) !== hash) throw new Error(`object hash mismatch: ${hash}`);
        objects.set(hash, bytes);
      }
    }
    if (entry.error) continue;
    if (!entry.sourceSha256 || !entry.payloadSha256 || !entry.selectedSha256) throw new Error("incomplete observation");
    const source = objects.get(entry.sourceSha256) as Buffer;
    let payload = decodedSource(source, entry.item);
    if (entry.item.member) {
      let archive = archives.get(entry.sourceSha256);
      if (!archive) {
        archive = await inspectArchive(source, {
          source: true, allowGnuZeroMetadata: true, budget,
          limits: { compressedBytes: limits.response, expandedBytes: 64 * 1024 * 1024, members: 50_000, depth: 64 },
        });
        archives.set(entry.sourceSha256, archive);
      }
      const member = archive.get(entry.item.member);
      if (member?.type !== "file") throw new Error("missing archived payload");
      payload = member.data;
    }
    if (sha256(payload) !== entry.payloadSha256 ||
        sha256(select(payload, entry.item.selection)) !== entry.selectedSha256) {
      throw new Error("selection binding mismatch");
    }
    if (entry.item.role === "input") {
      if (entry.comparison !== "not-compared") throw new Error("invalid input comparison");
    } else {
      if (!entry.localSha256) throw new Error("missing local comparison bytes");
      const local = objects.get(entry.localSha256) as Buffer;
      const selected = objects.get(entry.selectedSha256) as Buffer;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      const comparison = local.equals(selected) ? "exact"
        : decoder.decode(local).replace(/\s/g, "") === decoder.decode(selected).replace(/\s/g, "")
          ? "whitespace-only" : "different";
      if (entry.comparison !== comparison || comparison === "different") throw new Error("comparison binding mismatch");
    }
  }
  return { report, objects };
}
