import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { defaultLimits, inspectArchive, rooted, sha256 } from "../utils/source-kit/archive";
import { validateDelivery } from "../utils/source-kit/delivery";
import { type Document, parseJson, validateRecord } from "../utils/source-kit/records";
import { checkIds, schemas } from "../utils/source-kit/schemas";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
const revision = "a".repeat(40);
const timestamp = "2026-01-01T00:00:00Z";
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const ref = (path: string, bytes: string | Uint8Array) => ({
  path,
  sha256: sha256(bytes),
  sizeBytes: typeof bytes === "string" ? Buffer.byteLength(bytes) : bytes.length,
});
const envelope = (kind: string, fields: Document): Document => ({
  schemaVersion: 1,
  kind: `crust.bun-source-${kind}`,
  status: "complete",
  ...fields,
  unresolved: [],
});

interface TarItem {
  path: string;
  data?: string | Buffer;
  type?: string;
  link?: string;
  mode?: number;
}
function tar(items: TarItem[]): Buffer {
  const blocks: Buffer[] = [];
  const octal = (value: number, length: number) =>
    `${value.toString(8).padStart(length - 1, "0")}\0`;
  for (const item of items) {
    const data = Buffer.from(item.data ?? "");
    const header = Buffer.alloc(512);
    header.write(item.path, 0, 100, "utf8");
    header.write(octal(item.mode ?? 0o644, 8), 100);
    header.write(octal(0, 8), 108);
    header.write(octal(0, 8), 116);
    header.write(octal(data.length, 12), 124);
    header.write(octal(0, 12), 136);
    header.fill(32, 148, 156);
    header.write(item.type ?? "0", 156);
    if (item.link) header.write(item.link, 157, 100);
    header.write("ustar\0", 257);
    header.write("00", 263);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}
function archive(root: string, files: Map<string, Buffer>): Buffer {
  return tar([...files].map(([path, data]) => ({ path: `${root}/${path}`, data })));
}
function inventory(files: Map<string, Buffer>) {
  return [...files]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, bytes]) => ref(path, bytes));
}
interface Changes {
  kit?: (doc: Document, files: Map<string, Buffer>) => void;
  validation?: (doc: Document, files: Map<string, Buffer>) => void;
  approval?: (doc: Document) => void;
  receipt?: (doc: Document) => void;
  map?: (doc: Document) => void;
  loaded?: (files: Map<string, Buffer>) => void;
}
async function fixture(
  changes: Changes = {},
  options: { channel?: "github" | "apps"; assetPrefix?: string } = {},
) {
  const channel = options.channel ?? "github";
  const prefix = options.assetPrefix ?? "";
  const loadedPath = `${prefix}loaded.tar.gz`;
  const directory = await mkdtemp(join(tmpdir(), "crust source-kit test "));
  dirs.push(directory);
  const runtime = Buffer.from("synthetic executable; never run");
  const kitFiles = new Map<string, Buffer>([
    ["LICENSE.txt", Buffer.from("synthetic fixture license")],
    ["instructions.md", Buffer.from("synthetic fixture recipe/probe; not real rebuild evidence")],
  ]);
  const components = ["bun", "tinycc", "webkit"].map((id) => {
    const bytes = tar([{ path: "source/build.sh", data: "echo synthetic", mode: 0o755 }]);
    kitFiles.set(`sources/${id}.tar.gz`, bytes);
    return {
      id,
      role: id === "bun" ? "runtime" : "library",
      source: {
        repository: `https://example.org/${id}`,
        revision: { kind: "git", value: revision },
        archive: ref(`sources/${id}.tar.gz`, bytes),
        upstreamUrl: `https://example.org/${id}/commit/${revision}`,
        acquiredAt: timestamp,
      },
      integration: {
        baseState: "upstream",
        downstreamPatches: [],
        buildDefinitionFiles: [
          {
            componentId: id,
            memberPath: "source/build.sh",
            sha256: sha256("echo synthetic"),
            sizeBytes: Buffer.byteLength("echo synthetic"),
          },
        ],
      },
      licenseFiles: [ref("LICENSE.txt", kitFiles.get("LICENSE.txt") as Buffer)],
      modificationNoticeFiles: [],
      requires: id === "bun" ? ["tinycc", "webkit"] : [],
    };
  });
  const instructions = ref("instructions.md", kitFiles.get("instructions.md") as Buffer);
  const kit = envelope("kit", {
    kitId: "bun-1.4.4-src.r1",
    runtime: { name: "bun", version: "1.4.4", sourceRevision: revision },
    deliveryMethod: "full-source",
    components,
    targets: [
      {
        id: "linux-x64-gnu-default",
        platform: {
          os: "linux",
          arch: "x64",
          abi: "gnu",
          cpuVariant: "default",
          minimumOs: "Linux 5.4",
        },
        componentIds: ["bun", "tinycc", "webkit"],
        recipe: instructions,
        toolchain: instructions,
        prerequisites: [],
        networkPolicy: { mode: "offline-after-prerequisites", prerequisiteAllowlist: [] },
        checks: Object.fromEntries(checkIds.map((id) => [id, instructions])),
      },
    ],
    files: inventory(kitFiles),
  });
  changes.kit?.(kit, kitFiles);
  kitFiles.set("source-manifest.json", Buffer.from(json(kit)));
  const kitBytes = archive(kit.kitId, kitFiles);
  const kitRef = ref(`${prefix}kit.tar.gz`, kitBytes);
  const evidenceFiles = new Map([
    ["report.txt", Buffer.from("synthetic test report, not actual validation")],
  ]);
  const report = ref("report.txt", evidenceFiles.get("report.txt") as Buffer);
  const validation = envelope("validation", {
    sourceKit: kitRef,
    runtimes: [
      {
        id: "runtime-linux-x64",
        targetId: "linux-x64-gnu-default",
        runtimeSha256: sha256(runtime),
        runtimeSizeBytes: runtime.length,
        reportedRevision: revision,
        origin: { kind: "executable", url: "https://example.org/bun", acquiredAt: timestamp },
        buildProvenance: report,
        checks: Object.fromEntries(
          checkIds.map((id) => [
            id,
            {
              outcome: "pass",
              startedAt: timestamp,
              finishedAt: timestamp,
              report,
              logs: [report],
            },
          ]),
        ),
      },
    ],
    files: inventory(evidenceFiles),
  });
  changes.validation?.(validation, evidenceFiles);
  evidenceFiles.set("validation.json", Buffer.from(json(validation)));
  const evidenceBytes = archive("evidence", evidenceFiles);
  const evidenceRef = ref(`${prefix}evidence.tar.gz`, evidenceBytes);
  const approval = envelope("approval", {
    sourceKit: kitRef,
    evidence: [evidenceRef],
    runtimeSha256s: [sha256(runtime)],
    reviewer: {
      name: "Synthetic test reviewer",
      organization: "Test fixture only",
      reviewedAt: timestamp,
    },
    decision: "approved",
    licenseAssessment: components.map(({ id }) => ({
      componentId: id,
      applicableTerms: "Synthetic fixture terms",
      route: "full-source",
      exceptions: "No fixture exceptions",
      permissionsConclusion: "Synthetic fixture conclusion only",
      noticesConclusion: "Synthetic fixture conclusion only",
      noAdditionalModificationNotices: true,
    })),
    acceptedInapplicability: [],
    deliveryPolicy: {
      owner: "Synthetic fixture owner",
      contact: "fixture@example.org",
      audience: "test fixtures",
      channels: [channel],
      retentionBasis: "Synthetic policy",
      minimumRetention: "Synthetic commitment",
      legalHold: "Synthetic fixture hold process",
      restoration: "Synthetic restore procedure",
    },
  });
  changes.approval?.(approval);
  const approvalBytes = Buffer.from(json(approval));
  const approvalRef = ref(`${prefix}approval.json`, approvalBytes);
  const location = (path: string) => ({
    channel,
    url:
      channel === "github"
        ? `https://github.com/example/fixture/releases/download/v1.0.0/${path}`
        : `https://artifacts.example.org/releases/crust/1.0.0+fixture/${path}`,
  });
  const receipt = envelope("receipt", {
    kitId: kit.kitId,
    targetId: "linux-x64-gnu-default",
    runtimeSha256: sha256(runtime),
    sourceKit: kitRef,
    evidence: [evidenceRef],
    approval: approvalRef,
    deliveryLocations: [approvalRef, evidenceRef, kitRef].map((item) => ({
      ...location(item.path),
      assetPath: item.path,
    })),
  });
  changes.receipt?.(receipt);
  const receiptBytes = Buffer.from(json(receipt));
  const loadedFiles = new Map([
    ["runtime/bun", runtime],
    ["runtime/licenses/source-kit.json", receiptBytes],
    ["README.md", Buffer.from("Synthetic loaded fixture")],
  ]);
  changes.loaded?.(loadedFiles);
  const loadedBytes = archive("crust-loaded", loadedFiles);
  const map = envelope("delivery", {
    release: {
      crustCommit: revision,
      ...(channel === "github"
        ? { public: { version: "1.0.0", tag: "v1.0.0" } }
        : { lan: { appsVersion: "1.0.0+fixture", npmVersion: "1.0.0-ci.1.fixture" } }),
    },
    assets: [
      { ...approvalRef, role: "approval", locations: [location(approvalRef.path)] },
      { ...evidenceRef, role: "evidence", locations: [location(evidenceRef.path)] },
      { ...kitRef, role: "source-kit", locations: [location(kitRef.path)] },
      {
        ...ref(loadedPath, loadedBytes),
        role: "loaded-archive",
        locations: [location(loadedPath)],
      },
    ],
    loadedArtifacts: [
      {
        assetPath: loadedPath,
        targetId: "linux-x64-gnu-default",
        runtimeSha256: sha256(runtime),
        receiptPath: "runtime/licenses/source-kit.json",
        receiptSha256: sha256(receiptBytes),
        sourceKitPath: kitRef.path,
        evidencePaths: [evidenceRef.path],
        approvalPath: approvalRef.path,
      },
    ],
  });
  changes.map?.(map);
  const files = new Map([
    [approvalRef.path, approvalBytes],
    [evidenceRef.path, evidenceBytes],
    [kitRef.path, kitBytes],
    [loadedPath, loadedBytes],
    ["source-delivery.json", Buffer.from(json(map))],
  ]);
  for (const [path, bytes] of files) await Bun.write(join(directory, path), bytes);
  await Bun.write(
    join(directory, "SHA256SUMS"),
    [...files].map(([path, bytes]) => `${sha256(bytes)}  ${path}\n`).join(""),
  );
  return { directory, kit, validation, approval, receipt, map };
}

async function combinedFixture(...parts: Awaited<ReturnType<typeof fixture>>[]) {
  const directory = await mkdtemp(join(tmpdir(), "crust combined source-kit test "));
  dirs.push(directory);
  const map = structuredClone(parts[0].map);
  map.assets = parts
    .flatMap((part) => part.map.assets)
    .sort((a: Document, b: Document) => (a.path < b.path ? -1 : 1));
  map.loadedArtifacts = parts
    .flatMap((part) => part.map.loadedArtifacts)
    .sort((a: Document, b: Document) => (a.assetPath < b.assetPath ? -1 : 1));
  const files = new Map<string, Buffer>();
  for (const part of parts) {
    for (const asset of part.map.assets) {
      if (files.has(asset.path)) throw new Error("fixture asset names must be distinct");
      files.set(asset.path, await readFile(join(part.directory, asset.path)));
    }
  }
  files.set("source-delivery.json", Buffer.from(json(map)));
  for (const [path, bytes] of files) await Bun.write(join(directory, path), bytes);
  await Bun.write(
    join(directory, "SHA256SUMS"),
    [...files].map(([path, bytes]) => `${sha256(bytes)}  ${path}\n`).join(""),
  );
  return directory;
}

describe("strict source-kit record schemas", () => {
  test.each([
    "0.0.0",
    "1.2.3",
    "1.2.3-alpha.1",
    "1.2.3-0",
    "1.2.3-01a",
    "1.2.3+build.001",
    "1.2.3-rc.1+build.5",
  ])("accepts exact package revision %s", async (value) => {
    const { kit } = await fixture();
    kit.components[1].source.revision = { kind: "package", value };
    expect(validateRecord(json(kit)).components[1].source.revision.value).toBe(value);
  });
  test.each([
    "^1.2.3",
    "~1.2.3",
    ">=1.2.3",
    "1.2.x",
    "*",
    "latest",
    "next",
    "v1.2.3",
    "1.2",
    "01.2.3",
    "1.02.3",
    "1.2.03",
    "1.2.3-01",
    "1.2.3-alpha.01",
    "1.2.3-",
    "1.2.3+",
    "1.2.3+build..5",
    " 1.2.3",
    "1.2.3\n",
  ])("rejects non-exact or malformed package revision %s", async (value) => {
    const { kit } = await fixture();
    kit.components[1].source.revision = { kind: "package", value };
    expect(() => validateRecord(json(kit))).toThrow();
  });
  test("all five schemas serialize as local 2020-12 schemas", () => {
    expect(Object.keys(schemas)).toHaveLength(5);
    for (const [kind, schema] of Object.entries(schemas)) {
      const parsed = JSON.parse(JSON.stringify(schema));
      expect(parsed.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(parsed.properties.kind.const).toBe(kind);
      expect(parsed.additionalProperties).toBe(false);
      expect(JSON.stringify(parsed)).not.toContain('"$ref"');
    }
  });
  test("all complete synthetic records pass; unknown and missing fields fail for every kind", async () => {
    const data = await fixture();
    for (const doc of [data.kit, data.validation, data.approval, data.receipt, data.map]) {
      expect(validateRecord(json(doc)).kind).toBe(doc.kind);
      expect(() => validateRecord(json({ ...doc, typo: true }))).toThrow("undeclared field");
      const incomplete = { ...doc };
      delete incomplete.schemaVersion;
      expect(() => validateRecord(json(incomplete))).toThrow("required field");
      expect(() => validateRecord(json({ ...doc, schemaVersion: 2 }))).toThrow();
      expect(() => validateRecord(json({ ...doc, status: "draft" }))).toThrow("draft");
    }
  });
  test("draft authoring is explicit, blocked and supports unknowns", async () => {
    const { kit } = await fixture();
    kit.status = "draft";
    kit.runtime.sourceRevision = null;
    kit.unresolved = [
      { id: "source", description: "Acquire full source", blocksPublication: true },
    ];
    expect(() => validateRecord(json(kit))).toThrow();
    expect(validateRecord(json(kit), { allowDraft: true }).status).toBe("draft");
    kit.unresolved = [];
    expect(() => validateRecord(json(kit), { allowDraft: true })).toThrow("blockers");
  });
  test.each([
    '{"a":1,"a":2}',
    '{"nested":{"a":1,"\\u0061":2}}',
    '{"a":1,}',
    "[1,]",
    '{"a":01}',
    '{"a":true} trailing',
    '{"a":"unterminated}',
    `${"[".repeat(66)}0${"]".repeat(66)}`,
  ])("rejects ambiguous/malformed JSON: %s", (text) => {
    expect(() => parseJson(text)).toThrow();
  });
  test("safe parser preserves special property names without prototype mutation", () => {
    const value = parseJson('{"__proto__":{"polluted":true}}') as Document;
    expect(Object.hasOwn(value, "__proto__")).toBe(true);
    expect(({} as Document).polluted).toBeUndefined();
  });
  const mutations: [string, (doc: Document) => void][] = [
    [
      "unsafe path",
      (doc) => {
        doc.files[0].path = "../secret";
      },
    ],
    [
      "absolute path",
      (doc) => {
        doc.files[0].path = "/etc/passwd";
      },
    ],
    [
      "windows path",
      (doc) => {
        doc.files[0].path = "C:\\secret";
      },
    ],
    [
      "case collision",
      (doc) => {
        doc.files.push({ ...doc.files[0], path: doc.files[0].path.toLowerCase() });
      },
    ],
    [
      "duplicate component",
      (doc) => {
        doc.components.push(doc.components[0]);
      },
    ],
    [
      "unknown dependency",
      (doc) => {
        doc.components[0].requires = ["absent"];
      },
    ],
    [
      "missing closure",
      (doc) => {
        doc.targets[0].componentIds = ["bun", "webkit"];
      },
    ],
    [
      "wrong revision",
      (doc) => {
        doc.runtime.sourceRevision = "b".repeat(40);
      },
    ],
    [
      "empty inventory",
      (doc) => {
        doc.files = [];
      },
    ],
    [
      "invalid hash",
      (doc) => {
        doc.files[0].sha256 = "A".repeat(64);
      },
    ],
    [
      "unsafe size",
      (doc) => {
        doc.files[0].sizeBytes = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      "null field",
      (doc) => {
        doc.runtime.version = null;
      },
    ],
    [
      "placeholder",
      (doc) => {
        doc.runtime.version = "TBD";
      },
    ],
    [
      "invalid UTC date",
      (doc) => {
        doc.components[0].source.acquiredAt = "2026-02-30T00:00:00Z";
      },
    ],
    [
      "unknown nested field",
      (doc) => {
        doc.targets[0].networkPolicy.fallbackOnline = true;
      },
    ],
    [
      "blocker on complete",
      (doc) => {
        doc.unresolved = [{ id: "gap", description: "source gap", blocksPublication: true }];
      },
    ],
    [
      "unnamespaced extension",
      (doc) => {
        doc.extensions = { trustMe: true };
      },
    ],
  ];
  test.each(mutations)("rejects %s", async (_, mutate) => {
    const { kit } = await fixture();
    mutate(kit);
    expect(() => validateRecord(json(kit))).toThrow();
  });
  test("does not accept failed/skipped checks or missing reports", async () => {
    const { validation } = await fixture();
    for (const outcome of ["fail", "skipped", "not-applicable"]) {
      const doc = structuredClone(validation);
      doc.runtimes[0].checks["baseline-rebuild"].outcome = outcome;
      expect(() => validateRecord(json(doc))).toThrow();
    }
    delete validation.runtimes[0].checks["baseline-rebuild"].report;
    expect(() => validateRecord(json(validation))).toThrow("required field");
  });
  test("compares timestamp fractions chronologically", async () => {
    const { validation } = await fixture();
    const check = validation.runtimes[0].checks["baseline-rebuild"];
    check.startedAt = "2026-01-01T00:00:00.100Z";
    check.finishedAt = "2026-01-01T00:00:00Z";
    expect(() => validateRecord(json(validation))).toThrow("before");
  });
  test("extensions cannot smuggle infinite numbers", async () => {
    const { kit } = await fixture();
    const text = json({ ...kit, extensions: { "org.example/value": 123 } }).replace("123", "1e999");
    expect(() => validateRecord(text)).toThrow("non-finite");
  });
  test.each([
    "https://github.com/example/fixture/releases/latest/kit.tar.gz",
    "https://github.com/example/fixture/releases/download/latest/kit.tar.gz",
    "https://github.com/example/fixture/releases/download/v1/kit.tar.gz?token=secret",
    "https://user:secret@github.com/example/fixture/releases/download/v1/kit.tar.gz",
    "https://internal.example/kit.tar.gz",
    "http://github.com/example/fixture/releases/download/v1/kit.tar.gz",
  ])("rejects unsafe public delivery URL %s", async (url) => {
    const { receipt } = await fixture();
    receipt.deliveryLocations[0].url = url;
    expect(() => validateRecord(json(receipt))).toThrow();
  });
});

describe("bounded tar inspection without extraction", () => {
  test("nested relative symlink resolves against its containing directory", async () => {
    const entries = await inspectArchive(
      tar([
        { path: "dest", data: "destination" },
        { path: "sub/link", type: "2", link: "../dest" },
      ]),
      { source: true },
    );
    expect(entries.get("sub/link")?.link).toBe("dest");
  });
  test("nested relative symlink cannot normalize away a file ancestor", async () => {
    await expect(
      inspectArchive(
        tar([
          { path: "file", data: "file" },
          { path: "dest", data: "destination" },
          { path: "sub/link", type: "2", link: "../file/../dest" },
        ]),
        { source: true },
      ),
    ).rejects.toThrow("link ancestor");
  });
  test.each(["1", "2"])("link type %s rejects unresolvable raw ancestors", async (type) => {
    for (const link of ["file/../dest", "absent/../dest", "file/.", "file/", "absent/./../dest"]) {
      await expect(
        inspectArchive(
          tar([
            { path: "file", data: "file" },
            { path: "dest", data: "destination" },
            { path: "link", type, link },
          ]),
          { source: true },
        ),
      ).rejects.toThrow(link.endsWith("/") ? "unsafe or non-portable" : "link ancestor");
    }
  });
  test.each(["1", "2"])(
    "link type %s accepts explicit and implied directory ancestors",
    async (type) => {
      for (const explicit of [false, true]) {
        const entries: TarItem[] = [
          { path: "dest", data: "destination" },
          { path: "directory/child", data: "child" },
          { path: "link", type, link: "directory/../dest" },
        ];
        if (explicit) entries.push({ path: "directory", type: "5" });
        const result = await inspectArchive(tar(entries), { source: true });
        expect(result.get("link")?.link).toBe("dest");
        if (type === "1") expect(result.get("link")?.data.toString()).toBe("destination");
      }
    },
  );
  test("source links, hardlinks, and executable modes are preserved", async () => {
    const bytes = tar([
      { path: "src/run", data: "exec", mode: 0o755 },
      { path: "src/link", type: "2", link: "run" },
      { path: "src/hard", type: "1", link: "src/run" },
    ]);
    const result = await inspectArchive(bytes, { source: true });
    expect(result.get("src/run")?.mode).toBe(0o755);
    expect(result.get("src/link")?.link).toBe("src/run");
    expect(result.get("src/hard")?.data.toString()).toBe("exec");
    await expect(inspectArchive(bytes)).rejects.toThrow("forbidden");
  });
  const unsafe: [string, TarItem[]][] = [
    ["traversal", [{ path: "../escape" }]],
    ["absolute", [{ path: "/escape" }]],
    ["duplicate", [{ path: "a" }, { path: "a" }]],
    ["case collision", [{ path: "A" }, { path: "a" }]],
    ["ancestor collision", [{ path: "A/a" }, { path: "a/b" }]],
    ["device", [{ path: "device", type: "3" }]],
    ["fifo", [{ path: "fifo", type: "6" }]],
    ["sparse", [{ path: "sparse", type: "S" }]],
    ["escaping link", [{ path: "src/link", type: "2", link: "../../escape" }]],
    ["absolute link", [{ path: "src/link", type: "2", link: "/escape" }]],
    ["dangling link", [{ path: "src/link", type: "2", link: "absent" }]],
    [
      "link chain",
      [
        { path: "a", data: "a" },
        { path: "b", type: "2", link: "a" },
        { path: "c", type: "2", link: "b" },
      ],
    ],
    [
      "link traversal hidden by normalization",
      [
        { path: "victim", data: "x" },
        { path: "src/alias", type: "2", link: ".." },
        { path: "src/go", type: "2", link: "alias/../../victim" },
      ],
    ],
    ["file ancestor", [{ path: "a", data: "a" }, { path: "a/b" }]],
    ["link ancestor", [{ path: "a", type: "2", link: "." }, { path: "a/b" }]],
    [
      "hardlink directory",
      [
        { path: "dir", type: "5" },
        { path: "link", type: "1", link: "dir" },
      ],
    ],
  ];
  test.each(unsafe)("rejects %s", async (_, entries) => {
    await expect(inspectArchive(tar(entries), { source: true })).rejects.toThrow();
  });
  test("bounded expansion, members, depth, compressed size, and shared budget", async () => {
    const bytes = tar([{ path: "a/b", data: Buffer.alloc(8192) }, { path: "c" }]);
    for (const overrides of [
      { expandedBytes: 1024 },
      { members: 1 },
      { depth: 1 },
      { compressedBytes: 1 },
    ]) {
      await expect(
        inspectArchive(bytes, { limits: { ...defaultLimits, ...overrides } }),
      ).rejects.toThrow();
    }
    await expect(
      inspectArchive(bytes, {
        limits: { ...defaultLimits, expandedBytes: 10240 },
        budget: { bytes: 8192, members: 0 },
      }),
    ).rejects.toThrow("expansion");
  });
  test("incomplete limits and invalid budgets fail closed", async () => {
    const bytes = tar([{ path: "file", data: "x" }]);
    await expect(
      inspectArchive(bytes, {
        limits: {} as typeof defaultLimits,
      }),
    ).rejects.toThrow("limit");
    await expect(
      inspectArchive(bytes, {
        budget: { bytes: Number.NaN, members: 0 },
      }),
    ).rejects.toThrow("budget");
  });
  test("corrupt, truncated, and concatenated nonzero tar trailers fail", async () => {
    const bytes = tar([{ path: "file", data: "content" }]);
    const { gunzipSync } = await import("node:zlib");
    const raw = gunzipSync(bytes);
    const corrupt = Buffer.from(raw);
    corrupt[0] ^= 1;
    await expect(inspectArchive(gzipSync(corrupt))).rejects.toThrow("checksum");
    await expect(inspectArchive(gzipSync(raw.subarray(0, 700)))).rejects.toThrow();
    await expect(inspectArchive(Buffer.from("not gzip"))).rejects.toThrow();
    await expect(
      inspectArchive(gzipSync(Buffer.concat([raw, Buffer.from("tail")]))),
    ).rejects.toThrow();
  });
  test("PAX path override is checked and unknown PAX semantics rejected", async () => {
    const field = (key: string, value: string) => {
      const body = `${key}=${value}\n`;
      let length = Buffer.byteLength(body) + 2;
      while (Buffer.byteLength(body) + String(length).length + 1 !== length) {
        length = Buffer.byteLength(body) + String(length).length + 1;
      }
      return `${length} ${body}`;
    };
    await expect(
      inspectArchive(
        tar([{ path: "pax", type: "x", data: field("path", "../escape") }, { path: "safe" }]),
      ),
    ).rejects.toThrow("unsafe");
    await expect(
      inspectArchive(
        tar([{ path: "pax", type: "x", data: field("GNU.sparse.size", "1") }, { path: "safe" }]),
      ),
    ).rejects.toThrow("unsupported");
    const result = await inspectArchive(
      tar([
        { path: "pax", type: "x", data: field("path", "safe/renamed") },
        { path: "old", data: "x" },
      ]),
    );
    expect(result.has("safe/renamed")).toBe(true);
  });
  test("rooted archives require exactly one nonempty root", async () => {
    expect(() => rooted(new Map())).toThrow();
    expect(() =>
      rooted(
        new Map([
          ["a/file", { path: "a/file", type: "file", mode: 0, data: Buffer.alloc(0) }],
          ["b/file", { path: "b/file", type: "file", mode: 0, data: Buffer.alloc(0) }],
        ]),
      ),
    ).toThrow("one archive root");
  });
});

describe("delivery byte and graph validation", () => {
  test("one kit ID cannot identify different archive bytes", async () => {
    const first = await fixture({}, { assetPrefix: "a-" });
    const second = await fixture(
      {
        kit: (doc) => {
          doc.runtime.version = "1.4.5";
        },
      },
      { assetPrefix: "b-" },
    );
    expect(first.kit.kitId).toBe(second.kit.kitId);
    expect(first.receipt.sourceKit.sha256).not.toBe(second.receipt.sourceKit.sha256);
    await expect(validateDelivery(await combinedFixture(first, second))).rejects.toThrow("kitId");
  });
  test("distinct immutable kit IDs may coexist", async () => {
    const first = await fixture({}, { assetPrefix: "a-" });
    const second = await fixture(
      {
        kit: (doc) => {
          doc.kitId = "bun-1.4.5-src.r1";
          doc.runtime.version = "1.4.5";
        },
      },
      { assetPrefix: "b-" },
    );
    expect(await validateDelivery(await combinedFixture(first, second))).toEqual({
      loadedArtifacts: 2,
      sourceKits: 2,
      runtimes: 1,
    });
  });
  test("identical kit bytes may be delivered under multiple filenames", async () => {
    const first = await fixture({}, { assetPrefix: "a-" });
    const second = await fixture({}, { assetPrefix: "b-" });
    expect(first.receipt.sourceKit.sha256).toBe(second.receipt.sourceKit.sha256);
    expect(await validateDelivery(await combinedFixture(first, second))).toEqual({
      loadedArtifacts: 2,
      sourceKits: 2,
      runtimes: 1,
    });
  });
  test.each([...checkIds])("approval must not predate %s completion", async (checkId) => {
    const { directory } = await fixture({
      validation: (doc) => {
        doc.runtimes[0].checks[checkId].finishedAt = "2026-01-01T00:00:01Z";
      },
    });
    await expect(validateDelivery(directory)).rejects.toThrow("predates referenced check");
  });
  test.each([
    ["earlier", timestamp, false],
    ["equal", "2026-01-01T00:00:01Z", true],
  ] as const)(
    "second evidence archive enforces %s approval timing",
    async (_, reviewedAt, accepted) => {
      const evidencePath = "z-evidence.tar.gz";
      const evidenceUrl = `https://github.com/example/fixture/releases/download/v1.0.0/${evidencePath}`;
      let evidenceBytes: Buffer = Buffer.alloc(0);
      const { directory, map } = await fixture({
        validation: (doc, files) => {
          const later = structuredClone(doc);
          later.runtimes[0].checks["loaded-smoke"].finishedAt = "2026-01-01T00:00:01Z";
          const evidenceFiles = new Map(files);
          evidenceFiles.set("validation.json", Buffer.from(json(later)));
          evidenceBytes = archive("evidence", evidenceFiles);
        },
        approval: (doc) => {
          doc.evidence.push(ref(evidencePath, evidenceBytes));
          doc.reviewer.reviewedAt = reviewedAt;
        },
        receipt: (doc) => {
          doc.evidence.push(ref(evidencePath, evidenceBytes));
          doc.deliveryLocations.push({
            channel: "github",
            assetPath: evidencePath,
            url: evidenceUrl,
          });
        },
        map: (doc) => {
          doc.assets.push({
            ...ref(evidencePath, evidenceBytes),
            role: "evidence",
            locations: [{ channel: "github", url: evidenceUrl }],
          });
          doc.loadedArtifacts[0].evidencePaths.push(evidencePath);
        },
      });
      await Bun.write(join(directory, evidencePath), evidenceBytes);
      const paths = [...map.assets.map((asset: Document) => asset.path), "source-delivery.json"];
      const sums = await Promise.all(
        paths.map(
          async (path: string) => `${sha256(await readFile(join(directory, path)))}  ${path}\n`,
        ),
      );
      await Bun.write(join(directory, "SHA256SUMS"), sums.join(""));
      if (accepted) {
        expect(await validateDelivery(directory)).toEqual({
          loadedArtifacts: 1,
          sourceKits: 1,
          runtimes: 1,
        });
      } else {
        await expect(validateDelivery(directory)).rejects.toThrow("predates referenced check");
      }
    },
  );
  test("approval dated years before the evidence is rejected", async () => {
    const { directory } = await fixture({
      approval: (doc) => {
        doc.reviewer.reviewedAt = "2000-01-01T00:00:00Z";
      },
    });
    await expect(validateDelivery(directory)).rejects.toThrow("predates referenced check");
  });
  test.each([
    [timestamp, timestamp],
    [timestamp, "2026-01-01T00:00:01Z"],
    [timestamp, "2026-01-01T00:00:00.100Z"],
    ["2026-01-01T00:00:00.100Z", "2026-01-01T00:00:00.1Z"],
  ])("check finishing %s may be approved at %s", async (finishedAt, reviewedAt) => {
    const { directory } = await fixture({
      validation: (doc) => {
        for (const check of Object.values(doc.runtimes[0].checks) as Document[]) {
          check.finishedAt = finishedAt;
        }
      },
      approval: (doc) => {
        doc.reviewer.reviewedAt = reviewedAt;
      },
    });
    expect((await validateDelivery(directory)).loadedArtifacts).toBe(1);
  });
  test("chronology covers every runtime in referenced evidence", async () => {
    const { directory } = await fixture({
      validation: (doc) => {
        const later = structuredClone(doc.runtimes[0]);
        later.id = "runtime-z-extra";
        later.runtimeSha256 = "b".repeat(64);
        later.checks["loaded-smoke"].finishedAt = "2026-01-01T00:00:00.001Z";
        doc.runtimes.push(later);
      },
      approval: (doc) => {
        doc.runtimeSha256s.push("b".repeat(64));
        doc.runtimeSha256s.sort();
      },
    });
    await expect(validateDelivery(directory)).rejects.toThrow("predates referenced check");
  });
  test.each([
    ["github", "https://github.com/unrelated/fixture/releases/download/v1.0.0/"],
    ["github", "https://github.com/example/other/releases/download/v1.0.0/"],
    ["github", "https://github.com:444/example/fixture/releases/download/v1.0.0/"],
    ["apps", "https://other.example.org/releases/crust/1.0.0+fixture/"],
    ["apps", "https://artifacts.example.org:444/releases/crust/1.0.0+fixture/"],
    ["apps", "https://artifacts.example.org/releases/crust/older/"],
  ] as const)("rejects consistently rebound %s source URLs at %s", async (channel, prefix) => {
    const { directory } = await fixture(
      {
        receipt: (doc) => {
          for (const location of doc.deliveryLocations)
            location.url = `${prefix}${location.assetPath}`;
        },
        map: (doc) => {
          for (const asset of doc.assets) {
            if (asset.role !== "loaded-archive") asset.locations[0].url = `${prefix}${asset.path}`;
          }
        },
      },
      { channel },
    );
    await expect(validateDelivery(directory)).rejects.toThrow("release URL prefix");
  });
  test("LAN sibling assets pass", async () => {
    const { directory } = await fixture({}, { channel: "apps" });
    expect((await validateDelivery(directory)).loadedArtifacts).toBe(1);
  });
  test("each channel may have its own consistent release prefix", async () => {
    const appsUrl = (path: string) =>
      `https://artifacts.example.org/releases/crust/1.0.0+fixture/${path}`;
    const { directory } = await fixture({
      approval: (doc) => {
        doc.deliveryPolicy.channels = ["apps", "github"];
      },
      receipt: (doc) => {
        doc.deliveryLocations.push(
          ...doc.deliveryLocations.map((item: Document) => ({
            ...item,
            channel: "apps",
            url: appsUrl(item.assetPath),
          })),
        );
      },
      map: (doc) => {
        doc.release.lan = { appsVersion: "1.0.0+fixture", npmVersion: "1.0.0-ci.1.fixture" };
        for (const asset of doc.assets) {
          asset.locations.unshift({ channel: "apps", url: appsUrl(asset.path) });
        }
      },
    });
    expect((await validateDelivery(directory)).loadedArtifacts).toBe(1);
  });
  test("complete synthetic graph passes with matching actual bytes", async () => {
    const { directory } = await fixture();
    expect(await validateDelivery(directory)).toEqual({
      loadedArtifacts: 1,
      sourceKits: 1,
      runtimes: 1,
    });
  });
  const invalid: [string, Changes, string][] = [
    [
      "missing inventory file",
      {
        kit: (_, files) => {
          files.delete("LICENSE.txt");
        },
      },
      "missing",
    ],
    [
      "unexpected kit file",
      {
        kit: (_, files) => {
          files.set("extra", Buffer.from("extra"));
        },
      },
      "unexpected",
    ],
    [
      "nested member digest",
      {
        kit: (doc) => {
          doc.components[0].integration.buildDefinitionFiles[0].sha256 = "b".repeat(64);
        },
      },
      "binding",
    ],
    [
      "unknown nested component",
      {
        kit: (doc) => {
          doc.components[0].integration.buildDefinitionFiles[0].componentId = "absent";
        },
      },
      "unknown nested",
    ],
    [
      "kit self hash",
      {
        kit: (doc) => {
          doc.files.push(ref("source-manifest.json", ""));
          doc.files.sort((a: Document, b: Document) => (a.path < b.path ? -1 : 1));
        },
      },
      "self-hash",
    ],
    [
      "missing evidence report",
      {
        validation: (_, files) => {
          files.delete("report.txt");
        },
      },
      "missing",
    ],
    [
      "unknown evidence target",
      {
        validation: (doc) => {
          doc.runtimes[0].targetId = "other";
        },
      },
      "unknown",
    ],
    [
      "revision substitution",
      {
        validation: (doc) => {
          doc.runtimes[0].reportedRevision = "b".repeat(40);
        },
      },
      "binding",
    ],
    [
      "approval substitution",
      {
        approval: (doc) => {
          doc.sourceKit = { ...doc.sourceKit, sha256: "b".repeat(64) };
        },
      },
      "binding",
    ],
    [
      "unapproved runtime",
      {
        approval: (doc) => {
          doc.runtimeSha256s = ["b".repeat(64)];
        },
      },
      "binding",
    ],
    [
      "missing assessment",
      {
        approval: (doc) => {
          doc.licenseAssessment.pop();
        },
      },
      "binding",
    ],
    [
      "no modification review",
      {
        approval: (doc) => {
          doc.licenseAssessment[0].noAdditionalModificationNotices = false;
        },
      },
      "explicit review",
    ],
    [
      "missing retention policy",
      {
        approval: (doc) => {
          delete doc.deliveryPolicy.retentionBasis;
        },
      },
      "required",
    ],
    [
      "rejected review",
      {
        approval: (doc) => {
          doc.decision = "rejected";
        },
      },
      "not granted",
    ],
    [
      "wrong receipt target",
      {
        receipt: (doc) => {
          doc.targetId = "other";
        },
      },
      "binding",
    ],
    [
      "wrong receipt kit",
      {
        receipt: (doc) => {
          doc.kitId = "other";
        },
      },
      "binding",
    ],
    [
      "wrong receipt runtime",
      {
        receipt: (doc) => {
          doc.runtimeSha256 = "b".repeat(64);
        },
      },
      "binding",
    ],
    [
      "wrong receipt URL",
      {
        receipt: (doc) => {
          doc.deliveryLocations[0].url = doc.deliveryLocations[0].url.replace("v1.0.0", "v2.0.0");
        },
      },
      "differs",
    ],
    [
      "runtime byte substitution",
      {
        loaded: (files) => {
          files.set("runtime/bun", Buffer.from("changed"));
        },
      },
      "binding",
    ],
    [
      "no matching runtime evidence",
      {
        validation: (doc) => {
          doc.runtimes[0].runtimeSizeBytes++;
        },
      },
      "binding",
    ],
    [
      "map receipt hash",
      {
        map: (doc) => {
          doc.loadedArtifacts[0].receiptSha256 = "b".repeat(64);
        },
      },
      "binding",
    ],
    [
      "wrong-role edge",
      {
        map: (doc) => {
          doc.loadedArtifacts[0].sourceKitPath = "approval.json";
        },
      },
      "wrong-role",
    ],
    [
      "unmapped archive",
      {
        map: (doc) => {
          doc.loadedArtifacts = [];
        },
      },
      "too few",
    ],
    [
      "URL release substitution",
      {
        map: (doc) => {
          doc.assets[0].locations[0].url = doc.assets[0].locations[0].url.replace(
            "v1.0.0",
            "v2.0.0",
          );
        },
      },
      "tag differs",
    ],
    [
      "URL asset substitution",
      {
        map: (doc) => {
          doc.assets[0].locations[0].url = doc.assets[0].locations[0].url.replace(
            "approval.json",
            "other.json",
          );
        },
      },
      "basename",
    ],
    [
      "channel mismatch",
      {
        map: (doc) => {
          doc.release.lan = { appsVersion: "1.0.0+sha", npmVersion: "1.0.0-ci.1.sha" };
          doc.assets[0].locations = [
            { channel: "apps", url: "https://artifacts.example.org/releases/1/approval.json" },
          ];
        },
      },
      "unavailable",
    ],
  ];
  test.each(invalid)("rejects %s", async (_, changes, message) => {
    const { directory } = await fixture(changes);
    await expect(validateDelivery(directory)).rejects.toThrow(message);
  });
  test("TinyCC omission needs evidence and explicit review, never a silent skip", async () => {
    const omit = (doc: Document) => {
      doc.components = doc.components.filter((item: Document) => item.id !== "tinycc");
      doc.components[0].requires = ["webkit"];
      doc.targets[0].componentIds = ["bun", "webkit"];
    };
    const na = (doc: Document) => {
      doc.runtimes[0].checks["tinycc-modification"].outcome = "not-applicable";
      doc.runtimes[0].checks["tinycc-modification"].reason = "Synthetic target excludes TinyCC";
    };
    const assess = (doc: Document) => {
      doc.licenseAssessment = doc.licenseAssessment.filter(
        (item: Document) => item.componentId !== "tinycc",
      );
    };
    const denied = await fixture({ kit: omit, validation: na, approval: assess });
    await expect(validateDelivery(denied.directory)).rejects.toThrow("not accepted");
    const accepted = await fixture({
      kit: omit,
      validation: na,
      approval: (doc) => {
        assess(doc);
        doc.acceptedInapplicability = [
          {
            targetId: "linux-x64-gnu-default",
            checkId: "tinycc-modification",
            reason: "Synthetic target excludes TinyCC",
          },
        ];
      },
    });
    expect((await validateDelivery(accepted.directory)).loadedArtifacts).toBe(1);
  });
  test("asset tampering, missing checksums, and extra files fail", async () => {
    const data = await fixture();
    await Bun.write(join(data.directory, "approval.json"), "tampered");
    await expect(validateDelivery(data.directory)).rejects.toThrow("binding");
    const sums = await fixture();
    await Bun.write(join(sums.directory, "SHA256SUMS"), "");
    await expect(validateDelivery(sums.directory)).rejects.toThrow("missing checksum");
    const extra = await fixture();
    await Bun.write(join(extra.directory, "extra"), "not inventoried");
    await expect(validateDelivery(extra.directory)).rejects.toThrow("unexpected");
  });
  test("symlinked release assets are rejected rather than followed", async () => {
    const { directory } = await fixture();
    const { symlink, rename } = await import("node:fs/promises");
    await rename(join(directory, "approval.json"), join(directory, "original"));
    await symlink("original", join(directory, "approval.json"));
    await expect(validateDelivery(directory)).rejects.toThrow("invalid");
  });
  test("CLI validates local delivery and fails closed on draft and invalid usage", async () => {
    const data = await fixture();
    const cli = resolve(import.meta.dir, "../utils/validate-source-kit.ts");
    const run = async (...args: string[]) => {
      const child = Bun.spawn([process.execPath, cli, ...args], { stdout: "pipe", stderr: "pipe" });
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      return { code, stdout, stderr };
    };
    expect((await run("delivery", data.directory)).code).toBe(0);
    const schema = await run("schema", "crust.bun-source-kit");
    expect(schema.code).toBe(0);
    expect(JSON.parse(schema.stdout).properties.kind.const).toBe("crust.bun-source-kit");
    expect((await run()).code).toBe(1);
    expect((await run("schema", "__proto__")).code).toBe(1);
    expect((await run("record", join(data.directory, "approval.json"))).code).toBe(0);
    const approval = JSON.parse(await readFile(join(data.directory, "approval.json"), "utf8"));
    approval.status = "draft";
    await Bun.write(join(data.directory, "approval.json"), json(approval));
    expect((await run("record", join(data.directory, "approval.json"))).code).toBe(1);
  });
});
