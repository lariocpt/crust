# Bun 1.4.4 dependency notices — partial collection

Status: **collected upstream texts; incomplete and not approved for publication**.

This index accompanies the [Bun inventory](LICENSE.md). It records collected
material, not a complete software bill of materials, a legal opinion, or proof
that every listed component is present in a particular executable.
[Provenance](PROVENANCE.md) identifies exact source revisions, package versions,
excerpt boundaries, and formatting differences.

The [notice closure audit](NOTICE-AUDIT.md) records authoritative-notice
research, buffer history, copied-code evidence, and unresolved closure work.

## Independent JPEG Group acknowledgement

This software is based in part on the work of the Independent JPEG Group.

The acknowledgement is included for the Bun/libjpeg-turbo redistribution
collection. Preserve it in the accompanying materials for an applicable
distribution; its presence here does not establish that all release obligations
have been satisfied.

## Native libraries

| Component | Collected material | Collection note |
| --- | --- | --- |
| Brotli | [LICENSE](LICENSES/brotli-LICENSE.txt) | Complete pinned MIT notice. |
| c-ares | [LICENSE.md](LICENSES/c-ares-LICENSE.md) | Complete pinned MIT notice. |
| mimalloc | [LICENSE](LICENSES/mimalloc-LICENSE.txt) | Complete pinned MIT notice. |
| libdeflate | [COPYING](LICENSES/libdeflate-COPYING.txt) | Complete pinned MIT notice. |
| lol-html | [LICENSE](LICENSES/lol-html-LICENSE.txt) | Complete pinned BSD-3-Clause notice. |
| ls-hpack | [LICENSE](LICENSES/ls-hpack-LICENSE.txt) | Complete pinned MIT notice. |
| ls-qpack | [LICENSE](LICENSES/ls-qpack-LICENSE.txt) | Complete pinned MIT notice. |
| lsquic | [LICENSE](LICENSES/lsquic-LICENSE.txt), [LICENSE.chrome](LICENSES/lsquic-LICENSE.chrome) | Both the main and additional Chromium notice are retained. |
| picohttpparser | [Source header](LICENSES/picohttpparser-NOTICE.txt) | Complete first comment from `picohttpparser.c`; preserves MIT/Perl alternative language. |
| libspng | [LICENSE](LICENSES/libspng-LICENSE.txt), [libpng-derived notices](LICENSES/libspng-libpng-NOTICES.txt) | Root BSD notice plus the separate PNG Reference Library License version 2 and three SIMD attribution comments from `spng.c`. |
| libwebp | [COPYING](LICENSES/libwebp-COPYING.txt) | Complete pinned BSD notice. |
| zstd | [LICENSE](LICENSES/zstd-LICENSE.txt) | BSD option collected; no claim that all alternative license files are included. |
| zlib-ng | [LICENSE.md](LICENSES/zlib-ng-LICENSE.md) | Complete pinned zlib license. |
| libarchive | [COPYING](LICENSES/libarchive-COPYING.txt), [write-compress source notices](LICENSES/libarchive-write-compress-NOTICE.txt), [xxhash notice](LICENSES/libarchive-xxhash-NOTICE.txt), [ZIP-writer notice](LICENSES/libarchive-zip-writer-NOTICE.txt) | Root summary plus selected source-file notices. Bun's pinned build lists the xxhash and ZIP-writer sources; final link retention and remaining source-file statements remain unreconciled. |
| libjpeg-turbo | [LICENSE.md](LICENSES/libjpeg-turbo/LICENSE.md), [README.ijg](LICENSES/libjpeg-turbo/README.ijg) | Both complete documents retained with their relative license link intact; IJG acknowledgement above. |
| TinyCC | [COPYING](LICENSES/TinyCC-COPYING.txt), [libtcc.c header](LICENSES/TinyCC-libtcc-NOTICE.txt) | Root LGPL 2.1 text and source header retained separately; header grants version 2 or later. Matching-source and relink provision remains unresolved. |
| HdrHistogram | [LICENSE.txt](LICENSES/HdrHistogram-LICENSE.txt) | Preserves public-domain/CC0 statement and alternative BSD terms; does not select a route. |
| BoringSSL | [LICENSE](LICENSES/BoringSSL-LICENSE.txt) | Complete pinned file, including its distinction between Go TLS test code and compiled libcrypto/libssl. Retaining the whole file does not assert that its test code ships. |
| Highway | [LICENSE](LICENSES/highway-LICENSE.txt) | Complete pinned file preserves alternative terms and additional licensing notes. No final route or exception applicability is selected here. |
| ICU 78.3 | [LICENSE](LICENSES/ICU-LICENSE.txt) | Complete release file, including Unicode terms, third-party sections, and build-tool exceptions. Not every listed file is necessarily present in a runtime. |
| uWebSockets | [LICENSE](LICENSES/uWebSockets-LICENSE.txt) | Complete Apache file from Bun's pinned in-tree `packages/bun-uws`; distinct provenance from uSockets, despite identical license bytes. Component copyright/source-file audit remains open. |

Bun's build lists are evidence for collection, not a complete inventory of the
code retained in a particular binary. Bun's patches, compiled source subsets,
and target configuration still need reconciliation.

For libspng, the separate libpng notice has source-preservation requirements and
says product-documentation acknowledgement is appreciated, not required. Its
collection is not a claim that a standalone binary acknowledgement is mandatory.

The ICU version comes from the pinned WebKit `icu/source.json`. Bun's prebuilt
Linux WebKit integration bundles static ICU libraries; local-WebKit and macOS
system-ICU configurations need separate treatment. This collection does not
generalize the Linux prebuilt configuration to every artifact.

## Rust runtime dependencies

| Component | Collected material | Collection note |
| --- | --- | --- |
| Patched rust-argon2 at `ed81866f163f0c7026aa6fd8388adf37242eb32a` | [MIT](LICENSES/rust-argon2-LICENSE-MIT.txt), [Apache](LICENSES/rust-argon2-LICENSE-APACHE.txt) | Both alternative texts preserved; Bun's patch and runtime applicability need final review. |
| encoding_rs 0.8.35 | [MIT](LICENSES/encoding_rs-LICENSE-MIT.txt), [Apache](LICENSES/encoding_rs-LICENSE-APACHE.txt), [WHATWG](LICENSES/encoding_rs-LICENSE-WHATWG.txt) | All three license files collected; do not assume every notice is an interchangeable alternative. |
| bcrypt 0.19.0 | [LICENSE](LICENSES/bcrypt-LICENSE.txt) | Complete MIT notice from the exact crate package. |
| getrandom 0.4.2 | [MIT](LICENSES/getrandom-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| sha3 0.10.9 | [MIT](LICENSES/sha3-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| blake2 0.10.6 | [MIT](LICENSES/blake2-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| bytemuck 1.25.0 | [MIT](LICENSES/bytemuck-LICENSE-MIT.txt) | MIT alternative collected; package also offers Zlib and Apache alternatives. |
| thiserror 2.0.18 | [MIT](LICENSES/thiserror-LICENSE-MIT.txt) | Complete package file retained without inventing a copyright line. |
| bstr 1.12.1 | [MIT](LICENSES/bstr-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| scopeguard 1.2.0 | [MIT](LICENSES/scopeguard-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| libc 0.2.186 | [MIT](LICENSES/libc-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| bitflags 2.11.1 | [MIT](LICENSES/bitflags-LICENSE-MIT.txt) | Complete MIT alternative from the exact crate package. |
| const_format 0.2.36 | [Zlib](LICENSES/const_format-0.2.36-LICENSE-ZLIB.md) | Complete package license; no MIT terms inferred. Macro/generated-code and transitive coverage remain open. |
| enum-map 2.7.3 | [MIT template](LICENSES/enum-map-2.7.3-LICENSE-MIT.txt), [lib.rs SPDX block](LICENSES/enum-map-2.7.3-lib-NOTICE.txt) | Upstream grant and separate attribution block preserved verbatim. The template's placeholders are not replaced; other source-file attributions remain unaudited. |
| enumset 1.1.10 | [MIT](LICENSES/enumset-1.1.10-LICENSE-MIT.txt) | Complete MIT alternative from the exact package; derive/generated-code dependency notices are not covered automatically. |
| strum 0.26.3 | [LICENSE](LICENSES/strum-0.26.3-LICENSE.txt) | Complete exact-version MIT grant; does not cover a separate macros package automatically. |

The nine additional crates are declared by Bun's runtime manifest and their
versions are in the pinned lockfile. Their MIT alternatives were collected;
this does not select a final legal route, require every offered alternative,
or establish the full target-filtered dependency closure. Optional,
target-specific, build-only, generated, and transitive code still need review.
The later four-package high-priority batch retains the license files described
in its rows, including const_format's Zlib terms and enum-map's separate SPDX
block; see [provenance](PROVENANCE.md#high-priority-pinned-notice-batch).

## Embedded JavaScript

| Component | Collected material | Collection note |
| --- | --- | --- |
| base64-js 1.5.1 | [LICENSE](LICENSES/base64-js-LICENSE.txt) | Exact-version package notice; version also appears in Bun's fallback lockfile and vendored source. |
| ieee754 1.2.1 | [Package LICENSE](LICENSES/ieee754-LICENSE.txt), [vendored header](LICENSES/ieee754-vendored-NOTICE.txt) | Lockfile-selected package notice plus the Feross attribution from Bun's vendored source; no assertion that the vendored implementation is byte-identical to the npm package. |
| assert 2.1.0 | [LICENSE](LICENSES/assert-LICENSE.txt) | Complete exact-version package license. |
| crypto-browserify 3.12.1 | [LICENSE](LICENSES/crypto-browserify-LICENSE.txt) | Complete exact-version package license; not its dependency closure. |
| readable-stream 4.7.0 | [LICENSE](LICENSES/readable-stream-LICENSE.txt) | Complete exact-version package license, including Node.js and Joyent notices. |
| readable-stream 2.3.8 and 3.6.2 | [2.3.8 LICENSE](LICENSES/readable-stream-2.3.8-LICENSE.txt), [3.6.2 LICENSE](LICENSES/readable-stream-3.6.2-LICENSE.txt) | Separate exact-version package files with both Node.js and Joyent notices. Generated-bundle reachability and transitive closure remain unresolved. |
| buffer 5.0.5 and 6.0.3 | [5.0.5 LICENSE](LICENSES/buffer-5.0.5-LICENSE.txt), [6.0.3 LICENSE](LICENSES/buffer-6.0.3-LICENSE.txt) | Complete Feross/contributors MIT grants from locked packages; neither establishes Bun's separate vendored buffer ancestry. |
| pako 1.0.11 | [LICENSE](LICENSES/pako-LICENSE.txt), [zlib source notice](LICENSES/pako-zlib-NOTICE.txt) | Root MIT file plus the identical complete line-comment notice from deflate/inflate. Other source headers and actual bundle reachability remain unreconciled. |
| Vendored browser buffer | [Source header](LICENSES/buffer-vendored-NOTICE.txt) | Author, MIT identification, and modification statement only; this header is not a complete MIT grant or proof of an exact npm source version. |
| Vendored browser URL | [Source notice](LICENSES/url-vendored-NOTICE.txt) | Complete leading Joyent/Node MIT comment. |
| Vendored browser util | [Source notice](LICENSES/util-vendored-NOTICE.txt) | Derivation statement identifying util 0.12.5 plus the complete leading Joyent/Node MIT comment. |

Bun's `src/resolver/node_fallbacks.rs` embeds compressed fallback resources in
release builds. Their browser-target-only use does not mean the resources are
absent from the executable. The package versions above come from the pinned
fallback lockfile; the generated bundle and transitive dependency closure still
need reconciliation, including multiple nested package versions.

## Copied-code and platform-header notices

| Material | Collected text | Limitation |
| --- | --- | --- |
| diff-match-patch port attribution | [Bun source notice](LICENSES/text-diff-NOTICE.txt) | Preserves the exact port attribution and Apache-2.0 identification from `src/text_diff/lib.rs`; the full Apache text is also present in this collection. |
| fast-diff 1.3.0 | [LICENSE](LICENSES/fast-diff-LICENSE.txt) | Exact referenced-package license, not proof that Bun copied precisely this package release or that all port notices are reconciled. |
| Copied libuv header | [Source notice](LICENSES/libuv-header-NOTICE.txt) | Complete first comment from Bun's vendored `uv.h`; does not assert Windows libuv linkage on Linux/macOS or complete POSIX-header coverage. |

## Additional WebKit source notices

The [JavaScriptCore VM header](LICENSES/JavaScriptCore-VM-NOTICE.txt) preserves
the audited Apple 2008–2025 notice from the first complete comment in
`Source/JavaScriptCore/runtime/VM.cpp`.

The [WTF FastMalloc header](LICENSES/WTF-FastMalloc-NOTICE.txt) preserves
the Google and Apple notice from the first complete comment in
`Source/WTF/wtf/FastMalloc.cpp`. Its inclusion in each shipped artifact remains
unverified.

These supplement, rather than replace, the earlier selected WebKit license
files. They do not complete the JavaScriptCore/WTF/bmalloc source-file audit.

The [simdutf license](LICENSES/WTF-simdutf-LICENSE.txt) is the full MIT
notice from the pinned WebKit `Source/WTF/wtf/simdutf` directory. The
[SIMDUTF wrapper notice](LICENSES/WTF-SIMDUTF-wrapper-NOTICE.txt) separately
retains Apple's BSD conditions from the first complete comment in
`Source/WTF/wtf/SIMDUTF.cpp`. Bun's shim includes WebKit's wrapper; this
source relationship is not artifact-retention proof or a complete simdutf
source-file notice audit.

## Additional transitive and native collection

This batch adds 25 materials, bringing the catalog to 106 notice materials.
See [provenance](PROVENANCE.md#transitive-and-native-evidence-batch) for exact
package members, the eight new whitespace-only comparisons, and acquisition
limitations. Package license collection is not proof of runtime retention.

| Component | Collected material |
| --- | --- |
| digest 0.10.7 | [MIT](LICENSES/digest-0.10.7-LICENSE-MIT.txt) |
| keccak 0.1.6 | [MIT](LICENSES/keccak-0.1.6-LICENSE-MIT.txt) |
| blowfish 0.9.1 | [MIT](LICENSES/blowfish-0.9.1-LICENSE-MIT.txt) |
| subtle 2.6.1 | [BSD](LICENSES/subtle-2.6.1-LICENSE.txt) |
| zeroize 1.8.2 | [MIT](LICENSES/zeroize-1.8.2-LICENSE-MIT.txt) |
| base64 0.22.1 | [MIT](LICENSES/base64-0.22.1-LICENSE-MIT.txt) |
| const_format_proc_macros 0.2.34 | [Zlib](LICENSES/const_format_proc_macros-0.2.34-LICENSE-ZLIB.md) |
| konst 0.2.20 | [Zlib](LICENSES/konst-0.2.20-LICENSE-ZLIB.md) |
| konst_macro_rules 0.2.19 | [Zlib](LICENSES/konst_macro_rules-0.2.19-LICENSE-ZLIB.md) |
| enum-map-derive 0.17.0 | [MIT template](LICENSES/enum-map-derive-0.17.0-LICENSE-MIT.txt), [SPDX block](LICENSES/enum-map-derive-0.17.0-lib-NOTICE.txt) |
| enumset_derive 0.14.0 | [MIT](LICENSES/enumset_derive-0.14.0-LICENSE-MIT.txt) |
| strum_macros 0.26.4 | [MIT](LICENSES/strum_macros-0.26.4-LICENSE.txt) |
| thiserror-impl 2.0.18 | [MIT](LICENSES/thiserror-impl-2.0.18-LICENSE-MIT.txt) |
| browserify-zlib 0.2.0 | [Complete license](LICENSES/browserify-zlib-0.2.0-LICENSE.txt) |
| events 3.3.0 | [License](LICENSES/events-3.3.0-LICENSE.txt) |
| process 0.11.10 | [License](LICENSES/process-0.11.10-LICENSE.txt) |
| stream-http 3.2.0 | [License](LICENSES/stream-http-3.2.0-LICENSE.txt) |
| string_decoder 1.1.1 / 1.3.0 | [1.1.1](LICENSES/string_decoder-1.1.1-LICENSE.txt), [1.3.0](LICENSES/string_decoder-1.3.0-LICENSE.txt) |
| safe-buffer 5.1.2 / 5.2.1 | [5.1.2](LICENSES/safe-buffer-5.1.2-LICENSE.txt), [5.2.1](LICENSES/safe-buffer-5.2.1-LICENSE.txt) |
| util 0.12.5 | [License](LICENSES/util-0.12.5-LICENSE.txt) |
| POSIX copied-header libuv origin | [Pinned origin license](LICENSES/libuv-posix-origin-LICENSE.txt) |
| libarchive PPMd | [Public-domain source statement](LICENSES/libarchive-ppmd7-NOTICE.txt) |

The copied-header libuv origin is separate from the Windows library build.
The PPMd statement is collected as source evidence, not a determination that
binary acknowledgement is mandatory. Enum-map-derive's template placeholders
remain unchanged; neither that template nor its single SPDX block completes
its per-file audit. Macro crates and the other Rust packages may contain
build-time/generated code; lockfile presence alone does not prove inclusion.

The collector also acquires all 93 `.c` sources in the pinned libarchive
POSIX build list, verifies the list membership, and binds native source-condition
notes to acquired evidence. Those objects are review inputs, not a complete
redistribution notice bundle. All four release-target inclusion states remain
unknown and require artifact/configuration evidence.

## Work still required

- Obtain an authoritative full Bun-specific MIT copyright notice; do not
  invent its holder or year.
- Finish linked-library, embedded-code, code-port, JavaScript/Rust transitive,
  and platform-specific notice reconciliation. The collected ICU license
  and other new materials do not establish artifact-specific closure.
- Reconcile remaining libarchive and WebKit source-file notices and any
  applicable exceptions or upstream NOTICE files.
- Resolve native inventory entries still unmapped to the pinned build sources,
  including libbase64 and uucode, and the copied/ported-code families.
- Resolve the vendored buffer implementation's full license provenance;
  its short header alone is not a complete license grant.
- Match the collection to each actual runtime artifact and its modifications.
- Complete and test the [source/relink delivery arrangement](SOURCE-PROVISION.md),
  including TinyCC, before genuine reviewer approval.
- Review MongoDB/site application dependency notices separately; they are
  outside this Bun collection's scope.

The collection deliberately contains no `review.json`. Adding these texts
does not authorize publication or satisfy the release gate.
