# Bun 1.4.4 redistribution materials

Status: **collected upstream texts; incomplete and not approved for publication**.

This directory contains actual upstream license files, not substitute licenses
authored for their copyright holders. It is a starting collection for the
loaded edition's Bun redistribution review. It does not authorize redistribution.

## Contents

- [Upstream inventory](materials/LICENSE.md): Bun's root `LICENSE.md` text.
- [Dependency notices](materials/DEPENDENCY-NOTICES.md): added native-library,
  Rust, JavaScript, and WebKit notices, with the IJG acknowledgement and
  remaining coverage gaps.
- [License texts](materials/LICENSES/): selected complete files and clearly
  identified source-header excerpts from pinned upstream sources and
  exact-version packages, with formatting differences disclosed in provenance.
- [Source provision](materials/SOURCE-PROVISION.md): pinned source locations,
  upstream relinking procedure, and unresolved source-delivery requirements.
- [Provenance](materials/PROVENANCE.md): source URLs for each collected file.

Crust's own root MIT license remains separate. These texts do not relicense
Bun, WebKit, dependencies, or their copyright holders' work.

## Collection tooling

The internal [collector and reconciliation workflow](../../../../utils/redistribution/README.md)
reproduces pinned material selections, preserves upstream bytes and reports
candidate dependency/notice gaps. All results remain draft and unapproved;
collection success does not complete the review work below or create `review.json`.

## Pinned sources

- Bun tag: `bun-v1.4.4`.
- Bun commit: `38afee6c84fcf48c0edb2466aa4b27d287a59c30`.
- WebKit commit pinned by that Bun source:
  `d6375c72affe0f70222cdcb45012b10f0bf3a9d5`.
- Pin definition:
  <https://github.com/oven-sh/bun/blob/38afee6c84fcf48c0edb2466aa4b27d287a59c30/scripts/build/deps/webkit.ts>.

A source pin is not evidence that a particular executable was built from it.
Verify the actual runtime's provenance and platform-specific contents before
approving a release.

## Remaining review work

1. Reconcile the complete linked-library, embedded-code, polyfill, and
   platform-specific inventory with each runtime executable being shipped.
   The selected texts here are not a complete third-party-notice bundle.
2. Obtain and preserve all applicable copyright notices, license texts,
   exceptions, and NOTICE files for those exact dependency revisions,
   including Bun's own MIT copyright notice. A table saying "MIT" does not
   replace the copyright holder's notice and full license. The collection
   now contains 67 upstream texts/excerpts, including 26 added in the
   remaining-gap batch. Newly collected BoringSSL, Highway, ICU 78.3,
   JavaScript/Rust, and source-header materials address verified omissions,
   not the full dependency closure. Remaining polyfills and Rust crates,
   copied-code provenance, additional WebKit/libarchive notices, and each
   target's actual contents still need review.
3. Resolve the matching-source, modification, rebuild/relink, build-tool,
   and delivery obligations for the shipped artifacts, including TinyCC.
   The source document does not make a written offer or claim that source
   archives are hosted.
4. Have the release owner record the actual reviewer and approved
   source-provision arrangement. Do not use a fictional reviewer,
   a test fixture, or an automated collection as approval.
5. After all materials are final, create the release gate's `review.json`:
   `bun` must be `1.4.4`; `reviewedBy` must identify the actual reviewer;
   `sourceProvision` must describe the approved arrangement; and `files`
   must map every other material file's relative path to its SHA-256 hash.
6. Pin the completed materials repository and commit in the publication
   configuration, and run the existing release-readiness gate.

There is deliberately no `materials/review.json`: the current collection must
not pass the release gate as though its completeness and source provision
had been reviewed. Do not point a publishing build at this directory yet.

## Packaging

After review and completion, the existing builder accepts
`CRUST_BUN_REDISTRIBUTION_DIR` pointing at the finalized `materials/` directory.
It copies that directory to `runtime/licenses/` and includes the copied files
in `versions.json`. The release-readiness validator checks structure and file
integrity; it does not determine legal sufficiency.

See [the loaded package](../../README.md) and
[publication readiness](../../../../docs/INTERNAL.md#publication-ordering-and-readiness).
