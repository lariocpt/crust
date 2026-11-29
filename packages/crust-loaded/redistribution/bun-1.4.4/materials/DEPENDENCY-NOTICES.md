# Bun 1.4.4 dependency notices — partial collection

Status: **collected upstream texts; incomplete and not approved for publication**.

This index accompanies the [Bun inventory](LICENSE.md). It records collected
material, not a complete software bill of materials, a legal opinion, or proof
that every listed component is present in a particular executable.
[Provenance](PROVENANCE.md) identifies exact source revisions, package versions,
excerpt boundaries, and formatting differences.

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
| libarchive | [COPYING](LICENSES/libarchive-COPYING.txt), [write-compress source notices](LICENSES/libarchive-write-compress-NOTICE.txt) | Root summary plus both leading copyright comments from `archive_write_add_filter_compress.c`; other source-file statements remain unreconciled. |
| libjpeg-turbo | [LICENSE.md](LICENSES/libjpeg-turbo/LICENSE.md), [README.ijg](LICENSES/libjpeg-turbo/README.ijg) | Both complete documents retained with their relative license link intact; IJG acknowledgement above. |
| TinyCC | [COPYING](LICENSES/TinyCC-COPYING.txt), [libtcc.c header](LICENSES/TinyCC-libtcc-NOTICE.txt) | Root LGPL 2.1 text and source header retained separately; header grants version 2 or later. Matching-source and relink provision remains unresolved. |
| HdrHistogram | [LICENSE.txt](LICENSES/HdrHistogram-LICENSE.txt) | Preserves public-domain/CC0 statement and alternative BSD terms; does not select a route. |
| BoringSSL | [LICENSE](LICENSES/BoringSSL-LICENSE.txt) | Complete pinned file, including its distinction between Go TLS test code and compiled libcrypto/libssl. Retaining the whole file does not assert that its test code ships. |
| Highway | [LICENSE](LICENSES/highway-LICENSE.txt) | Complete pinned file preserves alternative terms and additional licensing notes. No final route or exception applicability is selected here. |
| ICU 78.3 | [LICENSE](LICENSES/ICU-LICENSE.txt) | Complete release file, including Unicode terms, third-party sections, and build-tool exceptions. Not every listed file is necessarily present in a runtime. |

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

The nine additional crates are declared by Bun's runtime manifest and their
versions are in the pinned lockfile. Their MIT alternatives were collected;
this does not select a final legal route, require every offered alternative,
or establish the full target-filtered dependency closure. Optional,
target-specific, build-only, generated, and transitive code still need review.

## Embedded JavaScript

| Component | Collected material | Collection note |
| --- | --- | --- |
| base64-js 1.5.1 | [LICENSE](LICENSES/base64-js-LICENSE.txt) | Exact-version package notice; version also appears in Bun's fallback lockfile and vendored source. |
| ieee754 1.2.1 | [Package LICENSE](LICENSES/ieee754-LICENSE.txt), [vendored header](LICENSES/ieee754-vendored-NOTICE.txt) | Lockfile-selected package notice plus the Feross attribution from Bun's vendored source; no assertion that the vendored implementation is byte-identical to the npm package. |
| assert 2.1.0 | [LICENSE](LICENSES/assert-LICENSE.txt) | Complete exact-version package license. |
| crypto-browserify 3.12.1 | [LICENSE](LICENSES/crypto-browserify-LICENSE.txt) | Complete exact-version package license; not its dependency closure. |
| readable-stream 4.7.0 | [LICENSE](LICENSES/readable-stream-LICENSE.txt) | Complete exact-version package license, including Node.js and Joyent notices; nested versions remain unreconciled. |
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

## Work still required

- Obtain an authoritative full Bun-specific MIT copyright notice; do not
  invent its holder or year.
- Finish linked-library, embedded-code, code-port, JavaScript/Rust transitive,
  and platform-specific notice reconciliation. The collected ICU license
  and other new materials do not establish artifact-specific closure.
- Reconcile remaining libarchive and WebKit source-file notices and any
  applicable exceptions or upstream NOTICE files.
- Resolve the vendored buffer implementation's full license provenance;
  its short header alone is not a complete license grant.
- Match the collection to each actual runtime artifact and its modifications.
- Complete and test the [source/relink delivery arrangement](SOURCE-PROVISION.md),
  including TinyCC, before genuine reviewer approval.
- Review MongoDB/site application dependency notices separately; they are
  outside this Bun collection's scope.

The collection deliberately contains no `review.json`. Adding these texts
does not authorize publication or satisfy the release gate.
