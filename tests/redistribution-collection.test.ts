import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { type Acquisition, catalog } from "../utils/redistribution/catalog";
import {
  type Collected,
  catalogHash,
  collect,
  type Fetcher,
  limits,
  readCollection,
  select,
  validateCatalog,
  validateUrl,
} from "../utils/redistribution/collect";
import { parseJsonc } from "../utils/redistribution/jsonc";
import { reconcile } from "../utils/redistribution/reconcile";
import { libarchiveSources, sourceScope } from "../utils/redistribution/scope";
import { validateRedistribution } from "../utils/release-readiness";
import { inspectArchive, sha256 } from "../utils/source-kit/archive";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function directory() {
  const dir = await mkdtemp(join(tmpdir(), "crust collection "));
  dirs.push(dir);
  return dir;
}
const url = `https://raw.githubusercontent.com/example/project/${"a".repeat(40)}/LICENSE`;
function item(overrides: Partial<Acquisition> = {}): Acquisition {
  return {
    path: "LICENSES/test.txt",
    component: "test",
    identity: `example/project@${"a".repeat(40)}`,
    url,
    selection: { kind: "full" },
    role: "notice",
    ...overrides,
  };
}
const fetcher =
  (body: string | Buffer): Fetcher =>
  async () =>
    new Response(body);
async function saved(result: Collected): Promise<string> {
  const dir = await directory();
  await mkdir(join(dir, "objects"));
  for (const [hash, bytes] of result.objects) await writeFile(join(dir, "objects", hash), bytes);
  await writeFile(join(dir, "collection.json"), JSON.stringify(result.report));
  return dir;
}
function tar(name: string, text: string, gnu = false, extension = false, type = "0") {
  const data = Buffer.from(text);
  const header = Buffer.alloc(512);
  const octal = (n: number, length: number) => `${n.toString(8).padStart(length - 1, "0")}\0`;
  header.write(name, 0);
  for (const [offset, length, value] of [
    [100, 8, 420],
    [108, 8, 0],
    [116, 8, 0],
    [124, 12, data.length],
    [136, 12, 0],
  ]) {
    header.write(octal(value, length), offset);
  }
  header.fill(32, 148, 156);
  header.write(type, 156);
  header.write(gnu ? "ustar  \0" : "ustar\0" + "00", 257);
  if (extension) header[345] = 1;
  header.write(
    `${header
      .reduce((sum, byte) => sum + byte, 0)
      .toString(8)
      .padStart(6, "0")}\0 `,
    148,
  );
  return gzipSync(
    Buffer.concat([
      header,
      data,
      Buffer.alloc((512 - (data.length % 512)) % 512),
      Buffer.alloc(1024),
    ]),
  );
}

test("catalog covers every existing notice and exactly 106 documented upstream materials", async () => {
  validateCatalog(catalog);
  expect(catalog.filter((entry) => entry.role === "notice")).toHaveLength(106);
  expect(catalog.filter((entry) => entry.role === "input")).toHaveLength(132);
  const materials = resolve(
    import.meta.dir,
    "../packages/crust-loaded/redistribution/bun-1.4.4/materials",
  );
  for await (const path of new Bun.Glob("LICENSES/**/*").scan({
    cwd: materials,
    onlyFiles: true,
  })) {
    expect(catalog.some((entry) => entry.path === path)).toBe(true);
  }
});

test("high-priority notices retain exact package versions and separate attribution boundaries", () => {
  const expected = [
    ["cargo:const_format", "const_format@0.2.36", "const_format-0.2.36/LICENSE-ZLIB.md"],
    ["cargo:enum-map", "enum-map@2.7.3", "enum-map-2.7.3/LICENSES/MIT.txt"],
    ["cargo:enumset", "enumset@1.1.10", "enumset-1.1.10/LICENSE-MIT"],
    ["cargo:strum", "strum@0.26.3", "strum-0.26.3/LICENSE"],
    ["npm:buffer", "buffer@5.0.5", "package/LICENSE"],
    ["npm:buffer", "buffer@6.0.3", "package/LICENSE"],
    ["npm:readable-stream", "readable-stream@2.3.8", "package/LICENSE"],
    ["npm:readable-stream", "readable-stream@3.6.2", "package/LICENSE"],
  ];
  for (const [component, identity, member] of expected) {
    expect(
      catalog.some(
        (entry) =>
          entry.component === component &&
          entry.identity === identity &&
          entry.member === member &&
          entry.selection.kind === "full" &&
          entry.role === "notice",
      ),
    ).toBe(true);
  }
  const attribution = catalog.find(
    (entry) => entry.path === "LICENSES/enum-map-2.7.3-lib-NOTICE.txt",
  );
  expect(attribution?.member).toBe("enum-map-2.7.3/src/lib.rs");
  expect(attribution?.selection).toEqual({ kind: "lines", first: 1, last: 8 });
  for (const name of ["libarchive-xxhash", "libarchive-zip-writer", "WTF-SIMDUTF-wrapper"]) {
    expect(
      catalog.find((entry) => entry.path === `LICENSES/${name}-NOTICE.txt`)?.selection,
    ).toEqual({ kind: "comments", indexes: [0] });
  }
  expect(catalog.find((entry) => entry.path === "LICENSES/WTF-simdutf-LICENSE.txt")?.url).toEndWith(
    "/Source/WTF/wtf/simdutf/LICENSE-simdutf.txt",
  );
  expect(catalog.find((entry) => entry.path === "LICENSES/uWebSockets-LICENSE.txt")?.url).toEndWith(
    "/packages/bun-uws/LICENSE",
  );
});

test("accepts exact pinned sources and rejects mutable, credentialed, encoded and unknown sources", () => {
  for (const entry of catalog) validateUrl(entry.url);
  for (const bad of [
    url.replace("a".repeat(40), "main"),
    url.replace("https:", "http:"),
    url.replace("https://", "https://user:password@"),
    `${url}?token=secret`,
    "https://127.0.0.1/LICENSE",
    "https://raw.githubusercontent.com.evil.test/x",
    url.replace("/LICENSE", "/%2e%2e/LICENSE"),
    "https://registry.npmjs.org/pako/-/pako-latest.tgz",
    "https://api.github.com/repos/a/b/contents/LICENSE?ref=main",
  ])
    expect(() => validateUrl(bad)).toThrow();
});

test("catalog rejects duplicate paths, traversal, missing members and malformed selectors", () => {
  for (const items of [
    [item(), item()],
    [item({ path: "../review.json" })],
    [item({ path: "review.json" })],
    [item({ selection: { kind: "lines", first: 0, last: 2 } })],
    [item({ selection: { kind: "comments", indexes: [1, 0] } })],
    [item({ url: "https://registry.npmjs.org/pako/-/pako-1.0.11.tgz" })],
  ])
    expect(() => validateCatalog(items)).toThrow();
});

test("collection preserves original and selected bytes, reports formatting, and does not approve", async () => {
  const dir = await directory();
  await Bun.write(join(dir, "LICENSES/test.txt"), "/* grant */\n");
  const source = "/* grant */\nimplementation";
  const result = await collect([item({ selection: { kind: "comments", indexes: [0] } })], dir, {
    fetcher: fetcher(source),
  });
  expect(result.report.errors).toEqual([]);
  const entry = result.report.observations[0];
  expect(entry.comparison).toBe("exact");
  expect(entry.baseline).toBe("not-supplied");
  expect(entry.sourceSha256).toBe(sha256(source));
  expect(entry.selectedSha256).toBe(sha256("/* grant */\n"));
  expect(result.report.status).toBe("draft-unapproved");
  await expect(validateRedistribution(await saved(result))).rejects.toThrow();
  await Bun.write(join(dir, "LICENSES/test.txt"), "/*  grant */\n\n");
  const whitespace = await collect([item()], dir, { fetcher: fetcher("/* grant */\n") });
  expect(whitespace.report.observations[0].comparison).toBe("whitespace-only");
  expect(whitespace.report.errors).toEqual([]);
});

test("mismatched or missing local material is an error, not a matching notice", async () => {
  const dir = await directory();
  const missing = await collect([item()], dir, { fetcher: fetcher("license") });
  expect(missing.report.observations[0].comparison).toBe("missing");
  expect(missing.report.errors).toHaveLength(1);
  await Bun.write(join(dir, "LICENSES/test.txt"), "different");
  const mismatch = await collect([item()], dir, { fetcher: fetcher("license") });
  expect(mismatch.report.errors[0]).toContain("differs");
});

test("redirect identity changes, HTTP errors and body overflow fail closed", async () => {
  const dir = await directory();
  for (const response of [
    new Response(null, { status: 302, headers: { location: "https://127.0.0.1/private" } }),
    new Response("not found", { status: 404 }),
    new Response(Buffer.alloc(limits.response + 1)),
  ]) {
    const result = await collect([item()], dir, { fetcher: async () => response });
    expect(result.report.errors).toHaveLength(1);
  }
});

test("a shared source is fetched once, and baseline detects upstream byte changes", async () => {
  const dir = await directory();
  const items = [item({ role: "input" }), item({ path: "inputs/second", role: "input" })];
  let calls = 0;
  const get: Fetcher = async () => {
    calls++;
    return new Response("one");
  };
  const first = await collect(items, dir, { fetcher: get });
  expect(calls).toBe(1);
  const second = await collect(items, dir, { fetcher: fetcher("one"), baseline: first.report });
  expect(second.report.observations.every((entry) => entry.baseline === "matched")).toBe(true);
  const changed = await collect(items, dir, { fetcher: fetcher("two"), baseline: first.report });
  expect(changed.report.errors).toHaveLength(2);
  expect(changed.report.observations[0].baseline).toBe("changed");
});

test("bounded selections reject missing lines/comments and invalid UTF-8", () => {
  expect(select(Buffer.from("a\nb\n"), { kind: "lines", first: 2, last: 2 }).toString()).toBe(
    "b\n",
  );
  expect(() => select(Buffer.from("a"), { kind: "lines", first: 1, last: 2 })).toThrow();
  expect(() => select(Buffer.from("/* incomplete"), { kind: "comments", indexes: [0] })).toThrow();
  expect(() => select(Buffer.from([255]), { kind: "lines", first: 1, last: 1 })).toThrow();
});

test("GNU compatibility is opt-in and rejects nonzero extension metadata", async () => {
  const bytes = tar("package/LICENSE", "grant", true);
  await expect(inspectArchive(bytes)).rejects.toThrow("unsupported tar format");
  expect(
    (await inspectArchive(bytes, { allowGnuZeroMetadata: true }))
      .get("package/LICENSE")
      ?.data.toString(),
  ).toBe("grant");
  await expect(
    inspectArchive(tar("package/LICENSE", "grant", true, true), { allowGnuZeroMetadata: true }),
  ).rejects.toThrow();
  await expect(
    inspectArchive(tar("package/LICENSE", "grant", true, false, "L"), {
      allowGnuZeroMetadata: true,
    }),
  ).rejects.toThrow();
});

test("collector selects a regular package member and rejects traversal or absent members", async () => {
  const dir = await directory();
  await Bun.write(join(dir, "LICENSES/test.txt"), "grant");
  const entry = item({
    url: "https://registry.npmjs.org/test/-/test-1.0.0.tgz",
    member: "package/LICENSE",
  });
  const good = await collect([entry], dir, {
    fetcher: fetcher(tar("package/LICENSE", "grant", true)),
  });
  expect(good.report.errors).toEqual([]);
  expect(good.report.observations[0].comparison).toBe("exact");
  expect((await readCollection(await saved(good))).report.errors).toEqual([]);
  const absent = await collect([entry], dir, { fetcher: fetcher(tar("package/OTHER", "grant")) });
  expect(absent.report.errors[0]).toContain("missing regular");
  const unsafe = await collect([entry], dir, { fetcher: fetcher(tar("../LICENSE", "grant")) });
  expect(unsafe.report.errors).toHaveLength(1);
});

test("pinned GitHub contents API retains JSON bytes and decodes explicit base64", async () => {
  const dir = await directory();
  await Bun.write(join(dir, "LICENSES/test.txt"), "grant");
  const api = item({
    url: `https://api.github.com/repos/a/b/contents/LICENSE?ref=${"a".repeat(40)}`,
    encoding: "github-base64",
  });
  const source = JSON.stringify({
    encoding: "base64",
    content: Buffer.from("grant").toString("base64"),
  });
  const good = await collect([api], dir, { fetcher: fetcher(source) });
  expect(good.report.errors).toEqual([]);
  expect(good.report.observations[0].sourceSha256).toBe(sha256(source));
  expect(good.report.observations[0].payloadSha256).toBe(sha256("grant"));
  expect((await readCollection(await saved(good))).report.errors).toEqual([]);
  const bad = await collect([api], dir, {
    fetcher: fetcher('{"encoding":"base64","content":"%%%"}'),
  });
  expect(bad.report.errors[0]).toContain("invalid GitHub");
});

test("saved collections reject altered objects, catalog edits and symlinked objects", async () => {
  const dir = await directory();
  const result = await collect([item({ role: "input" })], dir, { fetcher: fetcher("input") });
  const path = await saved(result);
  const hash = sha256("input");
  await writeFile(join(path, "objects", hash), "tamper");
  await expect(readCollection(path)).rejects.toThrow("object hash mismatch");
  await writeFile(join(path, "objects", hash), "input");
  const report = structuredClone(result.report);
  report.observations[0].item.identity = "changed";
  await writeFile(join(path, "collection.json"), JSON.stringify(report));
  await expect(readCollection(path)).rejects.toThrow("catalog hash mismatch");
  await writeFile(join(path, "collection.json"), JSON.stringify(result.report));
  await rm(join(path, "objects", hash));
  const external = join(dir, "external");
  await writeFile(external, "input");
  await symlink(external, join(path, "objects", hash));
  await expect(readCollection(path)).rejects.toThrow("regular contained");
});

test("collector rejects a symlinked local-material ancestor", async () => {
  const dir = await directory();
  const outside = await directory();
  await writeFile(join(outside, "test.txt"), "grant");
  await symlink(outside, join(dir, "LICENSES"));
  const result = await collect([item()], dir, { fetcher: fetcher("grant") });
  expect(result.report.errors[0]).toContain("regular contained");
});

async function analysisFixture(cargo: string, lock: string) {
  const dir = await directory();
  const items = [
    item({ path: "inputs/Cargo.lock", role: "input", url: url.replace("/LICENSE", "/Cargo.lock") }),
    item({
      path: "inputs/src/node-fallbacks/bun.lock",
      role: "input",
      url: url.replace("/LICENSE", "/bun.lock"),
    }),
    item({ component: "npm:dep", identity: "dep@1.0.0" }),
  ];
  await Bun.write(join(dir, "LICENSES/test.txt"), "grant");
  return collect(items, dir, {
    fetcher: async (request) =>
      new Response(
        request.endsWith("Cargo.lock") ? cargo : request.endsWith("bun.lock") ? lock : "grant",
      ),
  });
}
const cargo = `version = 4
[[package]]
name = "root"
version = "1.0.0"
dependencies = ["dep"]
[[package]]
name = "dep"
version = "1.0.0"
[[package]]
name = "dep"
version = "2.0.0"
`;
const lock = `{
  "lockfileVersion": 1,
  "packages": {
    "root": ["root@1.0.0", "", {"dependencies":{"dep":"^1.0.0"}}, ""],
    "dep": ["dep@1.0.0", "", {}, ""],
    "root/dep": ["dep@2.0.0", "", {}, ""],
  },
}`;

test("reconciliation preserves nested JS identities, exact versions, ambiguity and unknown targets", async () => {
  const result = reconcile(await analysisFixture(cargo, lock));
  expect(result.errors).toEqual([]);
  expect(result.summary.ambiguousReferences).toBe(1);
  const root = result.candidates.find((row) => row.id === "npm:root=root@1.0.0");
  expect(root?.dependencies[0].candidates).toEqual(["npm:root/dep=dep@2.0.0"]);
  const dep1 = result.candidates.find((row) => row.id === "npm:dep=dep@1.0.0");
  const dep2 = result.candidates.find((row) => row.id === "npm:root/dep=dep@2.0.0");
  expect(dep1?.noticeState).toBe("matching-material-collected");
  expect(dep2?.noticeState).toBe("missing");
  expect(
    result.candidates.every(
      (row) =>
        Object.values(row.targets).every((value) => value === "unknown") && row.reviewRequired,
    ),
  ).toBe(true);
  expect(result.status).toBe("draft-unapproved");
});

test("documentary evidence remains hash-bound and never becomes dependency closure", async () => {
  const dir = await directory();
  const entry = item({ path: "inputs/evidence/origin.txt", role: "input" });
  const collected = await collect([entry], dir, { fetcher: fetcher("origin statement") });
  const result = reconcile(collected);
  expect(result.errors).toEqual([]);
  expect(result.candidates).toEqual([]);
  expect(result.sourceEvidence).toHaveLength(1);
  expect(result.sourceEvidence[0].sha256).toBe(sha256("origin statement"));
  expect(result.sourceEvidence[0].interpretation).toContain("not runtime inclusion");
  const restored = reconcile(await readCollection(await saved(collected)));
  expect(restored.sourceScope).toEqual(result.sourceScope);
  collected.objects.set(sha256("origin statement"), Buffer.from("changed"));
  expect(reconcile(collected).errors.join(" ")).toContain("input bytes missing or changed");
});

test("native source scope requires exact definition membership and leaves every target unknown", () => {
  const path = "inputs/scripts/build/deps/libarchive.ts";
  const text = `const SOURCES = [${libarchiveSources.map((name) => JSON.stringify(name)).join(",")}];`;
  const definition = { path, text, sha256: sha256(text) };
  const sourcePath = "inputs/evidence/libarchive/libarchive/archive_ppmd7.c";
  const result = sourceScope([
    definition,
    { path: sourcePath, text: "/* attribution */", sha256: sha256("/* attribution */") },
  ]);
  expect(libarchiveSources).toHaveLength(93);
  expect(new Set(libarchiveSources).size).toBe(93);
  expect(libarchiveSources).toContain("archive_write_add_filter_compress");
  expect(libarchiveSources).not.toContain("archive_read_support_filter_compress");
  expect(result.libarchive.scopeMatchesPinnedDefinition).toBe(true);
  expect(result.libarchive.collectedSources).toBe(1);
  expect(result.libarchive.sourceFiles.find((row) => row.path === sourcePath)?.sha256).toBe(
    sha256("/* attribution */"),
  );
  expect(sourceScope([]).libarchive.scopeMatchesPinnedDefinition).toBe(false);
  expect(
    sourceScope([{ ...definition, text: text.replace('"archive_acl",', "") }]).libarchive
      .scopeMatchesPinnedDefinition,
  ).toBe(false);
  for (const row of result.nativeTargetEvidence) {
    expect(row.reviewRequired).toBe(true);
    expect(Object.values(row.targets)).toEqual(["unknown", "unknown", "unknown", "unknown"]);
  }
  for (const name of libarchiveSources) {
    expect(
      catalog.find((entry) => entry.path === `inputs/evidence/libarchive/libarchive/${name}.c`)
        ?.role,
    ).toBe("input");
  }
});

test("missing-material counts separate declarations, workspace rows and nested JS locations", async () => {
  const collected = await analysisFixture(cargo, lock);
  const text = '[dependencies]\ndep = "1"\n';
  const declaration = item({ path: "inputs/Cargo.toml", role: "input" });
  const extra = await collect([declaration], await directory(), { fetcher: fetcher(text) });
  collected.report.observations.push(...extra.report.observations);
  for (const [hash, bytes] of extra.objects) collected.objects.set(hash, bytes);
  const result = reconcile(collected);
  expect(result.errors).toEqual([]);
  expect(result.summary.missingNoticeBreakdown).toMatchObject({
    cargoDeclarations: 1,
    cargoWorkspaceOrPath: 3,
    cargoExternalLockEntries: 0,
    npmInstallationLocations: 2,
    npmUniqueIdentities: 2,
    nativeDefinitions: 0,
  });
  expect(result.summary.missingNoticeCandidates).toBe(6);
  expect(result.summary.missingNoticeBreakdown.interpretation).toContain("not confirmed");
});

test("malformed or unsupported dependency input is a technical error, not an empty success", async () => {
  const result = reconcile(
    await analysisFixture("not toml !", '{"lockfileVersion":9,"packages":{}}'),
  );
  expect(result.errors.length).toBeGreaterThanOrEqual(2);
});

test("JSONC accepts comments/trailing commas but rejects duplicate keys and unterminated comments", () => {
  expect(parseJsonc('{"url":"https://example.test/*x*/", /* comment */ "x":[1,],}')).toEqual({
    url: "https://example.test/*x*/",
    x: [1],
  });
  expect(() => parseJsonc(String.raw`{"a":1,"\u0061":2,}`)).toThrow("duplicate JSON key");
  expect(() => parseJsonc('{"a":1, /* unfinished')).toThrow();
  for (const malformed of ["{,}", "[,]", '{"a":,}', "[1,,]"]) {
    expect(() => parseJsonc(malformed)).toThrow();
  }
});

test("offline readback rejects forged local comparison and suppressed errors", async () => {
  const dir = await directory();
  await Bun.write(join(dir, "LICENSES/test.txt"), "grant \n");
  const result = await collect([item()], dir, { fetcher: fetcher("grant") });
  const path = await saved(result);
  const report = structuredClone(result.report);
  report.observations[0].comparison = "exact";
  await writeFile(join(path, "collection.json"), JSON.stringify(report));
  await expect(readCollection(path)).rejects.toThrow("comparison binding mismatch");
  report.observations[0].error = "failure";
  await writeFile(join(path, "collection.json"), JSON.stringify(report));
  await expect(readCollection(path)).rejects.toThrow("inconsistent collection errors");
});

test("CLI fails on invalid arguments and refuses to overwrite a collection directory", async () => {
  const cli = resolve(import.meta.dir, "../utils/collect-redistribution.ts");
  for (const argv of [
    [],
    ["approve", "anything"],
    ["reconcile", "anything", "extra"],
    ["collect", await directory()],
  ]) {
    const child = Bun.spawn([process.execPath, cli, ...argv], { stdout: "pipe", stderr: "pipe" });
    const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(code).not.toBe(0);
    expect(stderr.length).toBeGreaterThan(0);
  }
});

test("reconciliation can run as a network-free CLI over a hash-verified saved collection", async () => {
  const result = await analysisFixture(cargo, lock);
  const dir = await saved(result);
  const cli = resolve(import.meta.dir, "../utils/collect-redistribution.ts");
  const child = Bun.spawn([process.execPath, cli, "reconcile", dir], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  expect(code).toBe(0);
  expect(JSON.parse(stdout).status).toBe("draft-unapproved");
  expect(await readFile(join(dir, "collection.json"), "utf8")).not.toContain('"reviewedBy"');
  expect(catalogHash(result.report.observations.map((entry) => entry.item))).toBe(
    result.report.catalogSha256,
  );
});
