---
id: crust-bun-source-kit-delivery
type: detailed-design
title: Bun source-kit manifest and delivery layout
status: draft
owner: unassigned
tags:
  - redistribution
  - bun
  - source-delivery
  - release
---

[CodeWiki](../../index.md) / [Specs](../index.md) / [Detailed Designs](index.md)

# Bun source-kit manifest and delivery layout

## Executive Summary

Propose a reusable, immutable Bun source kit, paired with per-runtime validation evidence and an actual human approval. Each Crust loaded archive carries a small receipt identifying those materials; a release-level delivery map binds the final archive hash to their recipient-facing locations. Sources are published before binary availability and npm launchers.

This document is a design, not implemented tooling, a completed corresponding-source delivery, a written offer, or legal approval. Unknown hashes, build provenance, owners, dependency closure, and license applicability remain publication blockers. No current source materials are promoted to approved status.

The initial scope is the loaded edition on Linux and macOS, x64 and ARM64. Compiled core/Mongo editions need separate artifact analysis: a loaded-runtime receipt must not be treated as covering their embedded runtimes. The source kit also does not replace the loaded application's own third-party notice review.

**Implementation status:** Local v1 schemas, strict record validation, bounded archive inspection, and local delivery-graph validation are implemented in [the source-kit utility](../../../../utils/source-kit/README.md). That reference documents the concrete field shapes, commands, and limits. Assembly, real recipient rebuild/modification testing, approval authentication, and publication integration remain future work. This design remains a draft, and the existing materials remain unapproved.

## Requirements

### Required outcomes

| ID | Requirement |
| --- | --- |
| SK-01 | Identify every shipped runtime by SHA-256, origin, full source revision, OS, architecture, ABI, and CPU variant; a version string is insufficient. |
| SK-02 | Deliver matching Bun, patched WebKit, TinyCC, patches, and the non-system build-input closure needed to rebuild and modify the covered runtime. |
| SK-03 | Preserve license texts, copyright notices, source modifications, source-file symlinks, and executable modes where applicable. |
| SK-04 | Provide target-specific, tested instructions for rebuilding, modifying each covered library, and running a private modified loaded installation. |
| SK-05 | Bind sources, evidence, approval, runtime, and final loaded archives without circular hashes or fabricated attestations. |
| SK-06 | Make source materials obtainable by the same recipient population as the binaries, without extra credentials or access barriers. |
| SK-07 | Fail publication on incomplete target coverage, unverifiable provenance, missing materials, failed tests, or absent actual approval. |
| SK-08 | Retain delivery materials independently of ordinary binary-cache or rolling-build cleanup. |
| SK-09 | Preserve binary-before-launcher and site-before-dependent-package publication ordering. |

### Current verified baseline

The inspected repository baseline is `b70a1da4675bc558159b3785499b72fec99c6035`.

| Observation | Evidence |
| --- | --- |
| The loaded builder checks `Bun.version === "1.4.4"`, copies `process.execPath`, and optionally copies redistribution materials into `runtime/licenses/`. It does not establish full upstream binary provenance. | [Loaded builder](../../../../packages/crust-loaded/build.ts) |
| The launcher executes the separate `runtime/bun`. The builder inventories package files in `versions.json`. | [Loaded builder](../../../../packages/crust-loaded/build.ts) |
| The validator hashes reviewed notice files but accepts any nonempty `sourceProvision` string. It does not validate source completeness, delivery, or relinking. | [Readiness validator](../../../../utils/release-readiness.ts) |
| Public loaded builds cover four OS/architecture pairs; LAN loaded builds currently cover Linux x64. Both publication paths have readiness checks. | [GitHub release workflow](../../../../.github/workflows/release.yml), [Jenkins pipeline](../../../../Jenkinsfile) |
| The existing source-provision document explicitly disclaims completed source delivery and rebuild validation. There is deliberately no approval record in that collection. | [Source provision](../../../../packages/crust-loaded/redistribution/bun-1.4.4/materials/SOURCE-PROVISION.md), [collection status](../../../../packages/crust-loaded/redistribution/bun-1.4.4/README.md) |

The collected pins are Bun `38afee6c84fcf48c0edb2466aa4b27d287a59c30`, WebKit `d6375c72affe0f70222cdcb45012b10f0bf3a9d5`, and TinyCC `05f0fafaa3be31e31d7b4b5c17dc60f62c991171`. They are candidate source identities, not proof of any executable's origin.

### License-review boundary

The selected engineering route is full-source rebuild/relink delivery. Both collected Library GPL v2 and LGPL v2.1 texts have §6(a) language permitting the work using the library in object code and/or source code; that is not a blanket finding that a particular kit satisfies those terms. Applicable source, notices, permissions, modifications, and delivery terms require component-specific review.

The older JavaScriptCore Library GPL v2 text must not be silently treated as LGPL v2.1. TinyCC's collected root text and file header also require applicability review. This design does not select a written-offer route or invent a three-year commitment. Retention must be set by the actual release/legal owners under the selected arrangement.

## Detailed Design

### 1. Separate five immutable records

All names below are proposed interfaces, not existing commands or supported file formats.

| Record | Location | Purpose |
| --- | --- | --- |
| `source-manifest.json` | Inside source kit | Inventories source inputs, licenses, target recipes, and modification instructions. |
| `validation.json` | Inside a separate evidence archive | Records tests against exact runtime and source-kit hashes. |
| `approval.json` | External release asset | Identifies the actual reviewer, approved runtime hashes, kit hash, evidence hashes, license/delivery decision, and retention policy. |
| `source-kit.json` | Loaded archive at `runtime/licenses/` | Small receipt identifying the approved kit, runtime, evidence, approval, and channel locations. |
| `source-delivery.json` | External asset beside binaries | Maps final loaded archive hashes to receipts, kit, evidence, approval, and release identity. |

The ordering is:

1. Finalize source-kit bytes and compute the archive hash.
2. Generate and freeze validation evidence using that kit and identified runtime.
3. Obtain human approval binding kit, runtime, and evidence hashes.
4. Generate the receipt; build and hash the final loaded archive.
5. Generate the delivery map binding final archives and all earlier records.
6. Generate external `SHA256SUMS`, including the delivery map and every other delivered asset, but excluding `SHA256SUMS` itself.

No object contains its own hash. Nothing inside the source kit depends on the final loaded archive, validation result, approval, or channel URL. Evidence tests use the source kit and candidate application payload, not a not-yet-built final archive. Final-archive integrity and channel readback are checked separately before publication completes.

Hash equality proves byte identity, not reviewer authenticity or source correspondence. The reviewed repository commit and protected publication process are the initial trust anchors. A future detached signature or attestation must identify its trusted issuer and verification policy; merely storing a signature beside untrusted bytes is insufficient.

### 2. Source-kit archive layout

Use gzip-compressed tar for the initial design. `bun-1.4.4-src.r1` is a human-readable immutable ID, not a content-addressed claim; SHA-256 identifies the actual bytes. Any content correction increments the kit revision and produces a new archive.

```text
bun-1.4.4-src.r1.tar.gz
└── bun-1.4.4-src.r1/
    ├── README.md
    ├── source-manifest.json
    ├── sources/
    │   ├── bun.tar.gz
    │   ├── webkit.tar.gz
    │   ├── tinycc.tar.gz
    │   └── dependencies/
    │       └── ... exact-version non-system inputs ...
    ├── licenses/
    │   ├── INDEX.md
    │   └── ... original license and notice texts ...
    ├── patches/
    │   └── ... additional downstream patches, if any ...
    ├── recipes/
    │   ├── common.md
    │   ├── linux-x64-gnu-default.md
    │   ├── linux-arm64-gnu-default.md
    │   ├── darwin-x64-system-default.md
    │   └── darwin-arm64-system-default.md
    ├── toolchains/
    │   └── ... exact tool identities and provisioning instructions ...
    └── checks/
        └── ... modification probes and expected observations ...
```

The tree is illustrative; a publishable kit must enumerate concrete files, never ellipses. A reusable kit may cover several runtimes/targets if each has separate evidence. Target labels must reflect measured ABI/CPU requirements; the names above do not assert that every upstream runtime is the default CPU variant.

Keep source snapshots as nested archives to preserve source symlinks and modes without placing them directly in the outer kit namespace. The outer kit permits only regular files and directories. Source-archive extraction requires its own safe, source-aware policy: reject traversal, device nodes, and escaping links; preserve legitimate internal source links and executable modes. If upstream requires a structure incompatible with that policy, specify and review an alternative before publication.

Bun's existing TinyCC patch belongs in the Bun snapshot. The recipe identifies it and applies it once through the integration build. `patches/` contains only additional downstream changes; do not accidentally apply the upstream integration patch twice.

### 3. Common format rules

Every record has `schemaVersion: 1`, a fixed `kind`, and `status: "draft" | "complete"`. Version 1 has no runtime schema URL to fetch. A future implementation must ship its schemas locally. Unknown schema versions, duplicate JSON keys, undeclared fields, and missing required fields fail validation. Explicitly reserved `extensions` objects may carry namespaced, non-authoritative metadata.

Digests are 64 lowercase hexadecimal characters; Git revisions are full 40-character lowercase hexadecimal values. File references are `{ "path": "...", "sha256": "...", "sizeBytes": 123 }`, where size is a nonnegative integer. Paths are normalized, case-collision-free, root-relative POSIX paths: no leading slash, drive prefix, backslash, empty segment, `.` or `..`. IDs use lowercase letters, digits, dots, underscores, and hyphens, and are unique within their collection.

A draft may use `null` for unknown values and must carry a nonempty `unresolved` array. A complete record has no nulls in required fields, no placeholders, and `unresolved: []`. Optional fields must be explicitly defined by the eventual schema; omission is not an escape from a required check. Nonempty strings alone never prove a claim.

Arrays representing sets are sorted by ID or path. JSON is UTF-8, two-space indented, LF-terminated, without comments. Hash raw file bytes, not reparsed or canonicalized JSON. Tar output should use deterministic ordering and normalized container metadata; source archive bytes remain unmodified and separately hashed.

### 4. Source manifest contract

The root fields are `schemaVersion`, `kind: "crust.bun-source-kit"`, `status`, `kitId`, `runtime`, `deliveryMethod`, `components`, `targets`, `files`, and `unresolved`. Optional `extensions` is reserved as above.

| Field | Required shape and semantics |
| --- | --- |
| `runtime` | `{name: "bun", version, sourceRevision}`. Version and revision identify intended source, not an executable. |
| `deliveryMethod` | Exactly `"full-source"` for version 1. Object-kit and written-offer routes require separate designs/schema versions. |
| `components[]` | `{id, role, source, integration, licenseFiles, modificationNoticeFiles, requires}`. Roles: `runtime`, `library`, `build-input`. |
| `source` | `{repository, revision, archive, upstreamUrl, acquiredAt}`. `archive` is a file reference; `revision` is `{kind: "git" \| "package", value}`. Package values are exact versions with registry/archive provenance in `upstreamUrl`. Timestamps are RFC 3339 UTC. |
| `integration` | `{baseState: "upstream-fork" \| "upstream", downstreamPatches, buildDefinitionFiles}`. Patches and build definitions are file references, either kit-root files or nested source members identified by `{componentId, memberPath, sha256, sizeBytes}`. Patch arrays preserve application order. |
| `licenseFiles`, `modificationNoticeFiles` | Arrays of kit file references. Empty modification notices require explicit confirmation in target review that there are no additional downstream modifications needing notices. Upstream fork changes remain part of the source review. |
| `requires` | Component-ID array expressing the non-system source/build dependency closure. Every referenced ID must exist; target selection determines which closure is needed. |
| `targets[]` | `{id, platform, componentIds, recipe, toolchain, prerequisites, networkPolicy, checks}`. |
| `platform` | `{os: "linux" \| "darwin", arch: "x64" \| "arm64", abi, cpuVariant, minimumOs}`. Explicit values must agree with the actual runtime. Use `abi: "system"` for macOS; record deployment requirements separately in `minimumOs`. |
| `recipe` | File reference documenting layout, source extraction, generated inputs, build configuration, library edits, rebuild, and private runtime replacement. |
| `toolchain` | File reference recording exact compiler/linker/Rust/bootstrap-Bun versions, target SDK/sysroot identity, and provisioning. Container images, where used, require immutable digests, not tags alone. |
| `prerequisites` | Array of `{name, versionConstraint, provisioning, classification, rationale}`; classification is `system` or `toolchain`. Record reviewer-accepted exceptions and availability constraints; never label an arbitrary missing dependency “system.” |
| `networkPolicy` | `{mode: "offline-after-prerequisites", prerequisiteAllowlist}`. Allowlist entries are exact prerequisite origins with purpose; dependency-source downloads during the build are forbidden. |
| `checks` | File references for a baseline rebuild, WebKit modification probe, TinyCC modification probe when applicable, and loaded-application smoke checks. |
| `files[]` | Sorted file-reference inventory of every regular kit member except `source-manifest.json`. Reject missing, extra, duplicate, or mismatched files. |
| `unresolved` | Array of `{id, description, blocksPublication: true}`; must be empty for complete status. |

The manifest cannot hash itself; its archive's external digest covers it. Each referenced kit file must also occur exactly once in `files`. Nested member references must resolve within the indicated source archive and match the member bytes. Dependency cycles, if upstream has them, require explicit handling in the recipe rather than pretending a topological build is possible.

The source kit must contain the required non-system inputs even if upstream normally fetches them. This includes applicable Rust/JavaScript sources, generated-input generators, lockfiles, and dependency configuration, not only the three headline repositories. Preserve necessary Git metadata or supply a tested archive-build method where revision detection depends on Git. Describe regeneration rather than providing opaque generated binaries alone.

#### Deliberately non-publishable draft example

This is parseable JSON illustrating the envelope and known pins, not a complete manifest, schema implementation, or evidence that source archives have been collected.

```json
{
  "schemaVersion": 1,
  "kind": "crust.bun-source-kit",
  "status": "draft",
  "kitId": "bun-1.4.4-src.r1",
  "runtime": {
    "name": "bun",
    "version": "1.4.4",
    "sourceRevision": "38afee6c84fcf48c0edb2466aa4b27d287a59c30"
  },
  "deliveryMethod": "full-source",
  "components": [],
  "targets": [],
  "files": [],
  "unresolved": [
    {
      "id": "source-closure",
      "description": "Acquire and hash matching source inputs, including WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5 and TinyCC 05f0fafaa3be31e31d7b4b5c17dc60f62c991171; resolve dependency closure and actual runtime provenance.",
      "blocksPublication": true
    },
    {
      "id": "recipient-validation",
      "description": "Populate target recipes and obtain successful recipient rebuild and library-modification evidence before review.",
      "blocksPublication": true
    }
  ]
}
```

Complete manifests require nonempty components, targets, and files, including the Bun, WebKit, and applicable TinyCC records. An inapplicable component/check needs target-specific evidence and actual reviewer acceptance, not a silent omission.

### 5. Evidence, approval, and package receipt

An evidence archive has one root directory containing `validation.json` and its referenced reports. The root fields are the common envelope, `kind: "crust.bun-source-validation"`, `sourceKit` (archive file reference), `runtimes[]`, `files[]`, and `unresolved`. Its file inventory excludes only `validation.json`, using the same rules as the source kit.

Each runtime record contains:

- `id`, `targetId`, `runtimeSha256`, `runtimeSizeBytes`, `reportedRevision`, `origin`, `buildProvenance`, and `checks`.
- `origin` contains the actual acquisition URL, acquisition timestamp, original distribution archive hash when applicable, and the executable member path. Docker acquisition additionally records the immutable image digest and executable path.
- `buildProvenance` references a report connecting the executable to source, target flags, upstream changes, and selected dependency variants. Version/revision output alone does not establish correspondence. Unavailable provenance is explicitly unresolved and blocks publication until reviewed evidence closes it.
- `checks` records `baseline-rebuild`, `webkit-modification`, `tinycc-modification`, and `loaded-smoke`. Each has `outcome: "pass" | "fail" | "not-applicable"`, start/finish timestamps, and file references to its report and logs. Reports identify environment/toolchain, kit hash, rebuilt executable hashes, edit/patch, observed behavior, and exit status. `not-applicable` requires a reason and evidence accepted in approval; `skipped` is not an accepted outcome.

The validation archive hash is external. A source kit can be reused, but evidence for a different runtime hash, target, or material configuration cannot be silently reused.

`approval.json` has the common envelope, `kind: "crust.bun-source-approval"`, `sourceKit`, `evidence[]`, `runtimeSha256s`, `reviewer`, `decision`, `licenseAssessment`, `deliveryPolicy`, and `unresolved`. `sourceKit` and evidence entries are archive file references. `reviewer` contains actual name/organizational identity and review timestamp, not an automated job name. `decision` must be `"approved"` for publication. `licenseAssessment` records reviewed components, applicable terms, selected route, exceptions, and permission/notice conclusions as a concrete review record.

`deliveryPolicy` records accountable owner/contact, recipient audience, allowed channels, retention basis and minimum retention commitment, legal-hold process, and restoration procedure. Unknown ownership or retention blocks approval. Sensitive internal contact details must not leak into public assets; provide a real public role contact where appropriate.

The receipt has the common envelope, `kind: "crust.bun-source-receipt"`, `kitId`, `targetId`, `runtimeSha256`, `sourceKit`, `evidence[]`, `approval`, `deliveryLocations[]`, and `unresolved`. Asset references use file references; delivery locations have `{channel: "github" | "apps", assetPath, url}` and resolve the referenced asset basename in that channel. The receipt references only already-finalized external objects and never the loaded archive containing it.

The proposed builder must verify the actual copied runtime hash against approval before emitting a receipt. Receipt and finalized notices enter `versions.json` through normal inventory generation. The new receipt does not authorize editing an installed release in place: modified installations get their own identity/inventory and must not impersonate original release bytes.

### 6. Delivery map and recipient layout

`source-delivery.json` has the common envelope, `kind: "crust.bun-source-delivery"`, `release`, `assets[]`, `loadedArtifacts[]`, and `unresolved`.

`release` identifies Crust full commit, public version/tag when applicable, and the distinct LAN apps/npm versions when applicable. Do not equate those version strings. Optional channel identities are explicitly declared by schema and omitted when absent.

`assets[]` contains unique `{path, sha256, sizeBytes, role, locations}` records. Roles are `source-kit`, `evidence`, `approval`, and `loaded-archive`. Each location specifies channel and absolute immutable HTTPS URL. `loadedArtifacts[]` maps `{assetPath, targetId, runtimeSha256, receiptPath, receiptSha256, sourceKitPath, evidencePaths, approvalPath}` to those assets. Receipt path is always `runtime/licenses/source-kit.json`; its hash is of the exact archived receipt bytes. Every loaded archive must have exactly one mapping, and references must agree across manifest, evidence, approval, receipt, and final runtime bytes.

Proposed public release assets, alongside existing binary assets:

```text
GitHub Release <actual-tag>/
├── bun-1.4.4-src.r1.tar.gz
├── bun-1.4.4-src.r1-evidence-<validation-id>.tar.gz
├── bun-1.4.4-src.r1-approval-<approval-id>.json
├── crust-linux-x64-loaded.tar.gz
├── crust-linux-arm64-loaded.tar.gz
├── crust-darwin-x64-loaded.tar.gz
├── crust-darwin-arm64-loaded.tar.gz
├── source-delivery.json
└── SHA256SUMS
```

Angle-bracket labels are design variables, not valid publishable filenames. Evidence may be split across multiple archives as listed by the map. Copy the exact source-kit bytes into each release that references it, avoiding dependency on an earlier release's continued availability. The current workflow's `out/crust-*` upload/checksum glob does not cover `bun-*` or the delivery map; implementation must use an explicit complete asset list.

For LAN, propose sibling immutable URLs below one release prefix:

```text
<approved-artifact-origin>/releases/crust/<apps-version>/
├── bun-1.4.4-src.r1.tar.gz
├── bun-1.4.4-src.r1-evidence-<validation-id>.tar.gz
├── bun-1.4.4-src.r1-approval-<approval-id>.json
├── crust-linux-x64-loaded.tar.gz
├── source-delivery.json
└── SHA256SUMS
```

The LAN route is proposed; no server endpoint, publisher support, or retention behavior is asserted. The actual URL must be selected and tested before approval. Existing artifact-index installer resolution may remain, but the package receipt must lead recipients to this complete immutable delivery set without requiring CI access. Identical kit bytes must have the same hash across channels.

Public binary recipients must not be sent to a LAN-only source URL. LAN recipients must have source access no more restrictive than binary access. No `latest` URLs, expiring signed download URLs, CI-only artifacts, mutable branch archives, or private source-only credentials qualify as the delivery location. Upstream URLs remain provenance, not the sole delivery mechanism.

The loaded package keeps existing notice files and adds the receipt and a finalized `SOURCE-PROVISION.md` with recipient instructions. The full source kit remains a sibling download rather than inflating every install. This choice needs actual license review of the selected equivalent-access arrangement; if that review requires accompanying materials inside each binary archive, revise packaging before publication.

### 7. Release sequencing and retention

1. Identify exact runtime bytes on every build target; reject unreviewed source correspondence or binary substitutions.
2. Finalize the reusable source kit, recipes, and per-runtime evidence. Obtain actual approval for the intended channels and retention policy.
3. Build loaded archives with matching receipts and finalized notice materials. Validate every target and produce the complete delivery map.
4. Stage the full delivery set. Verify hashes, receipt contents, runtime hashes, and all graph references locally.
5. Publish source/evidence/approval assets first, then binary assets and map/checksums. Prefer a draft GitHub release or equivalent hidden staging, making the complete release visible only after verification.
6. Read back every asset from its recipient-facing URL, verify bytes and access policy, then enable artifact-index visibility. Where hidden staging is unavailable, sources must be accessible before any corresponding binary.
7. Preserve site-before-dependent-package ordering and publish npm launchers only after source and binary delivery checks pass.
8. Record readback results separately as operational evidence; they cannot be inserted into already-hashed assets. A failed readback blocks launchers and marks the release incomplete.

Pin source kits, evidence, approvals, maps, and checksums independently of the ordinary apps publisher's rolling retention. Source obligations do not disappear when a binary falls out of a “last N builds” list. Maintain a reference index from each runtime/release to its materials; garbage collection requires owner approval and satisfaction of applicable retention and legal-hold rules. Publish no new retention promise until the responsible party accepts it.

GitHub and LAN publication are independently validated planes. Success on one does not authorize the other's launchers. Publicly visible partial releases must not be described as successful, and previously published immutable assets must never be overwritten with corrected bytes.

### 8. Compatibility with current review materials

Leave the current unapproved collection unchanged. Do not create its `review.json` merely to exercise this design.

A future implementation retains the existing reviewed notice-file hashes and human `reviewedBy` record. It adds structured source-delivery validation as a separate requirement rather than interpreting `sourceProvision` prose as a machine-verifiable attestation. The legacy record must also hash the new receipt when included in finalized materials.

Receipt generation must happen after source approval and before final package inventory. Target-specific receipts mean finalized packaging materials may differ by target. Builders must not reuse one target's `review.json` for another target's changed receipt. Implement explicit target-material finalization and validator tests before wiring either workflow.

This design does not change runtime hash checks into an execution-time restriction on user modifications. It strengthens release construction and delivery, not control over recipients' private installations.

## Error Handling

| Condition | Required response |
| --- | --- |
| Unsupported schema, duplicate keys, invalid paths, duplicate IDs, or unexpected files | Reject before extraction/build; report exact record and field. |
| Source archive traversal, unsafe link, special file, collision, or excessive expansion | Reject extraction using configured size/member/depth limits; never run source-provided hooks merely to inspect it. |
| Missing source/dependency/patch or undeclared build network access | Fail completeness check; no automatic online fallback. |
| Runtime version matches but hash, target, CPU variant, or provenance differs | Reject runtime-to-kit binding. |
| Required check fails or is absent; claimed inapplicability lacks approval | Block that target and the complete release asset set. |
| Hash mismatch or missing kit/receipt/approval/map reference | Reject publication or readback; report the broken edge. |
| Actual reviewer, delivery owner, retention basis, or access approval absent | Keep draft; automation must not synthesize approval. |
| Published bytes differ on rerun | Refuse overwrite; create a new immutable kit/release identity and revalidate. |
| Source URL becomes unavailable after release | Restore identical preserved bytes, alert the owner, and stop new publications using that delivery until restored. |

## Testing Strategy

All checks below are proposed acceptance tests, not test results.

| Test | Positive control | Negative control |
| --- | --- | --- |
| Manifest validation | Complete fixture with valid file/member hashes and graph | Draft example, empty closure, unsupported version, duplicate keys, undeclared field |
| Archive safety | Internal source symlink and executable script preserved | Escaping link, traversal, device node, duplicate member, case collision, decompression limit |
| Provenance binding | Runtime hash and target match actual reviewed evidence | Same version with different executable; unapproved CPU/ABI variant |
| Dependency closure | Build succeeds offline after declared prerequisites | Fresh build with one required input removed cannot fetch it silently |
| Baseline rebuild | Clean environment builds and runs Bun from the kit | Developer-only cache or missing Git metadata dependency is detected |
| WebKit modification | Observable probe survives rebuild and runs in modified runtime | Unchanged prebuilt WebKit cannot satisfy the probe |
| TinyCC modification | Observable TinyCC probe runs where that component applies | Probe skipped or stale TinyCC object reused |
| Loaded runtime use | Private installation runs representative CLI, site, and Mongo checks | Wrong architecture or incompatible runtime fails honestly |
| Binding graph | Exact kit/evidence/approval/receipt/final archive agrees | Swap a kit, evidence bundle, receipt, or approval from another target |
| Recipient delivery | Every asset downloads and hashes correctly in each channel | LAN-only source for public binary; missing source; expiring URL |
| Immutability/retention | Identical rerun accepted; referenced source retained | Changed bytes at same ID rejected; rolling cleanup cannot delete pinned source |
| Review materials | Per-target notice inventory includes matching receipt | Other target's review hashes or fictional approval rejected |

Run native recipient validation for each distributed OS/architecture/ABI/CPU variant before publication. Do not treat cross-compilation alone as execution evidence. A bit-identical rebuild is desirable evidence but not assumed; reports must explain differences and still demonstrate matching sources and usable modification/relinking.

## Implementation Plan

1. Resolve actual runtime origin/provenance and complete the source/license dependency inventory; assign release/legal owners and retention policy.
2. Implement local versioned schemas and strict validators for the five records, archive safety, file inventories, and graph references. Add the negative controls above.
3. Assemble the source kit and target recipes; preserve inputs and validate clean baseline and modified WebKit/TinyCC builds. No invented hashes or `pass` results.
4. Implement target-material finalization, receipts, runtime hash binding, and delivery-map generation without weakening current notice and website gates.
5. Add staging, explicit asset publication, recipient readback, and independent source retention to both release planes. Verify server capabilities before selecting LAN URLs.
6. Update the finalized source-provision instructions, project usage documentation where behavior changes, and the separate website documentation and its gates before shipping the capability.

## Open Questions

- Who accepts source-delivery ownership, legal review, retention, and restoration responsibilities?
- What authoritative evidence connects each acquired upstream Bun runtime to its full sources and release configuration?
- Which dependency sources, generated inputs, SDKs, and bootstrap tools are needed per target, and which prerequisites are legitimately external under the reviewed arrangement?
- Can all target recipes rebuild without opaque upstream prebuilt libraries, including production/local WebKit configuration differences?
- Which exact modifications provide robust WebKit and TinyCC execution probes?
- Does the approved delivery route permit sibling source downloads for every applicable component, or require embedding additional materials?
- Which LAN storage/publisher supports immutable release directories, staging visibility, and retention independent of rolling binaries?
- What trusted signing/attestation mechanism, if any, should complement protected publication and raw SHA-256 integrity?

## Related

- [Existing redistribution collection](../../../../packages/crust-loaded/redistribution/bun-1.4.4/README.md)
- [Draft source provision](../../../../packages/crust-loaded/redistribution/bun-1.4.4/materials/SOURCE-PROVISION.md)
- [Loaded package builder](../../../../packages/crust-loaded/build.ts)
- [Current release-readiness validator](../../../../utils/release-readiness.ts)
- [Public release workflow](../../../../.github/workflows/release.yml)
- [LAN pipeline](../../../../Jenkinsfile)
