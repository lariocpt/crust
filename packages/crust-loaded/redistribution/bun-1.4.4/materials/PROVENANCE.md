# License file provenance

The following files reproduce the pinned upstream license texts.
No copyright holder, license text, or exception is replaced by Crust's license.
Collection is not a determination of applicability or completeness.

## Copy formatting

In the original eleven-file batch, seven files match their pinned upstream
bytes exactly. Four retain the upstream wording with whitespace-only differences
from text transfer:
`LICENSE.md` has an added final newline; `LICENSES/clap-UNLICENSE.txt`
has an extra terminal blank line; and the two `WebCore-LICENSE-LGPL-*`
files have extra newline whitespace at form-feed page breaks.
These four files are not byte-for-byte copies. No license wording is
intentionally edited. Final approval hashes must describe the actual files
distributed, not the differently formatted upstream bytes.

Of the thirty added dependency files, twenty-eight match their pinned full
files or defined excerpts byte-for-byte. Two preserve the wording with
whitespace-only differences: `LICENSES/TinyCC-COPYING.txt` has extra newline
whitespace at form-feed page breaks, and
`LICENSES/JavaScriptCore-VM-NOTICE.txt` omits three trailing spaces. Neither
is described as a byte-for-byte copy.

## Bun source

Pinned source base:
<https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/>.

| Local file | Upstream path |
| --- | --- |
| `LICENSE.md` | `LICENSE.md` |
| `LICENSES/uSockets-LICENSE.txt` | `packages/bun-usockets/LICENSE` |
| `LICENSES/clap-UNLICENSE.txt` | `src/clap/LICENSE` |

The Apache text is copied from the bundled uSockets package; it is not a
substitute for other components' distinct copyright or NOTICE files.

## WebKit source

Pinned source base:
<https://raw.githubusercontent.com/oven-sh/WebKit/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/>.

| Local file | Upstream path |
| --- | --- |
| `LICENSES/JavaScriptCore-COPYING.LIB` | `Source/JavaScriptCore/COPYING.LIB` |
| `LICENSES/WebCore-LICENSE-LGPL-2.txt` | `Source/WebCore/LICENSE-LGPL-2` |
| `LICENSES/WebCore-LICENSE-LGPL-2.1.txt` | `Source/WebCore/LICENSE-LGPL-2.1` |
| `LICENSES/WebCore-LICENSE-APPLE.txt` | `Source/WebCore/LICENSE-APPLE` |
| `LICENSES/WTF-LICENSE-LLVM.txt` | `Source/WTF/LICENSE-LLVM.txt` |
| `LICENSES/WTF-LICENSE-dragonbox.txt` | `Source/WTF/LICENSE-dragonbox.txt` |
| `LICENSES/WTF-LICENSE-libc++.txt` | `Source/WTF/LICENSE-libc++.txt` |
| `LICENSES/WTF-LICENSE-simde.txt` | `Source/WTF/LICENSE-simde.txt` |

The WebKit pin comes from Bun's
`scripts/build/deps/webkit.ts` at the Bun commit above. WebKit contains
additional source-file notices and third-party components; this selection
does not assert that every applicable notice has been collected.

## Additional dependency notices

The following URLs are pinned to the dependency revisions identified in the
audited Bun source. Local paths are relative to this `materials/` directory.
`Full` means the complete upstream file, not an assertion of complete component
coverage. `Header` means only the first complete `/* ... */` comment, with a
terminating newline. `First line` means only the vendored attribution line,
with a terminating newline. Source implementation code is not copied.

| Local file | Pinned upstream URL | Scope |
| --- | --- | --- |
| `LICENSES/brotli-LICENSE.txt` | <https://raw.githubusercontent.com/google/brotli/db24a98aed38a16de78cc05ca15cdd8dc2a0d92d/LICENSE> | Full |
| `LICENSES/c-ares-LICENSE.md` | <https://raw.githubusercontent.com/c-ares/c-ares/c7a3138dcfe3bb0eaaf10c0c24c36dc66dc790ab/LICENSE.md> | Full |
| `LICENSES/mimalloc-LICENSE.txt` | <https://raw.githubusercontent.com/oven-sh/mimalloc/92ef6587c57b262f6e6abf513f7776a2f8d12aeb/LICENSE> | Full |
| `LICENSES/libdeflate-COPYING.txt` | <https://raw.githubusercontent.com/ebiggers/libdeflate/92e6a0db9fa848d742f9eb286c92afc60f2c3dda/COPYING> | Full |
| `LICENSES/lol-html-LICENSE.txt` | <https://raw.githubusercontent.com/oven-sh/lol-html/725ce499aa9b71e38b7a2d0a9fbb6d7294a4079e/LICENSE> | Full |
| `LICENSES/ls-hpack-LICENSE.txt` | <https://raw.githubusercontent.com/litespeedtech/ls-hpack/cf0f70dd10b352194c97448eb5d00b4aa484f531/LICENSE> | Full |
| `LICENSES/ls-qpack-LICENSE.txt` | <https://raw.githubusercontent.com/litespeedtech/ls-qpack/91567706c41c0d97ab8dc576873ecd472d7869fa/LICENSE> | Full |
| `LICENSES/lsquic-LICENSE.txt` | <https://raw.githubusercontent.com/litespeedtech/lsquic/f812ceb9529e26717df78c6064a2ff648b949f3e/LICENSE> | Full |
| `LICENSES/lsquic-LICENSE.chrome` | <https://raw.githubusercontent.com/litespeedtech/lsquic/f812ceb9529e26717df78c6064a2ff648b949f3e/LICENSE.chrome> | Full |
| `LICENSES/libspng-LICENSE.txt` | <https://raw.githubusercontent.com/randy408/libspng/fb768002d4288590083a476af628e51c3f1d47cd/LICENSE> | Full |
| `LICENSES/libwebp-COPYING.txt` | <https://api.github.com/repos/webmproject/libwebp/contents/COPYING?ref=b7e29b9d75bd31422b00c2a446d49d7af06c328d> | Full, base64-decoded API content |
| `LICENSES/zstd-LICENSE.txt` | <https://raw.githubusercontent.com/facebook/zstd/f8745da6ff1ad1e7bab384bd1f9d742439278e99/LICENSE> | Full |
| `LICENSES/zlib-ng-LICENSE.md` | <https://raw.githubusercontent.com/zlib-ng/zlib-ng/12731092979c6d07f42da27da673a9f6c7b13586/LICENSE.md> | Full |
| `LICENSES/libarchive-COPYING.txt` | <https://raw.githubusercontent.com/libarchive/libarchive/27cbc7827172698143e440801fc0ba39ccb4f1f5/COPYING> | Full |
| `LICENSES/libjpeg-turbo/LICENSE.md` | <https://raw.githubusercontent.com/libjpeg-turbo/libjpeg-turbo/c85e6b905bf237038faa936dab160ebfc5da0344/LICENSE.md> | Full |
| `LICENSES/libjpeg-turbo/README.ijg` | <https://raw.githubusercontent.com/libjpeg-turbo/libjpeg-turbo/c85e6b905bf237038faa936dab160ebfc5da0344/README.ijg> | Full |
| `LICENSES/TinyCC-COPYING.txt` | <https://raw.githubusercontent.com/oven-sh/tinycc/05f0fafaa3be31e31d7b4b5c17dc60f62c991171/COPYING> | Full |
| `LICENSES/TinyCC-libtcc-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/tinycc/05f0fafaa3be31e31d7b4b5c17dc60f62c991171/libtcc.c> | Header |
| `LICENSES/picohttpparser-NOTICE.txt` | <https://raw.githubusercontent.com/h2o/picohttpparser/f4d94b48b31e0abae029ebeafcfd9ca0680ede58/picohttpparser.c> | Header |
| `LICENSES/JavaScriptCore-VM-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/WebKit/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/Source/JavaScriptCore/runtime/VM.cpp> | Header |
| `LICENSES/HdrHistogram-LICENSE.txt` | <https://raw.githubusercontent.com/HdrHistogram/HdrHistogram_c/18c7a324383dded1451d15621cd018b0048057d0/LICENSE.txt> | Full |
| `LICENSES/rust-argon2-LICENSE-MIT.txt` | <https://raw.githubusercontent.com/sru-systems/rust-argon2/ed81866f163f0c7026aa6fd8388adf37242eb32a/LICENSE-MIT> | Full |
| `LICENSES/rust-argon2-LICENSE-APACHE.txt` | <https://raw.githubusercontent.com/sru-systems/rust-argon2/ed81866f163f0c7026aa6fd8388adf37242eb32a/LICENSE-APACHE> | Full |
| `LICENSES/ieee754-vendored-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/node-fallbacks/vendor/ieee754.js> | First line |

### Exact-version package members

These texts are read from the named archive members, not from a package's
current default branch. Package archives were inspected in memory, not
collected as corresponding-source artifacts.

| Local file | Package archive | Member |
| --- | --- | --- |
| `LICENSES/encoding_rs-LICENSE-MIT.txt` | <https://static.crates.io/crates/encoding_rs/encoding_rs-0.8.35.crate> | `encoding_rs-0.8.35/LICENSE-MIT` |
| `LICENSES/encoding_rs-LICENSE-APACHE.txt` | <https://static.crates.io/crates/encoding_rs/encoding_rs-0.8.35.crate> | `encoding_rs-0.8.35/LICENSE-APACHE` |
| `LICENSES/encoding_rs-LICENSE-WHATWG.txt` | <https://static.crates.io/crates/encoding_rs/encoding_rs-0.8.35.crate> | `encoding_rs-0.8.35/LICENSE-WHATWG` |
| `LICENSES/bcrypt-LICENSE.txt` | <https://static.crates.io/crates/bcrypt/bcrypt-0.19.0.crate> | `bcrypt-0.19.0/LICENSE` |
| `LICENSES/base64-js-LICENSE.txt` | <https://registry.npmjs.org/base64-js/-/base64-js-1.5.1.tgz> | `package/LICENSE` |
| `LICENSES/ieee754-LICENSE.txt` | <https://registry.npmjs.org/ieee754/-/ieee754-1.2.1.tgz> | `package/LICENSE` |

The Rust package versions and rust-argon2 revision are recorded in Bun's pinned
`Cargo.lock` and runtime manifest. The JavaScript package versions are in
[`src/node-fallbacks/bun.lock`](https://github.com/oven-sh/bun/blob/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/node-fallbacks/bun.lock).
The package license and Bun's vendored ieee754 header are both retained:
neither attribution replaces the other.

## Remaining-gap collection batch

This batch adds 26 upstream texts/excerpts to the preceding 41, for 67
upstream material files including `LICENSE.md`. Twenty-three additions match
their full upstream files or defined excerpts byte-for-byte. Three preserve
the wording with indentation/trailing-whitespace differences from text
transfer:

- `LICENSES/libarchive-write-compress-NOTICE.txt`: indentation differences
  in eight continuation lines.
- `LICENSES/libspng-libpng-NOTICES.txt`: indentation differences in five
  license continuation lines.
- `LICENSES/WTF-FastMalloc-NOTICE.txt`: indentation differences in three
  continuation lines and removal of one trailing space.

These three files are not described as byte-for-byte copies. The earlier
batch's formatting disclosures remain unchanged.

### Complete native license files

| Local file | Pinned upstream URL | Scope |
| --- | --- | --- |
| `LICENSES/BoringSSL-LICENSE.txt` | <https://raw.githubusercontent.com/oven-sh/boringssl/41bf9b59c2ebf277a7aa427e1ecad5cc80dd4d4f/LICENSE> | Full, including upstream's test-code applicability notes |
| `LICENSES/highway-LICENSE.txt` | <https://raw.githubusercontent.com/google/highway/2607d3b5b0113992fe84d3848859eae13b3b52c1/LICENSE> | Full, retaining alternatives and exceptions |
| `LICENSES/ICU-LICENSE.txt` | <https://raw.githubusercontent.com/unicode-org/icu/21d1eb0f306e1141c10931e914dfc038c06121da/LICENSE> | Full, including third-party and build-tool sections |

BoringSSL and Highway pins come from the corresponding dependency build
definitions under Bun's pinned `scripts/build/deps/`. ICU 78.3 and its
source-archive SHA-256 are recorded by WebKit's pinned
[`icu/source.json`](https://github.com/oven-sh/WebKit/blob/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/icu/source.json).
The ICU license was obtained through `release-78.3`, resolved to the immutable
commit above, and compared byte-for-byte against that commit. This is license
provenance, not verification of the complete ICU source archive or its
correspondence to a shipped executable.

### Additional exact-version crate members

Each file below is the complete `LICENSE-MIT` member of the exact crate
archive. Only the MIT alternative is added in this batch; collection does
not select a final licensing route or assert that other alternatives are
mandatory.

| Local file | Exact archive | Member |
| --- | --- | --- |
| `LICENSES/getrandom-LICENSE-MIT.txt` | <https://static.crates.io/crates/getrandom/getrandom-0.4.2.crate> | `getrandom-0.4.2/LICENSE-MIT` |
| `LICENSES/sha3-LICENSE-MIT.txt` | <https://static.crates.io/crates/sha3/sha3-0.10.9.crate> | `sha3-0.10.9/LICENSE-MIT` |
| `LICENSES/blake2-LICENSE-MIT.txt` | <https://static.crates.io/crates/blake2/blake2-0.10.6.crate> | `blake2-0.10.6/LICENSE-MIT` |
| `LICENSES/bytemuck-LICENSE-MIT.txt` | <https://static.crates.io/crates/bytemuck/bytemuck-1.25.0.crate> | `bytemuck-1.25.0/LICENSE-MIT` |
| `LICENSES/thiserror-LICENSE-MIT.txt` | <https://static.crates.io/crates/thiserror/thiserror-2.0.18.crate> | `thiserror-2.0.18/LICENSE-MIT` |
| `LICENSES/bstr-LICENSE-MIT.txt` | <https://static.crates.io/crates/bstr/bstr-1.12.1.crate> | `bstr-1.12.1/LICENSE-MIT` |
| `LICENSES/scopeguard-LICENSE-MIT.txt` | <https://static.crates.io/crates/scopeguard/scopeguard-1.2.0.crate> | `scopeguard-1.2.0/LICENSE-MIT` |
| `LICENSES/libc-LICENSE-MIT.txt` | <https://static.crates.io/crates/libc/libc-0.2.186.crate> | `libc-0.2.186/LICENSE-MIT` |
| `LICENSES/bitflags-LICENSE-MIT.txt` | <https://static.crates.io/crates/bitflags/bitflags-2.11.1.crate> | `bitflags-2.11.1/LICENSE-MIT` |

Versions are from Bun's pinned `Cargo.lock` and runtime manifest. Exact-version
archives were inspected in memory, not collected as source-delivery artifacts.

### Additional exact-version JavaScript package members

The complete package license files were downloaded through
`https://unpkg.com/<package>@<version>/LICENSE` and verified byte-for-byte
against the archive members below.

| Local file | Exact archive | Member or excerpt |
| --- | --- | --- |
| `LICENSES/assert-LICENSE.txt` | <https://registry.npmjs.org/assert/-/assert-2.1.0.tgz> | Complete `package/LICENSE` |
| `LICENSES/crypto-browserify-LICENSE.txt` | <https://registry.npmjs.org/crypto-browserify/-/crypto-browserify-3.12.1.tgz> | Complete `package/LICENSE` |
| `LICENSES/readable-stream-LICENSE.txt` | <https://registry.npmjs.org/readable-stream/-/readable-stream-4.7.0.tgz> | Complete `package/LICENSE` |
| `LICENSES/pako-LICENSE.txt` | <https://registry.npmjs.org/pako/-/pako-1.0.11.tgz> | Complete `package/LICENSE` |
| `LICENSES/pako-zlib-NOTICE.txt` | <https://registry.npmjs.org/pako/-/pako-1.0.11.tgz> | Lines 3–20 of both `package/lib/zlib/deflate.js` and `package/lib/zlib/inflate.js`; identical complete leading line-comment notices, copied once with a final newline |
| `LICENSES/fast-diff-LICENSE.txt` | <https://registry.npmjs.org/fast-diff/-/fast-diff-1.3.0.tgz> | Complete `package/LICENSE` |

The first four package versions are selected in the pinned fallback lockfile.
The fast-diff version is referenced by the audited diff source; its license
is retained as referenced-package material, not proof of exact copied-code
identity. None of these rows establishes the complete generated JavaScript
bundle's transitive notice closure.

### Additional source excerpts

Each row identifies complete notice comments or a bounded attribution block,
not implementation code. A final newline follows each excerpt. Multiple
selected comments are joined by one blank line.

| Local file | Pinned source URL | Boundaries |
| --- | --- | --- |
| `LICENSES/libspng-libpng-NOTICES.txt` | <https://raw.githubusercontent.com/randy408/libspng/fb768002d4288590083a476af628e51c3f1d47cd/spng/spng.c> | Four complete comments: PNG Reference Library License version 2, SSE2 optimised filter attribution, NEON optimised filter attribution, and NEON optimised palette expansion attribution, in source order |
| `LICENSES/libarchive-write-compress-NOTICE.txt` | <https://raw.githubusercontent.com/libarchive/libarchive/27cbc7827172698143e440801fc0ba39ccb4f1f5/libarchive/archive_write_add_filter_compress.c> | First two complete `/* ... */` comments |
| `LICENSES/WTF-FastMalloc-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/WebKit/d6375c72affe0f70222cdcb45012b10f0bf3a9d5/Source/WTF/wtf/FastMalloc.cpp> | First complete `/* ... */` comment |
| `LICENSES/libuv-header-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/jsc/bindings/libuv/uv.h> | First complete `/* ... */` comment |
| `LICENSES/text-diff-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/text_diff/lib.rs> | Lines 12–17 inclusive, port statement and diff-match-patch attribution |
| `LICENSES/buffer-vendored-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/node-fallbacks/buffer.js> | First complete `/* ... */` comment; author/license identification, not a complete grant |
| `LICENSES/url-vendored-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/node-fallbacks/url.js> | Lines 1–20 inclusive, complete leading MIT notice |
| `LICENSES/util-vendored-NOTICE.txt` | <https://raw.githubusercontent.com/oven-sh/bun/38afee6c84fcf48c0edb2466aa4b27d287a59c30/src/node-fallbacks/util.js> | Lines 1–25 inclusive, derivation statement and complete leading MIT notice |

The diff-match-patch attribution identifies Apache-2.0; the full Apache text
is also retained in `LICENSES/fast-diff-LICENSE.txt` and
`LICENSES/uSockets-LICENSE.txt`. Shared license terms do not replace distinct
copyright notices or establish copied-code provenance. In particular, the
short buffer header still needs full license-provenance reconciliation.

## Locally authored documentation

`DEPENDENCY-NOTICES.md`, `SOURCE-PROVISION.md`, and this provenance document
describe the collection and its limitations. They are not upstream license
texts, legal approval, or evidence that corresponding source has been delivered.

No `review.json` is supplied. Only after the collection and source arrangement
are complete and actually reviewed should every final material file be
hashed into that approval record.
