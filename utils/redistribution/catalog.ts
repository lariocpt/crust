import { libarchiveSources } from "./scope";

export const bunRevision = "38afee6c84fcf48c0edb2466aa4b27d287a59c30";
export const webkitRevision = "d6375c72affe0f70222cdcb45012b10f0bf3a9d5";
export type Selection =
  | { kind: "full" }
  | { kind: "comments"; indexes: number[] }
  | { kind: "lines"; first: number; last: number };
export interface Acquisition {
  path: string;
  component: string;
  identity: string;
  url: string;
  member?: string;
  encoding?: "github-base64";
  selection: Selection;
  role: "notice" | "input";
}
const entries: Acquisition[] = [];
function git(
  path: string,
  component: string,
  repo: string,
  revision: string,
  upstream: string,
  selection: Selection = { kind: "full" },
  role: Acquisition["role"] = "notice",
): void {
  entries.push({
    path, component, identity: `${repo}@${revision}`,
    url: `https://raw.githubusercontent.com/${repo}/${revision}/${upstream}`,
    selection, role,
  });
}
const comment = (...indexes: number[]): Selection => ({ kind: "comments", indexes });
const lines = (first: number, last: number): Selection => ({ kind: "lines", first, last });
git("LICENSE.md", "bun", "oven-sh/bun", bunRevision, "LICENSE.md");
git("LICENSES/uSockets-LICENSE.txt", "usockets", "oven-sh/bun", bunRevision, "packages/bun-usockets/LICENSE");
git("LICENSES/uWebSockets-LICENSE.txt", "uwebsockets", "oven-sh/bun", bunRevision, "packages/bun-uws/LICENSE");
git("LICENSES/clap-UNLICENSE.txt", "clap", "oven-sh/bun", bunRevision, "src/clap/LICENSE");
for (const [local, upstream] of [
  ["JavaScriptCore-COPYING.LIB", "Source/JavaScriptCore/COPYING.LIB"],
  ["WebCore-LICENSE-LGPL-2.txt", "Source/WebCore/LICENSE-LGPL-2"],
  ["WebCore-LICENSE-LGPL-2.1.txt", "Source/WebCore/LICENSE-LGPL-2.1"],
  ["WebCore-LICENSE-APPLE.txt", "Source/WebCore/LICENSE-APPLE"],
  ["WTF-LICENSE-LLVM.txt", "Source/WTF/LICENSE-LLVM.txt"],
  ["WTF-LICENSE-dragonbox.txt", "Source/WTF/LICENSE-dragonbox.txt"],
  ["WTF-LICENSE-libc++.txt", "Source/WTF/LICENSE-libc++.txt"],
  ["WTF-LICENSE-simde.txt", "Source/WTF/LICENSE-simde.txt"],
]) git(`LICENSES/${local}`, "webkit", "oven-sh/WebKit", webkitRevision, upstream);

// Explicit revisions from materials/PROVENANCE.md; no default branches or mutable tags.
for (const [local, component, repo, revision, upstream] of [
  ["brotli-LICENSE.txt", "brotli", "google/brotli", "db24a98aed38a16de78cc05ca15cdd8dc2a0d92d", "LICENSE"],
  ["c-ares-LICENSE.md", "cares", "c-ares/c-ares", "c7a3138dcfe3bb0eaaf10c0c24c36dc66dc790ab", "LICENSE.md"],
  ["mimalloc-LICENSE.txt", "mimalloc", "oven-sh/mimalloc", "92ef6587c57b262f6e6abf513f7776a2f8d12aeb", "LICENSE"],
  ["libdeflate-COPYING.txt", "libdeflate", "ebiggers/libdeflate", "92e6a0db9fa848d742f9eb286c92afc60f2c3dda", "COPYING"],
  ["lol-html-LICENSE.txt", "lolhtml", "oven-sh/lol-html", "725ce499aa9b71e38b7a2d0a9fbb6d7294a4079e", "LICENSE"],
  ["ls-hpack-LICENSE.txt", "lshpack", "litespeedtech/ls-hpack", "cf0f70dd10b352194c97448eb5d00b4aa484f531", "LICENSE"],
  ["ls-qpack-LICENSE.txt", "lsqpack", "litespeedtech/ls-qpack", "91567706c41c0d97ab8dc576873ecd472d7869fa", "LICENSE"],
  ["lsquic-LICENSE.txt", "lsquic", "litespeedtech/lsquic", "f812ceb9529e26717df78c6064a2ff648b949f3e", "LICENSE"],
  ["lsquic-LICENSE.chrome", "lsquic", "litespeedtech/lsquic", "f812ceb9529e26717df78c6064a2ff648b949f3e", "LICENSE.chrome"],
  ["libspng-LICENSE.txt", "libspng", "randy408/libspng", "fb768002d4288590083a476af628e51c3f1d47cd", "LICENSE"],
  ["libwebp-COPYING.txt", "libwebp", "webmproject/libwebp", "b7e29b9d75bd31422b00c2a446d49d7af06c328d", "COPYING"],
  ["zstd-LICENSE.txt", "zstd", "facebook/zstd", "f8745da6ff1ad1e7bab384bd1f9d742439278e99", "LICENSE"],
  ["zlib-ng-LICENSE.md", "zlib", "zlib-ng/zlib-ng", "12731092979c6d07f42da27da673a9f6c7b13586", "LICENSE.md"],
  ["libarchive-COPYING.txt", "libarchive", "libarchive/libarchive", "27cbc7827172698143e440801fc0ba39ccb4f1f5", "COPYING"],
  ["libjpeg-turbo/LICENSE.md", "libjpeg-turbo", "libjpeg-turbo/libjpeg-turbo", "c85e6b905bf237038faa936dab160ebfc5da0344", "LICENSE.md"],
  ["libjpeg-turbo/README.ijg", "libjpeg-turbo", "libjpeg-turbo/libjpeg-turbo", "c85e6b905bf237038faa936dab160ebfc5da0344", "README.ijg"],
  ["TinyCC-COPYING.txt", "tinycc", "oven-sh/tinycc", "05f0fafaa3be31e31d7b4b5c17dc60f62c991171", "COPYING"],
  ["HdrHistogram-LICENSE.txt", "hdrhistogram", "HdrHistogram/HdrHistogram_c", "18c7a324383dded1451d15621cd018b0048057d0", "LICENSE.txt"],
  ["rust-argon2-LICENSE-MIT.txt", "rust-argon2", "sru-systems/rust-argon2", "ed81866f163f0c7026aa6fd8388adf37242eb32a", "LICENSE-MIT"],
  ["rust-argon2-LICENSE-APACHE.txt", "rust-argon2", "sru-systems/rust-argon2", "ed81866f163f0c7026aa6fd8388adf37242eb32a", "LICENSE-APACHE"],
  ["BoringSSL-LICENSE.txt", "boringssl", "oven-sh/boringssl", "41bf9b59c2ebf277a7aa427e1ecad5cc80dd4d4f", "LICENSE"],
  ["highway-LICENSE.txt", "highway", "google/highway", "2607d3b5b0113992fe84d3848859eae13b3b52c1", "LICENSE"],
  ["ICU-LICENSE.txt", "icu", "unicode-org/icu", "21d1eb0f306e1141c10931e914dfc038c06121da", "LICENSE"],
]) git(`LICENSES/${local}`, component, repo, revision, upstream);
git("LICENSES/TinyCC-libtcc-NOTICE.txt", "tinycc", "oven-sh/tinycc", "05f0fafaa3be31e31d7b4b5c17dc60f62c991171", "libtcc.c", comment(0));
git("LICENSES/picohttpparser-NOTICE.txt", "picohttpparser", "h2o/picohttpparser", "f4d94b48b31e0abae029ebeafcfd9ca0680ede58", "picohttpparser.c", comment(0));
git("LICENSES/JavaScriptCore-VM-NOTICE.txt", "webkit", "oven-sh/WebKit", webkitRevision, "Source/JavaScriptCore/runtime/VM.cpp", comment(0));
git("LICENSES/WTF-FastMalloc-NOTICE.txt", "webkit", "oven-sh/WebKit", webkitRevision, "Source/WTF/wtf/FastMalloc.cpp", comment(0));
git("LICENSES/libarchive-write-compress-NOTICE.txt", "libarchive", "libarchive/libarchive", "27cbc7827172698143e440801fc0ba39ccb4f1f5", "libarchive/archive_write_add_filter_compress.c", comment(0, 1));
git("LICENSES/libarchive-xxhash-NOTICE.txt", "libarchive", "libarchive/libarchive", "27cbc7827172698143e440801fc0ba39ccb4f1f5", "libarchive/xxhash.c", comment(0));
git("LICENSES/libarchive-zip-writer-NOTICE.txt", "libarchive", "libarchive/libarchive", "27cbc7827172698143e440801fc0ba39ccb4f1f5", "libarchive/archive_write_set_format_zip.c", comment(0));
git("LICENSES/WTF-simdutf-LICENSE.txt", "webkit", "oven-sh/WebKit", webkitRevision, "Source/WTF/wtf/simdutf/LICENSE-simdutf.txt");
git("LICENSES/WTF-SIMDUTF-wrapper-NOTICE.txt", "webkit", "oven-sh/WebKit", webkitRevision, "Source/WTF/wtf/SIMDUTF.cpp", comment(0));
// Complete comments verified against the pinned source, in source order.
git("LICENSES/libspng-libpng-NOTICES.txt", "libspng", "randy408/libspng", "fb768002d4288590083a476af628e51c3f1d47cd", "spng/spng.c", comment(166, 167, 214, 226));
for (const [local, component, upstream, selection] of [
  ["ieee754-vendored-NOTICE.txt", "ieee754-vendored", "src/node-fallbacks/vendor/ieee754.js", lines(1, 1)],
  ["buffer-vendored-NOTICE.txt", "buffer-vendored", "src/node-fallbacks/buffer.js", comment(0)],
  ["url-vendored-NOTICE.txt", "url-vendored", "src/node-fallbacks/url.js", lines(1, 20)],
  ["util-vendored-NOTICE.txt", "util-vendored", "src/node-fallbacks/util.js", lines(1, 25)],
  ["text-diff-NOTICE.txt", "text-diff", "src/text_diff/lib.rs", lines(12, 17)],
  ["libuv-header-NOTICE.txt", "libuv-header", "src/jsc/bindings/libuv/uv.h", comment(0)],
] as const) git(`LICENSES/${local}`, component, "oven-sh/bun", bunRevision, upstream, selection);

function pkg(ecosystem: "crate" | "npm", name: string, version: string, license: string, local: string, selection: Selection = { kind: "full" }): void {
  const crate = ecosystem === "crate";
  entries.push({
    path: `LICENSES/${local}`, component: `${crate ? "cargo" : "npm"}:${name}`,
    identity: `${name}@${version}`,
    url: crate
      ? `https://static.crates.io/crates/${name}/${name}-${version}.crate`
      : `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`,
    member: `${crate ? `${name}-${version}` : "package"}/${license}`,
    selection, role: "notice",
  });
}
for (const [name, version] of [
  ["encoding_rs", "0.8.35"], ["bcrypt", "0.19.0"], ["getrandom", "0.4.2"],
  ["sha3", "0.10.9"], ["blake2", "0.10.6"], ["bytemuck", "1.25.0"],
  ["thiserror", "2.0.18"], ["bstr", "1.12.1"], ["scopeguard", "1.2.0"],
  ["libc", "0.2.186"], ["bitflags", "2.11.1"],
]) {
  if (name === "encoding_rs") {
    for (const kind of ["MIT", "APACHE", "WHATWG"]) pkg("crate", name, version, `LICENSE-${kind}`, `${name}-LICENSE-${kind}.txt`);
  } else pkg("crate", name, version, name === "bcrypt" ? "LICENSE" : "LICENSE-MIT", `${name}-LICENSE${name === "bcrypt" ? "" : "-MIT"}.txt`);
}
for (const [name, version] of [
  ["base64-js", "1.5.1"], ["ieee754", "1.2.1"], ["assert", "2.1.0"],
  ["crypto-browserify", "3.12.1"], ["readable-stream", "4.7.0"],
  ["pako", "1.0.11"], ["fast-diff", "1.3.0"],
]) pkg("npm", name, version, "LICENSE", `${name}-LICENSE.txt`);
pkg("npm", "pako", "1.0.11", "lib/zlib/deflate.js", "pako-zlib-NOTICE.txt", lines(3, 20));

pkg("crate", "const_format", "0.2.36", "LICENSE-ZLIB.md", "const_format-0.2.36-LICENSE-ZLIB.md");
pkg("crate", "enum-map", "2.7.3", "LICENSES/MIT.txt", "enum-map-2.7.3-LICENSE-MIT.txt");
pkg("crate", "enum-map", "2.7.3", "src/lib.rs", "enum-map-2.7.3-lib-NOTICE.txt", lines(1, 8));
pkg("crate", "enumset", "1.1.10", "LICENSE-MIT", "enumset-1.1.10-LICENSE-MIT.txt");
pkg("crate", "strum", "0.26.3", "LICENSE", "strum-0.26.3-LICENSE.txt");
for (const [name, version] of [
  ["buffer", "5.0.5"], ["buffer", "6.0.3"],
  ["readable-stream", "2.3.8"], ["readable-stream", "3.6.2"],
]) pkg("npm", name, version, "LICENSE", `${name}-${version}-LICENSE.txt`);

for (const [name, version, member] of [
  ["digest", "0.10.7", "LICENSE-MIT"], ["keccak", "0.1.6", "LICENSE-MIT"],
  ["blowfish", "0.9.1", "LICENSE-MIT"], ["subtle", "2.6.1", "LICENSE"],
  ["zeroize", "1.8.2", "LICENSE-MIT"], ["base64", "0.22.1", "LICENSE-MIT"],
  ["const_format_proc_macros", "0.2.34", "LICENSE-ZLIB.md"],
  ["konst", "0.2.20", "LICENSE-ZLIB.md"], ["konst_macro_rules", "0.2.19", "LICENSE-ZLIB.md"],
  ["enum-map-derive", "0.17.0", "LICENSES/MIT.txt"],
  ["enumset_derive", "0.14.0", "LICENSE-MIT"], ["strum_macros", "0.26.4", "LICENSE"],
  ["thiserror-impl", "2.0.18", "LICENSE-MIT"],
]) pkg("crate", name, version, member,
  `${name}-${version}-${member === "LICENSES/MIT.txt" ? "LICENSE-MIT.txt" : member.endsWith(".md") ? member : `${member}.txt`}`);
pkg("crate", "enum-map-derive", "0.17.0", "src/lib.rs", "enum-map-derive-0.17.0-lib-NOTICE.txt", lines(1, 7));
for (const [name, version] of [
  ["browserify-zlib", "0.2.0"], ["events", "3.3.0"], ["process", "0.11.10"],
  ["stream-http", "3.2.0"], ["string_decoder", "1.3.0"], ["string_decoder", "1.1.1"],
  ["safe-buffer", "5.1.2"], ["safe-buffer", "5.2.1"], ["util", "0.12.5"],
]) pkg("npm", name, version, "LICENSE", `${name}-${version}-LICENSE.txt`);

for (const path of ["Cargo.lock", "Cargo.toml", "src/runtime/Cargo.toml", "src/node-fallbacks/bun.lock"]) {
  git(`inputs/${path}`, "bun-input", "oven-sh/bun", bunRevision, path, { kind: "full" }, "input");
}
for (const path of ["docs/project/license.mdx", "src/node-fallbacks/buffer.js"]) {
  git(`inputs/evidence/${path}`, "bun-evidence", "oven-sh/bun", bunRevision, path, { kind: "full" }, "input");
}
for (const path of [
  "src/sema/lib.rs", "src/format/lib.rs", "src/format/css/mod.rs",
  "src/lint/lib.rs", "src/lint/code_path/mod.rs",
]) {
  git(`inputs/evidence/${path}`, "copied-code-evidence", "oven-sh/bun", bunRevision, path, { kind: "full" }, "input");
}
git("inputs/evidence/buffer-vendoring.js", "buffer-history", "oven-sh/bun",
  "8aae5342704cc07b9b552d268470445daacb4d53", "src/node-fallbacks/buffer.js", { kind: "full" }, "input");
for (const path of ["src/jsc/bindings/libuv/README.md", "scripts/build/ci-images/spec.ts"]) {
  git(`inputs/evidence/${path}`, "native-evidence", "oven-sh/bun", bunRevision, path, { kind: "full" }, "input");
}
git("inputs/evidence/sqlite-header.txt", "sqlite-evidence", "oven-sh/bun", bunRevision,
  "src/jsc/bindings/sqlite/sqlite3.c", lines(1, 47), "input");
for (const name of libarchiveSources) {
  const path = `libarchive/${name}.c`;
  git(`inputs/evidence/libarchive/${path}`, "libarchive-source-evidence", "libarchive/libarchive",
    "27cbc7827172698143e440801fc0ba39ccb4f1f5", path, { kind: "full" }, "input");
}
git("LICENSES/libuv-posix-origin-LICENSE.txt", "libuv-header", "libuv/libuv",
  "bb706f5fe71827f667f0bce532e95ce0698a498d", "LICENSE");
git("LICENSES/libarchive-ppmd7-NOTICE.txt", "libarchive", "libarchive/libarchive",
  "27cbc7827172698143e440801fc0ba39ccb4f1f5", "libarchive/archive_ppmd7.c", comment(0));
export const nativeDefinitions = [
  "boringssl", "brotli", "cares", "hdrhistogram", "highway", "libarchive",
  "libdeflate", "libjpeg-turbo", "libspng", "libuv", "libwebp", "lolhtml",
  "lshpack", "lsqpack", "lsquic", "mimalloc", "nodejs-headers", "picohttpparser",
  "rust-argon2", "sqlite", "tinycc", "webkit", "zlib", "zstd",
];
for (const name of nativeDefinitions) {
  const path = `scripts/build/deps/${name}.ts`;
  git(`inputs/${path}`, name, "oven-sh/bun", bunRevision, path, { kind: "full" }, "input");
}
const libwebp = entries.find((item) => item.path === "LICENSES/libwebp-COPYING.txt");
if (!libwebp) throw new Error("missing libwebp catalog entry");
libwebp.url = "https://api.github.com/repos/webmproject/libwebp/contents/COPYING?ref=b7e29b9d75bd31422b00c2a446d49d7af06c328d";
libwebp.encoding = "github-base64";
export const catalog = entries.sort((a, b) => a.path < b.path ? -1 : 1);
