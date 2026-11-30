# Bun 1.4.4 notice closure audit

Status: **draft-unapproved; evidence collection is not release approval**.

This audit accompanies [the notice index](DEPENDENCY-NOTICES.md) and
[provenance](PROVENANCE.md). The Bun source revision is
`38afee6c84fcf48c0edb2466aa4b27d287a59c30`. Source relationships and build
conditions are not proof of code retained in a distributed executable.

## Authoritative Bun notice

Verified sources:

- [Pinned root inventory](https://github.com/oven-sh/bun/blob/38afee6c84fcf48c0edb2466aa4b27d287a59c30/LICENSE.md),
  line 1: “Bun itself is MIT-licensed.”
- [Pinned license documentation](https://github.com/oven-sh/bun/blob/38afee6c84fcf48c0edb2466aa4b27d287a59c30/docs/project/license.mdx),
  line 6: the same statement.
- The GitHub recursive tree response for that revision was not truncated.
  Its root contains `LICENSE.md`, not a separate root `LICENSE` or
  `COPYRIGHT` file. This observation is not a claim that no notice exists
  elsewhere in upstream history, generated distributions, or other records.

Neither statement supplies a complete Bun-specific MIT grant and copyright
notice. **Unresolved:** obtain authoritative upstream wording applicable to
the distributed runtime. No holder, year, substitute grant, or approval is
inferred from the repository owner, package metadata, or another project's MIT
license. Upstream clarification or additional authoritative distribution
material is required to close this item.

## Vendored browser buffer

Verified history, following the file at pinned commits:

| Commit | Observation |
| --- | --- |
| `d009e02c1db0f93b24a9c1b539135a25347f1027` | Introduces a one-line `export * from "buffer";` re-export, not the vendored implementation. |
| `5ae8e5d773c6b57fe166681ffa9cdc153f69427b` | Still re-exports the package. |
| `4b63ffeceb3007e32e8f8051f9e7ea06e7a8851e` | Adds browser-polyfill usage documentation to the re-export. |
| `14b439a1155d00012a5e991fc9ba134651b34bd6` | Still re-exports `./node_modules/buffer`. |
| `8aae5342704cc07b9b552d268470445daacb4d53` | Replaces the re-export with the implementation and its Feross/MIT/Bun-modification header. |

The [vendoring commit](https://github.com/oven-sh/bun/commit/8aae5342704cc07b9b552d268470445daacb4d53)
is titled “Fix Node browser fallbacks to have util.inherit and other size
improvements (#19783).” Its `src/node-fallbacks/buffer.js` bytes hash to
`078965dc919028af5e65926a82bc9986504b02bf0bb52d7acd55888f8217f3bf`
(SHA-256). The collected header identifies the author as Feross
Aboukhadijeh and describes Bun modifications, including ES modules, pure
annotations, and newer Node features.

The vendoring snapshot is not byte-identical to `package/index.js` from
either `buffer@5.0.5` or `buffer@6.0.3`. Both exact-version package licenses
are already collected for their independent lockfile identities.
**Unresolved:** the vendored implementation's exact upstream source and
complete accompanying grant, including any separately copied Node code.
The commit and shared author/header do not establish either package as the
exclusive ancestor. No package version or copyright year is assigned to
the vendored implementation.

## Copied-code families

The pinned root inventory names these families. Entry points below are at
the Bun revision above and are collected under `inputs/evidence/`. This is
a family-level audit, not a complete per-file attribution inventory.

| Family | Verified evidence | Remaining closure |
| --- | --- | --- |
| TypeScript-Go / TypeScript | `src/sema/lib.rs:1–5` explicitly identifies checker/binder ports, Microsoft copyright and Apache 2.0. | Establish origin revisions, applicable grants/NOTICE, modifications and every copied source subset. |
| ESLint / typescript-eslint | `src/lint/lib.rs:1–14` identifies rule crates; `src/lint/code_path/mod.rs` describes ESLint code-path analysis. | Traverse rule/helper attribution and exact origins, including plugin families. |
| oxc / Biome | `src/format/lib.rs:5–9` identifies Biome via `oxc_formatter_core` and ports of `oxc_formatter`, with MIT attribution. | Preserve complete applicable grants and copyright at verified origin revisions; include linter ports separately. |
| Prettier | `src/format/lib.rs:8–9` identifies MIT and its role as specification. | Separate behavioral compatibility from copied implementation; enumerate copied modules and origin revisions. |
| PostCSS and parser subprojects | `src/format/css/mod.rs:1–5` explicitly says four parsers are ported: postcss, postcss-values-parser, postcss-selector-parser and postcss-media-query-parser. | Identify exact source revisions, source-level notices and any further subprojects. |
| esbuild | Root inventory identifies the relationship; inspected `src/js_parser/lexer.rs` has no origin pin in its opening header. | Establish historical/source provenance and complete grant; do not assign an arbitrary current esbuild license. |

The formatter's upstream documentation names Prettier 3.9.9 as its output
oracle. That is not evidence that every copied module originated exclusively
from that release. Similarly, upstream test/conformance material is not
automatically shipped code; the root inventory excludes test cases from
the binary. No current upstream branch or test dependency is substituted
for an unverified source origin.

**Unresolved:** complete source-level origin and notice traversal for these
families. Preserving attribution entry points makes the gaps reproducible;
it does not close them or assert their inclusion in a particular executable.

## Native source and target review

The acquisition catalog now retains the 93 `.c` files in the pinned
libarchive build definition's POSIX `SOURCES` list, not just selected
previously known notices. The source-scope report compares exact membership
against that acquired definition. Opening-comment inspection finds distinct
attributions, including NetBSD-derived code, the date parser's public-domain
statement, and PPMd's public-domain statement, alongside varied individual
copyright holders. Full source acquisition is not a determination that the
accompanying notice collection covers all those statements.

The PPMd statement and separately pinned libuv origin license are now in
the [notice index](DEPENDENCY-NOTICES.md#additional-transitive-and-native-collection).
The libuv copied-header README identifies commit
`bb706f5fe71827f667f0bce532e95ce0698a498d`; that is not the Windows library pin.
The source report separately records Windows-only libuv linkage, conditional
SQLite compilation, header-only Node inputs, libarchive source selection,
and the limits of the WebKit build definition. Every target stays `unknown`:
the report does not evaluate a release build or inspect its retained code.

**Unresolved:** libarchive's included headers, patches and embedded statements;
the complete JavaScriptCore/WTF/bmalloc audit; native inventory entries such as
libbase64, uucode, TigerBeetle IO and the LLVM fallback; and actual artifact
configuration, source correspondence and source/relink delivery.

## Outcomes of the four requested workstreams

| Workstream | Implemented evidence/tooling | Closure status |
| --- | --- | --- |
| Authoritative Bun notice and buffer provenance | Pinned license documentation, current buffer source and actual vendoring snapshot; recorded history and exact-package comparison limits. | **Open:** authoritative full Bun wording and complete vendored-buffer grant/origin are not established. |
| Copied-code audit | Family-level attribution table and five pinned source entry points collected separately from dependency inputs. | **Open:** exact origin and complete grant/NOTICE coverage are not established for all copied subsets. |
| Immediate Rust and embedded-JavaScript batch | 13 exact-version Rust packages with a separate derive SPDX excerpt, and nine exact-version JavaScript package licenses. | Batch collected and technically verified; full dependency/generated-code applicability remains **open**. |
| Native/source and per-target mapping | Complete declared POSIX libarchive C acquisition, exact source-list comparison, native evidence bindings and disaggregated candidate counts. | Tooling implemented; source-level notice sufficiency and actual target inclusion remain **open**. |

The current collection contains 106 notice materials and 132 analysis inputs.
Two live collections yielded 238 observations each with no technical errors;
all 238 observations matched the repeat baseline, and saved object/selection
bindings were verified offline. The 86 exact and 20 whitespace-only material
comparisons are detailed in [provenance](PROVENANCE.md).
These results do not convert any open row into legal or release approval.

## Closure standard

A collected license is not an approval or proof of target inclusion. Every
remaining source, generated-code, exception, NOTICE, and runtime relationship
must be supported by pinned evidence. A genuine reviewer must decide
applicability and sufficiency. This audit creates no `review.json` and does
not replace the separate [source/relink delivery work](SOURCE-PROVISION.md).
