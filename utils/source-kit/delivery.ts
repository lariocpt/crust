import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type ArchiveEntry, type ArchiveLimits, type Budget, defaultLimits,
  inspectArchive, rooted, sha256,
} from "./archive";
import { type Document, fail, validateRecord, walk } from "./records";
import type { RecordKind } from "./schemas";

export interface DeliveryResult {
  loadedArtifacts: number;
  sourceKits: number;
  runtimes: number;
}
const equal = (left: unknown, right: unknown, at: string): void => {
  if (left !== right) fail(at, "binding mismatch");
};
function reference(ref: Document, bytes: Uint8Array, at: string): void {
  equal(bytes.length, ref.sizeBytes, `${at}.sizeBytes`);
  equal(sha256(bytes), ref.sha256, `${at}.sha256`);
}
function member(entries: Map<string, ArchiveEntry>, path: string): Buffer {
  const entry = entries.get(path);
  if (!entry || !["file", "hardlink"].includes(entry.type)) fail(path, "missing regular archive member");
  return entry.data;
}
function record(entries: Map<string, ArchiveEntry>, path: string, kind: RecordKind): Document {
  return validateRecord(new TextDecoder("utf-8", { fatal: true }).decode(member(entries, path)), { kind });
}
function inventory(doc: Document, entries: Map<string, ArchiveEntry>, excluded: string): void {
  const expected = new Set<string>([excluded]);
  for (const file of doc.files) {
    if (file.path === excluded) fail(file.path, "self-hash is forbidden");
    reference(file, member(entries, file.path), file.path);
    expected.add(file.path);
  }
  for (const [path, entry] of entries) {
    if (entry.type === "file" && !expected.has(path)) fail(path, "unexpected archive file");
  }
  walk(doc, (item, at) => {
    if (doc.kind === "crust.bun-source-validation" && at === "$.sourceKit") return;
    if (typeof item.path === "string" && typeof item.sha256 === "string") {
      if (!expected.has(item.path) || item.path === excluded) fail(at, "unlisted file reference");
      reference(item, member(entries, item.path), at);
    }
  });
}
async function localAssets(directory: string, map: Document, limits: ArchiveLimits): Promise<Map<string, Buffer>> {
  const expected = new Set<string>(["source-delivery.json", "SHA256SUMS"]);
  const files = new Map<string, Buffer>();
  let total = 0;
  for (const asset of map.assets) {
    // Release assets are siblings, never paths through directory symlinks.
    if (asset.path.includes("/")) fail(asset.path, "delivery assets must be sibling files");
    if (expected.has(asset.path)) fail(asset.path, "reserved or duplicate asset name");
    expected.add(asset.path);
    const path = join(directory, asset.path);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > limits.compressedBytes) fail(asset.path, "invalid/oversized asset");
    total += stat.size;
    if (total > limits.expandedBytes) fail("delivery", "aggregate asset byte limit exceeded");
    const bytes = await readFile(path);
    reference(asset, bytes, asset.path);
    files.set(asset.path, bytes);
  }
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !expected.has(entry.name)) fail(entry.name, "unexpected delivery entry");
  }
  return files;
}

/**
 * Validate bytes and graph only. This does not authenticate reviewers, execute rebuild
 * tests, perform network readback, or establish legal sufficiency. No files are extracted.
 */
export async function validateDelivery(
  directory: string,
  options: { limits?: ArchiveLimits } = {},
): Promise<DeliveryResult> {
  const limits = options.limits ?? defaultLimits;
  const mapPath = join(directory, "source-delivery.json");
  const mapStat = await lstat(mapPath);
  if (!mapStat.isFile() || mapStat.size > 16 * 1024 * 1024) fail(mapPath, "invalid delivery map");
  const mapBytes = await readFile(mapPath);
  const map = validateRecord(new TextDecoder("utf-8", { fatal: true }).decode(mapBytes), {
    kind: "crust.bun-source-delivery",
  });
  const files = await localAssets(directory, map, limits);
  const budget: Budget = { bytes: 0, members: 0 };
  const getBytes = (ref: Document): Buffer => {
    const bytes = files.get(ref.path);
    if (!bytes) fail(ref.path, "missing referenced asset");
    reference(ref, bytes, ref.path);
    return bytes;
  };
  const inspect = (bytes: Buffer, source = false) => inspectArchive(bytes, { source, limits, budget });
  const kits = new Map<string, { doc: Document; entries: Map<string, ArchiveEntry> }>();
  const kitHashes = new Map<string, string>();
  const evidence = new Map<string, Document>();
  const approvals = new Map<string, Document>();
  for (const asset of map.assets) {
    const bytes = getBytes(asset);
    if (asset.role === "source-kit") {
      const entries = rooted(await inspect(bytes));
      const doc = record(entries, "source-manifest.json", "crust.bun-source-kit");
      const previousHash = kitHashes.get(doc.kitId);
      if (previousHash !== undefined && previousHash !== asset.sha256) {
        fail(doc.kitId, "kitId identifies conflicting source-kit archive bytes");
      }
      kitHashes.set(doc.kitId, asset.sha256);
      inventory(doc, entries, "source-manifest.json");
      const sources = new Map<string, Map<string, ArchiveEntry>>();
      for (const component of doc.components) {
        const nested = await inspect(member(entries, component.source.archive.path), true);
        sources.set(component.id, nested);
      }
      walk(doc, (item, at) => {
        if (item.memberPath) {
          const source = sources.get(item.componentId);
          if (!source) fail(at, "unknown nested source component");
          reference(item, member(source, item.memberPath), at);
        }
      });
      kits.set(asset.path, { doc, entries });
    } else if (asset.role === "evidence") {
      const entries = rooted(await inspect(bytes));
      const doc = record(entries, "validation.json", "crust.bun-source-validation");
      inventory(doc, entries, "validation.json");
      evidence.set(asset.path, doc);
    } else if (asset.role === "approval") {
      approvals.set(asset.path, validateRecord(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        { kind: "crust.bun-source-approval" },
      ));
    }
  }
  // Validate every evidence/approval edge, not just the one picked by a receipt.
  for (const doc of evidence.values()) {
    getBytes(doc.sourceKit);
    const kit = kits.get(doc.sourceKit.path)?.doc;
    if (!kit) fail("validation.sourceKit", "not a source kit");
    for (const runtime of doc.runtimes) {
      const target = kit.targets.find((item: Document) => item.id === runtime.targetId);
      if (!target) fail(runtime.id, "unknown evidence target");
      equal(runtime.reportedRevision, kit.runtime.sourceRevision, `${runtime.id}.reportedRevision`);
      const includesTinycc = target.componentIds.includes("tinycc");
      if (includesTinycc && runtime.checks["tinycc-modification"].outcome !== "pass") {
        fail(runtime.id, "TinyCC modification must pass when included");
      }
      if (!includesTinycc && runtime.checks["tinycc-modification"].outcome !== "not-applicable") {
        fail(runtime.id, "absent TinyCC requires explicit inapplicability");
      }
    }
  }
  for (const approval of approvals.values()) {
    getBytes(approval.sourceKit);
    const kit = kits.get(approval.sourceKit.path)?.doc;
    if (!kit) fail("approval.sourceKit", "not a source kit");
    const covered = new Set<string>();
    for (const ref of approval.evidence) {
      getBytes(ref);
      const validation = evidence.get(ref.path);
      if (!validation) fail(ref.path, "not validation evidence");
      equal(validation.sourceKit.sha256, approval.sourceKit.sha256, "approval.sourceKit");
      for (const runtime of validation.runtimes) {
        covered.add(runtime.runtimeSha256);
        for (const [checkId, check] of Object.entries(runtime.checks) as [string, Document][]) {
          if (Date.parse(approval.reviewer.reviewedAt) < Date.parse(check.finishedAt)) {
            fail("approval.reviewer.reviewedAt", "approval predates referenced check completion");
          }
          if (check.outcome === "not-applicable" && !approval.acceptedInapplicability.some(
            (item: Document) => item.targetId === runtime.targetId &&
              item.checkId === checkId && item.reason === check.reason,
          )) fail(runtime.id, "inapplicability not accepted by reviewer");
        }
      }
    }
    equal(JSON.stringify([...covered].sort()), JSON.stringify(approval.runtimeSha256s), "approval.runtimes");
    equal(
      JSON.stringify(kit.components.map((item: Document) => item.id)),
      JSON.stringify(approval.licenseAssessment.map((item: Document) => item.componentId)),
      "approval.licenseAssessment",
    );
    for (const component of kit.components) {
      const assessment = approval.licenseAssessment.find((item: Document) => item.componentId === component.id);
      if (!component.modificationNoticeFiles.length && !assessment.noAdditionalModificationNotices) {
        fail(component.id, "missing modification notices need explicit review");
      }
    }
  }
  const runtimeHashes = new Set<string>();
  for (const mapping of map.loadedArtifacts) {
    const loaded = rooted(await inspect(files.get(mapping.assetPath) as Buffer));
    const receiptBytes = member(loaded, mapping.receiptPath);
    equal(sha256(receiptBytes), mapping.receiptSha256, "loaded.receiptSha256");
    const receipt = record(loaded, mapping.receiptPath, "crust.bun-source-receipt");
    const runtimeBytes = member(loaded, "runtime/bun");
    equal(sha256(runtimeBytes), mapping.runtimeSha256, "loaded.runtimeSha256");
    equal(receipt.runtimeSha256, mapping.runtimeSha256, "receipt.runtimeSha256");
    equal(receipt.targetId, mapping.targetId, "receipt.targetId");
    equal(receipt.sourceKit.path, mapping.sourceKitPath, "receipt.sourceKit");
    equal(receipt.approval.path, mapping.approvalPath, "receipt.approval");
    equal(JSON.stringify(receipt.evidence.map((ref: Document) => ref.path)),
      JSON.stringify(mapping.evidencePaths), "receipt.evidence");
    const kit = kits.get(mapping.sourceKitPath)?.doc;
    if (!kit) fail(mapping.sourceKitPath, "missing source kit");
    getBytes(receipt.sourceKit);
    getBytes(receipt.approval);
    equal(receipt.kitId, kit.kitId, "receipt.kitId");
    const approval = approvals.get(mapping.approvalPath);
    if (!approval) fail(mapping.approvalPath, "missing approval");
    equal(approval.sourceKit.sha256, receipt.sourceKit.sha256, "receipt.approval.sourceKit");
    if (!approval.runtimeSha256s.includes(mapping.runtimeSha256)) fail("approval", "runtime not approved");
    let found = false;
    for (const ref of receipt.evidence) {
      getBytes(ref);
      if (!approval.evidence.some((item: Document) =>
        item.path === ref.path && item.sha256 === ref.sha256 && item.sizeBytes === ref.sizeBytes)) {
        fail(ref.path, "receipt evidence not approved");
      }
      const validation = evidence.get(ref.path);
      if (!validation) fail(ref.path, "not validation evidence");
      equal(validation.sourceKit.sha256, receipt.sourceKit.sha256, "receipt.evidence.sourceKit");
      const runtime = validation.runtimes.find((item: Document) =>
        item.runtimeSha256 === mapping.runtimeSha256 && item.targetId === mapping.targetId);
      if (runtime) {
        equal(runtime.runtimeSizeBytes, runtimeBytes.length, "evidence.runtimeSizeBytes");
        found = true;
      }
    }
    if (!found) fail("receipt.evidence", "no matching runtime and target evidence");
    const loadedAsset = map.assets.find((item: Document) => item.path === mapping.assetPath);
    for (const location of loadedAsset.locations) {
      if (!approval.deliveryPolicy.channels.includes(location.channel)) fail("approval", "unapproved channel");
      for (const ref of [receipt.sourceKit, ...receipt.evidence, receipt.approval]) {
        const asset = map.assets.find((item: Document) => item.path === ref.path);
        const target = asset.locations.find((item: Document) => item.channel === location.channel);
        if (!receipt.deliveryLocations.some((item: Document) =>
          item.channel === location.channel && item.assetPath === ref.path && item.url === target.url)) {
          fail("receipt.deliveryLocations", "channel location differs from delivery map");
        }
      }
    }
    // No receipt location may silently disagree with the map, including extra channels.
    for (const location of receipt.deliveryLocations) {
      const asset = map.assets.find((item: Document) => item.path === location.assetPath);
      if (!asset?.locations.some((item: Document) =>
        item.channel === location.channel && item.url === location.url)) {
        fail("receipt.deliveryLocations", "unknown channel URL");
      }
    }
    runtimeHashes.add(mapping.runtimeSha256);
  }
  // Require a checksum file; hash raw bytes and exclude the checksum file itself.
  const sumPath = join(directory, "SHA256SUMS");
  const stat = await lstat(sumPath);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) fail(sumPath, "invalid checksum file");
  const lines = (await readFile(sumPath, "utf8")).split("\n");
  if (lines.pop() !== "") fail("SHA256SUMS", "expected LF termination");
  const expected = new Map([...files, ["source-delivery.json", mapBytes]].map(
    ([path, bytes]) => [path, sha256(bytes)],
  ));
  const seen = new Set<string>();
  for (const line of lines) {
    const match = /^([0-9a-f]{64}) {2}([^/\\]+)$/.exec(line);
    if (!match || seen.has(match[2]) || expected.get(match[2]) !== match[1]) {
      fail("SHA256SUMS", "unexpected, duplicate, or mismatched checksum");
    }
    seen.add(match[2]);
  }
  if (seen.size !== expected.size) fail("SHA256SUMS", "missing checksum");
  return { loadedArtifacts: map.loadedArtifacts.length, sourceKits: kits.size, runtimes: runtimeHashes.size };
}
