# Bun source-kit validation

Internal, zero-dependency Bun tooling for the [source-kit delivery design](../../kavia-docs/CodeWiki/Specs/DetailedDesigns/bun-source-kit-delivery.md). This is not a source-kit assembler, build runner, legal approval system, or publication gate wired into CI.

The separate [redistribution collector/reconciler](../redistribution/README.md)
acquires pinned notice and dependency-analysis inputs as unapproved review data.
It does not acquire the complete corresponding-source closure or replace this validator.

## Commands

Run from the repository root:

```sh
bun utils/validate-source-kit.ts schema crust.bun-source-kit
bun utils/validate-source-kit.ts record /path/to/source-manifest.json
bun utils/validate-source-kit.ts delivery /path/to/loaded-delivery-staging
```

Invalid input exits nonzero. The command never downloads assets, extracts files, executes source hooks or build recipes, creates approvals, or publishes anything.

`schema` prints a local JSON Schema 2020-12 document. The five kinds are:

| Kind | Record |
| --- | --- |
| `crust.bun-source-kit` | `source-manifest.json` |
| `crust.bun-source-validation` | `validation.json` |
| `crust.bun-source-approval` | External approval asset |
| `crust.bun-source-receipt` | `runtime/licenses/source-kit.json` |
| `crust.bun-source-delivery` | `source-delivery.json` |

The canonical schema definitions are exported by [schemas.ts](schemas.ts), with `schemaVersion: 1`. They use no remote references. The HTTPS and relative-path formats have local implementations; an external generic JSON Schema validator alone is not an equivalent release check. Structural schema validation is followed by semantic validation and, in delivery mode, validation against actual bytes.

## Record validation

`record` requires a complete record, no unresolved blockers, known fields at every declared object level, valid hashes/revisions/timestamps, portable paths, and nonempty required text. It rejects duplicate JSON keys (including escaped aliases), invalid JSON, non-finite numbers, excessive nesting, unsafe sizes, common placeholder text, unsorted identity sets, and case collisions.

Additional semantics include dependency IDs and target closure, Bun source-revision consistency, required successful checks, explicit inapplicability, actual approval decisions as data, channel coverage, and map edge roles. This validates declarations, not the truth of narrative reports or a person's identity.

Component source revisions are either a full lowercase 40-hex Git revision or an exact SemVer 2.0 package version, including optional prerelease and build metadata. Package ranges, wildcards, mutable tags, `v` prefixes, partial versions, and malformed versions are rejected. Other package-version formats need an explicit contract extension.

Only explicitly namespaced root `extensions` entries (`org.example/name`) are allowed. They have no authority and are never traversed as file references.

## Full local delivery validation

The staging directory must contain exactly:

- `source-delivery.json`;
- every asset listed in its `assets` array, as sibling regular files;
- `SHA256SUMS`, with one `sha256`, two spaces, and filename per LF-terminated line, covering the map and every asset, excluding itself.

Use a dedicated directory for the loaded-edition delivery set. Unrelated core/Mongo binaries or additional publication artifacts are not implicitly covered or ignored. A future publisher that merges delivery sets must explicitly account for its complete asset list.

Source-kit, evidence, and loaded archives must each have one root directory. They are inspected in memory, not extracted. The source-kit and evidence inventories cover every regular file except their own manifest; referenced files must agree with inventory hashes and sizes. Component source archives are also inspected, and nested build-definition/patch member references are checked against actual member bytes.

Full validation binds:

1. Each asset to its declared size and SHA-256.
2. Each source/evidence inventory and nested member reference to archive bytes.
3. Evidence to the source-kit hash, source revision, and target.
4. Approval to exact evidence, source kit, runtime hashes, component assessments, and accepted inapplicability.
5. The archived receipt to the map, approval, kit, and evidence.
6. The archived `runtime/bun` bytes to the receipt, map, and matching runtime evidence.
7. Recipient locations and allowed channels across receipt, approval, and delivery map.
8. `SHA256SUMS` to every delivered file.

Within one delivery, a `kitId` must identify one source-kit archive SHA-256. Different archive bytes cannot reuse an ID; byte-identical aliases under different asset filenames are allowed. This does not enforce identity across historical releases or a remote registry.

An approval's `reviewer.reviewedAt` must be at or after every runtime check's `finishedAt` in all referenced evidence, including not-applicable checks. Timestamps are compared chronologically, not lexically; equal instants are allowed. This checks internal chronology, not reviewer authenticity or clock accuracy.

Public GitHub locations must be HTTPS release-download URLs for the declared public tag. All assets on each channel must share one release URL prefix: the same origin (including any nondefault port) and directory, including the GitHub owner/repository/tag or LAN release directory. GitHub and LAN may use different prefixes from each other. All delivery URLs must identify their asset basename and have no credentials, query string, fragment, mutable `latest`/branch reference, or CI artifact route. These are lexical checks: only real recipient-facing readback can establish URL availability, access policy, or server immutability.

The validator does **not** detect an executable's ABI from machine code. The target identity and source correspondence must be established by real provenance and native rebuild/modification evidence, reviewed outside this tool. Matching hashes do not authenticate a reviewer or prove legal sufficiency.

## Concrete v1 shapes

The schemas are authoritative for required fields. The design's previously open details are concretized as follows:

- `origin.kind` is `executable`, `archive`, or `docker`. Archive origins require a distribution hash and executable member path; Docker origins require `imageDigest` (`sha256:...`) and executable path. All require acquisition URL and timestamp.
- Target `checks` and runtime `checks` are objects keyed by `baseline-rebuild`, `webkit-modification`, `tinycc-modification`, and `loaded-smoke`. Runtime results require report/log references and UTC start/finish timestamps. Only TinyCC can be declared not applicable in v1, with matching actual review acceptance; the other three must pass.
- `licenseAssessment` is a component-ID-sorted array recording applicable terms, full-source route, exceptions, permission/notice conclusions, and `noAdditionalModificationNotices`.
- `acceptedInapplicability` is an explicit array of `{targetId, checkId, reason}` records.
- `reviewer` requires name, organization, and review timestamp.
- `deliveryPolicy` requires owner, contact, audience, channels, retention basis, minimum retention, legal-hold process, and restoration procedure.
- Release identities are `crustCommit`, optional `public: {version, tag}`, and optional `lan: {appsVersion, npmVersion}`; at least one channel identity is required.
- Component IDs `bun` and `webkit` are required; applicable TinyCC uses ID `tinycc`. Every selected target must include its declared dependency closure. Omitted TinyCC requires not-applicable evidence and review acceptance.

These fields are not populated with fabricated approvals for the collected materials.

## API and authoring

[records.ts](records.ts) exports `validateRecord(text, {kind?, allowDraft?})`. Draft authoring is opt-in, requires concrete unresolved blockers, permits null unknowns in nonconstant fields, and deliberately does not claim full semantic or byte validity. Neither CLI validation command enables draft authoring. Draft null support is an authoring extension to the exported structural schemas, not publication permission.

[delivery.ts](delivery.ts) exports `validateDelivery(directory, {limits?})`. It returns counts only after all local checks succeed.

[archive.ts](archive.ts) exports read-only tar inspection and default limits:

| Limit | Default |
| --- | --- |
| Compressed bytes per archive / release asset | 256 MiB |
| Aggregate release asset bytes | 1 GiB |
| Aggregate expanded bytes across outer and nested archives | 1 GiB |
| Aggregate tar members, including PAX metadata | 200,000 |
| Path depth per archive | 64 |
| JSON record bytes | 16 MiB |
| JSON nesting depth | 64 |

Trusted callers can supply positive safe-integer archive limits through the API; the CLI has no override. Inspection is bounded but retains buffers in memory, so peak memory can exceed expanded bytes because buffers and indexes coexist. Actual Bun source kits may require a measured limit increase or a future streaming implementation before use.

Supported archives are gzip-compressed POSIX ustar with a restricted PAX subset: path, linkpath, and nonstructural ownership/time/comment metadata. GNU-specific formats, sparse files, unknown PAX fields, devices, FIFOs, malformed headers, nonzero trailing data, duplicate entries, unsafe paths, and case collisions fail closed. Outer archives cannot contain links. Nested source archives allow internal symlinks and hardlinks to regular files, retaining mode metadata; link chains and dangling links are deliberately unsupported. Every traversed link ancestor must be an explicit or implied directory, even when a later `..` would remove it: `directory/../dest` may resolve, but `file/../dest` and `absent/../dest` cannot. A rejected upstream archive needs a reviewed format-handling change, not an unchecked extraction fallback.

## Verification and remaining work

Run the synthetic positive/negative controls and the existing readiness tests:

```sh
bun test tests/source-kit.test.ts tests/release-readiness.test.ts
```

The fixtures are intentionally synthetic and never executable rebuild evidence or real approvals.

Not implemented here: acquiring the full source closure, executing native recipient rebuild/modification tests, authenticating approvals, generating target receipts or inventories, actual source retention, network readback, and wiring either publication plane. The existing redistribution validator and workflows are unchanged; this tool does not silently strengthen their present publication behavior.
