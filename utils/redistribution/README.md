# Redistribution collection and reconciliation

Internal, zero-dependency Bun tooling for the incomplete
[Bun 1.4.4 redistribution collection](../../packages/crust-loaded/redistribution/bun-1.4.4/README.md).
This collects review inputs; it does not approve redistribution, assemble
corresponding source, execute builds, or publish anything.

## Commands

From the repository root, using Bun 1.4.4:

```sh
bun utils/collect-redistribution.ts collect /tmp/crust-materials-first
bun utils/collect-redistribution.ts collect /tmp/crust-materials-second /tmp/crust-materials-first
bun utils/collect-redistribution.ts reconcile /tmp/crust-materials-second
```

Output directories must not already exist; their parent must exist. Collection
never overwrites checked-in materials. The optional second collection directory
is an integrity-verified baseline with the same catalog and no technical errors.
Baseline source or selected-byte changes are errors, not accepted updates.
A first observation has no trusted checksum baseline: a pinned URL and a newly
observed hash do not authenticate upstream or prove artifact correspondence.

`collect` writes:

- `collection.json`: draft provenance observations, local comparisons and errors.
- `objects/<sha256>`: original downloaded responses, decoded archive members,
  selected texts, and local material bytes, deduplicated by SHA-256.
- `reconciliation.json`: candidate dependency graph, notice associations and gaps.

`reconcile` checks saved object hashes and source/member/selection bindings,
then prints a new reconciliation JSON report to stdout without network access.
The content-addressed layout preserves bytes; it is not an authenticity signature.

Technical errors exit nonzero, including missing or substantively different local
materials, changed baseline bytes, HTTP errors, unsafe archives, and unsupported
analysis formats. Partial reports preserve the error list and remain useful for
investigation. A zero exit means the implemented technical checks succeeded;
**unresolved review gaps can remain and every report is `draft-unapproved`.**
Neither command writes `review.json` or feeds a release approval automatically.

## Acquisition catalog and safety

[catalog.ts](catalog.ts) explicitly covers the 106 upstream material files
documented in `materials/PROVENANCE.md`, plus 132 pinned analysis inputs:

- Bun root/runtime Cargo manifests and Cargo lockfile.
- Bun's embedded fallback lockfile.
- 24 native dependency build definitions.
- 11 documentary inputs covering Bun licensing, buffer history, copied-code
  attribution and native/header configuration evidence.
- All 93 `.c` files in the pinned libarchive definition's POSIX `SOURCES` list.

The catalog records component identity, pinned acquisition URL, optional archive
member or API decoding, and full-file/comment/line selection. It is executable
local tooling, not a downloaded configuration. Review catalog changes as code.

Only HTTPS raw GitHub URLs containing full Git revisions, pinned GitHub contents
API requests, and exact-version crates.io/npm archive URLs are allowed. Redirects
that change the requested identity are rejected, including cross-host redirects.
HTTP bodies have a 30-second request timeout, a 16 MiB per-response limit and
a 128 MiB cumulative download limit. Requests are sequential and cached within
one run. No upstream script, package hook, lockfile or build definition is executed.

Archives are inspected in memory, never extracted. Collection allows the existing
restricted POSIX ustar/PAX subset and explicitly opts into GNU headers only when
all GNU extension metadata is zero. Unknown formats, special members, escaping
paths and unsafe links fail closed. Inspection shares a 64 MiB expanded-byte and
50,000-member budget across distinct package archives. The original source-kit
validator retains its strict default; this compatibility option does not enable
GNU extensions globally.

Selections preserve upstream bytes for full files. Comment selections add a final
newline and join multiple comments with one blank line; line selections retain
the selected lines and add a final newline. Original responses remain available.
Whitespace-only differences from checked-in materials are reported, not silently
rewritten or described as byte-identical. Other differences are errors. Missing
or incomplete selected comments and out-of-range lines are errors.

## Reconciliation semantics

[reconcile.ts](reconcile.ts) produces review candidates, not a complete SBOM:

- Cargo lockfile entries retain package versions and source identities.
  Dependency references retain zero, one or multiple possible matches.
- Bun fallback entries retain nested installation keys and exact versions.
  Dependency lookup reports candidates; it does not verify that an upstream
  semver range is satisfied or that generated bundle code is reachable.
- Cargo manifest declarations retain sections and dependency declarations,
  including workspace and target-qualified declarations.
- Native TypeScript definitions are scanned as text for quoted revisions and
  patch references. They are never imported or evaluated. Name-only notice
  associations require review even when a notice was collected successfully.
- Collected notices not associated with a parsed candidate are retained as
  `collected-only`, not discarded or treated as proof of inclusion.

`matching-material-collected` means the exact package version has matching
collected material bytes. It does not mean all required notices exist or that the
package ships. Different versions never inherit that status automatically.
All four distributed targets remain explicitly `unknown` for every candidate;
every candidate requires review. Missing/ambiguous references remain visible.

`sourceEvidence` retains documentary input hashes without interpreting those
inputs as dependency declarations. `sourceScope` compares the libarchive source
inventory against the acquired definition and reports acquisition of each listed
file. Its native target table binds source-condition review hints to acquired
inputs, never to evaluated configuration or actual artifact inclusion. Missing
inputs remain explicit; collecting all 93 source files does not complete their
copyright, included-header, patch or generated-input audit.

`missingNoticeBreakdown` separates Cargo declarations, workspace/path lock rows,
external Cargo lock entries, npm installation locations and native definitions.
The npm unique-identity count deduplicates nested installations. These are
overlapping views, not a count of independent confirmed shipped notice omissions.

This does not traverse every workspace manifest, evaluate platform/features,
establish complete transitive or native closure, inspect runtime machine code,
resolve copied-code ancestry, select legal alternatives, or establish source/relink
sufficiency. Bun's authoritative copyright notice, vendored-buffer provenance,
additional WebKit/libarchive notices, and MongoDB/site application inventory
still need separate work.

## Verification and next boundary

```sh
bun test tests/redistribution-collection.test.ts tests/source-kit.test.ts tests/release-readiness.test.ts
```

Tests use synthetic data and injected responses, not real approvals. The next
separate increment is source-closure acquisition and native recipient rebuild/
modification evidence. See the existing [source-kit validator](../source-kit/README.md).
A real reviewer must still decide license applicability and approve the actual
source-delivery/retention arrangement. Neither publication plane is changed here.
